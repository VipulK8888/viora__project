import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

const vercelOrigin =
  process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL}`
    : undefined;

const DEV_SESSION_SECRET_FALLBACK = 'viora-local-dev-session-secret-6738a22d';
const DEV_MFA_KEY_FALLBACK = 'viora-local-dev-mfa-encrypt-key-32b';

function isPlaceholderSecret(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    lower === DEV_SESSION_SECRET_FALLBACK ||
    lower === DEV_MFA_KEY_FALLBACK ||
    lower.includes('local-dev') ||
    lower.includes('dev-secret') ||
    lower.includes('changeme') ||
    lower.includes('placeholder')
  );
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    APP_ORIGIN: z.string().default(vercelOrigin || 'http://localhost:5173'),
    API_ORIGIN: z.string().default(vercelOrigin || 'http://localhost:4000'),
    SESSION_SECRET: z
      .string()
      .min(16, 'SESSION_SECRET must be at least 16 chars')
      .optional(),
    MFA_ENCRYPTION_KEY: z
      .string()
      .min(16, 'MFA_ENCRYPTION_KEY must be at least 16 chars')
      .optional(),
    CRON_SECRET: z.string().min(16).optional(),
    COOKIE_SECURE: z
      .string()
      .optional()
      .transform((v) => (v !== undefined ? v === 'true' : undefined)),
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
      .transform((v) => (v !== undefined ? v === 'true' : undefined)),
    ENABLE_MFA: z
      .string()
      .optional()
      .transform((v) => (v !== undefined ? v === 'true' : undefined)),
    SUPABASE_URL: z.string().trim().optional().default(''),
    SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
    SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.SESSION_SECRET || isPlaceholderSecret(data.SESSION_SECRET)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: 'SESSION_SECRET must be a non-placeholder secret in production',
        });
      }
      if (!data.MFA_ENCRYPTION_KEY || isPlaceholderSecret(data.MFA_ENCRYPTION_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MFA_ENCRYPTION_KEY'],
          message: 'MFA_ENCRYPTION_KEY must be a non-placeholder secret in production',
        });
      }
      if (data.ENABLE_MFA === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ENABLE_MFA'],
          message: 'ENABLE_MFA cannot be disabled in production',
        });
      }
      if (data.COOKIE_SECURE === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_SECURE'],
          message: 'COOKIE_SECURE cannot be disabled in production',
        });
      }
    }
  })
  .transform((data) => {
    const prod = data.NODE_ENV === 'production';
    return {
      ...data,
      COOKIE_SECURE: data.COOKIE_SECURE ?? prod,
      ENABLE_DEMO_QUICKFILL: prod ? false : (data.ENABLE_DEMO_QUICKFILL ?? true),
      ENABLE_MFA: data.ENABLE_MFA ?? prod,
      SESSION_SECRET: data.SESSION_SECRET ?? DEV_SESSION_SECRET_FALLBACK,
      MFA_ENCRYPTION_KEY: data.MFA_ENCRYPTION_KEY ?? DEV_MFA_KEY_FALLBACK,
    };
  });

export function parseEnv(raw: NodeJS.ProcessEnv) {
  const normalized: NodeJS.ProcessEnv = {
    ...raw,
    SUPABASE_URL:
      raw.SUPABASE_URL || raw.NEXT_PUBLIC_SUPABASE_URL || raw.VITE_SUPABASE_URL || '',
    SUPABASE_ANON_KEY:
      raw.SUPABASE_ANON_KEY ||
      raw.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      raw.VITE_SUPABASE_ANON_KEY ||
      '',
    SUPABASE_SERVICE_ROLE_KEY: raw.SUPABASE_SERVICE_ROLE_KEY || '',
  };
  return envSchema.parse(normalized);
}

export const env = parseEnv(process.env);

export function shouldExposeOutboxPreviewToken(config: Pick<typeof env, 'NODE_ENV' | 'MAIL_DRIVER' | 'ENABLE_DEMO_QUICKFILL'> = env): boolean {
  return (
    config.NODE_ENV !== 'production' &&
    config.MAIL_DRIVER === 'outbox' &&
    (config.NODE_ENV === 'test' || config.ENABLE_DEMO_QUICKFILL)
  );
}
