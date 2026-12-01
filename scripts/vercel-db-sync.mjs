import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

if (!process.env.DATABASE_URL) {
  console.log('[vercel-db-sync] DATABASE_URL not set; skipping database migrations.');
  process.exit(0);
}

const SCHEMA_ARG = '--schema=apps/api/prisma/schema.prisma';
const BASELINE_MIGRATION = '20261130000000_baseline';
const prismaCli = path.resolve(process.cwd(), 'node_modules/prisma/build/index.js');

function runPrisma(args) {
  const res = spawnSync(process.execPath, [prismaCli, ...args], {
    encoding: 'utf8',
    env: process.env,
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  return {
    status: res.status ?? 1,
    output: `${res.stdout ?? ''}\n${res.stderr ?? ''}`,
  };
}

try {
  console.log('[vercel-db-sync] Applying versioned PostgreSQL migrations...');
  let result = runPrisma(['migrate', 'deploy', SCHEMA_ARG]);

  if (result.status !== 0 && result.output.includes('P3005')) {
    console.warn(
      `[vercel-db-sync] Non-empty unbaselined database detected (P3005). Recording ${BASELINE_MIGRATION} as applied...`,
    );
    const resolveRes = runPrisma(['migrate', 'resolve', '--applied', BASELINE_MIGRATION, SCHEMA_ARG]);
    if (resolveRes.status !== 0) {
      throw new Error(`Baseline resolve exited with status ${resolveRes.status}`);
    }

    result = runPrisma(['migrate', 'deploy', SCHEMA_ARG]);
    if (result.status !== 0) {
      throw new Error(`Prisma migrate deploy after baseline exited with status ${result.status}`);
    }

    // Backfill any additive pre-baseline schema drift on legacy DBs safely (never drops data)
    console.log('[vercel-db-sync] Verifying additive schema parity...');
    const pushRes = runPrisma(['db', 'push', SCHEMA_ARG, '--skip-generate']);
    if (pushRes.status !== 0) {
      throw new Error(`Prisma db push parity check exited with status ${pushRes.status}`);
    }
  } else if (result.status !== 0) {
    throw new Error(`Prisma migrate deploy exited with status ${result.status}`);
  }

  if (process.env.VERCEL_AUTO_SEED === 'true') {
    const isProdEnv =
      process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
    if (isProdEnv) {
      console.warn(
        '[vercel-db-sync] Skipping VERCEL_AUTO_SEED in production to prevent demo account creation.',
      );
    } else {
      console.log('[vercel-db-sync] VERCEL_AUTO_SEED=true — running idempotent seed...');
      const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
      execFileSync(process.execPath, [tsxCli, 'apps/api/prisma/seed.ts'], {
        stdio: 'inherit',
      });
    }
  }
} catch (err) {
  console.error('[vercel-db-sync] Database sync step failed:', err);
  process.exit(1);
}
