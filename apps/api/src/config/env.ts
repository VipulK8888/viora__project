import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  API_ORIGIN: z.string().default('http://localhost:4000'),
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
    .transform((v) => v === 'true'),
  MFA_ISSUER: z.string().default('Viora Bills'),
  STORAGE_DRIVER: z.enum(['local']).default('local'),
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
    .transform((v) => v !== 'false'),
});

export const env = envSchema.parse(process.env);
