import type { IncomingMessage, ServerResponse } from 'node:http';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;

let appPromise: Promise<ExpressHandler> | null = null;

async function getApp(): Promise<ExpressHandler> {
  if (!appPromise) {
    appPromise = import('../apps/api/dist/app.js').then(
      (mod) => mod.createApp() as unknown as ExpressHandler,
    );
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const incoming = req as IncomingMessage & {
    _body?: boolean;
    body?: unknown;
    readableEnded?: boolean;
  };
  if (incoming.readableEnded && incoming.body !== undefined) {
    incoming._body = true;
  }

  const app = await getApp();
  app(req, res);
}
