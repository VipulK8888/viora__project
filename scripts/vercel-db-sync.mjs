import path from 'node:path';
import { execFileSync } from 'node:child_process';

if (!process.env.DATABASE_URL) {
  console.log('[vercel-db-sync] DATABASE_URL not set; skipping database migrations.');
  process.exit(0);
}

try {
  console.log('[vercel-db-sync] Applying versioned PostgreSQL migrations...');
  const prismaCli = path.resolve(process.cwd(), 'node_modules/prisma/build/index.js');
  execFileSync(
    process.execPath,
    [prismaCli, 'migrate', 'deploy', '--schema=apps/api/prisma/schema.prisma'],
    { stdio: 'inherit' },
  );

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
