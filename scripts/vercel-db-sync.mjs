import { execSync } from 'node:child_process';

if (!process.env.DATABASE_URL) {
  console.log('[vercel-db-sync] DATABASE_URL not set; skipping automatic prisma db push.');
  process.exit(0);
}

try {
  console.log('[vercel-db-sync] Syncing Prisma schema to PostgreSQL...');
  execSync('npx prisma db push --schema=apps/api/prisma/schema.prisma --skip-generate', {
    stdio: 'inherit',
  });

  if (process.env.VERCEL_AUTO_SEED === 'true') {
    console.log('[vercel-db-sync] VERCEL_AUTO_SEED=true — running idempotent seed...');
    execSync('npm run db:seed', { stdio: 'inherit' });
  }
} catch (err) {
  console.error('[vercel-db-sync] Database sync step failed:', err);
  process.exit(1);
}
