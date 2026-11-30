import crypto from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { processPendingOutboxJobs } from './lib/outbox.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import { errorHandler } from './middleware/errorHandler.js';
import { openApiSpec } from './docs/openapi.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { businessRouter } from './modules/business/business.routes.js';
import { customersRouter } from './modules/customers/customers.routes.js';
import { productsRouter } from './modules/products/products.routes.js';
import { invoicesRouter } from './modules/invoices/invoices.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { expensesRouter } from './modules/expenses/expenses.routes.js';
import { ticketsRouter } from './modules/tickets/tickets.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { superadminRouter } from './modules/superadmin/superadmin.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestContextMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || origin === env.APP_ORIGIN) {
          cb(null, true);
          return;
        }
        if (
          process.env.VERCEL === '1' &&
          /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)
        ) {
          cb(null, true);
          return;
        }
        if (
          env.NODE_ENV === 'development' &&
          /^http:\/\/(localhost|127\.0\.0\.1):51\d{2}$/.test(origin)
        ) {
          cb(null, true);
          return;
        }
        cb(new Error('CORS blocked'));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: env.NODE_ENV === 'test' ? 1000 : 250,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  app.get('/api/v1/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', service: 'viora-bills-api', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'disconnected' });
    }
  });

  if (env.NODE_ENV !== 'production') {
    app.get('/api/v1/openapi.json', (_req, res) => res.json(openApiSpec));
    app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }

  // Authenticated cron/worker endpoint for serverless environments (e.g. Vercel Cron)
  app.all('/api/v1/internal/outbox/process', async (req, res, next) => {
    try {
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST' } });
        return;
      }
      if (!env.CRON_SECRET) {
        res.status(503).json({
          error: { code: 'CRON_NOT_CONFIGURED', message: 'CRON_SECRET is not configured' },
        });
        return;
      }
      const authHeader = req.header('authorization') || '';
      const expected = `Bearer ${env.CRON_SECRET}`;
      const a = Buffer.from(authHeader);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'Invalid cron authorization' },
        });
        return;
      }
      const processed = await processPendingOutboxJobs(25);
      res.json({ ok: true, processed });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/business', businessRouter);
  app.use('/api/v1/customers', customersRouter);
  app.use('/api/v1/products', productsRouter);
  app.use('/api/v1/invoices', invoicesRouter);
  app.use('/api/v1/payments', paymentsRouter);
  app.use('/api/v1/reports', reportsRouter);
  app.use('/api/v1/expenses', expensesRouter);
  app.use('/api/v1/tickets', ticketsRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/superadmin', superadminRouter);

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  app.use(errorHandler);
  return app;
}
