import { env } from './config/env.js';
import { createApp } from './app.js';
import { logger } from './lib/logger.js';
import { processPendingOutboxJobs } from './lib/outbox.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`Viora Bills API running at http://localhost:${env.PORT}`);
  logger.info(`OpenAPI docs available at http://localhost:${env.PORT}/api/v1/docs`);
});

// Background DB outbox worker interval (processes queued email/notification jobs)
const workerTimer = setInterval(() => {
  processPendingOutboxJobs(10).catch((err) => {
    logger.warn({ err }, 'Outbox worker sweep failed');
  });
}, 15000);

function shutdown() {
  clearInterval(workerTimer);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
