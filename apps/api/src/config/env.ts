import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const vercelOrigin =
  process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL}`
    : undefined;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  APP_ORIGIN: z.string().default(vercelOrigin || 'http://localhost:5173'),
  API_ORIGIN: z.string().default(vercelOrigin || 'http://localhost:4000'),
  SESSION_SECRET: z
    .string()
    .min(16, 'SESSION_SECRET must be at least 16 chars')
    .default('viora-local-dev-session-secret-6738a22d'),
  MFA_ENCRYPTION_KEY: z
    .string()
    .min(16, 'MFA_ENCRYPTION_KEY must be at least 16 chars')
    .default('viora-local-dev-mfa-encrypt-key-32b'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => (v !== undefined ? v === 'true' : isProd)),
  MFA_ISSUER: z.string().default('Viora Bills'),
  STORAGE_DRIVER: z
    .enum(['local', 'database'])
    .default(process.env.VERCEL === '1' ? 'database' : 'local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  MAIL_DRIVER: z.enum(['outbox', 'smtp']).default('outbox'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().optional().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().default('Viora Bills <no-reply@viorabills.local>'),
  ENABLE_DEMO_QUICKFILL: z
    .string()
    .optional()
    .transform((v) => (v !== undefined ? v === 'true' : !isProd)),
  ENABLE_MFA: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

export const env = envSchema.parse(process.env);
