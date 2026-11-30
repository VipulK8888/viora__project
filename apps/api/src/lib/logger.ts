import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-csrf-token"]',
      '*.password',
      '*.passwordHash',
      '*.mfaSecret',
      '*.mfaSecretEncrypted',
      '*.token',
      '*.tokenHash',
      '*.csrfToken',
    ],
    censor: '[REDACTED]',
  },
});
