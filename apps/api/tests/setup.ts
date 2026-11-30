import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://viora:viora_dev_pass@localhost:55432/viora_bills_test?schema=public';

export function assertIsolatedTestDatabase(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(`Refusing to run test DB setup with NODE_ENV=${process.env.NODE_ENV}`);
  }
  const dbUrl = process.env.DATABASE_URL || '';
  let dbName = '';
  try {
    const parsed = new URL(dbUrl);
    dbName = parsed.pathname.replace(/^\/+/, '');
  } catch {
    throw new Error(`Invalid DATABASE_URL for test suite: ${dbUrl}`);
  }
  if (!dbName || !dbName.toLowerCase().includes('test')) {
    throw new Error(
      `Refusing destructive test operation against non-test database "${dbName}". Configure TEST_DATABASE_URL to a dedicated *_test database.`,
    );
  }
}

assertIsolatedTestDatabase();
