import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import websocket from '@fastify/websocket';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from '@fastify/type-provider-zod';
import Fastify, { type FastifyInstance } from 'fastify';
import type { FieldError } from '@tdl/domain';
import { PROTOCOL_HEADER, PROTOCOL_VERSION } from '@tdl/sync';
import { z } from 'zod';
import { createAuth, registerAuthRoutes } from './auth.ts';
import { normaliseOrigin, type Config } from './config.ts';
import type { Db } from './db/client.ts';
import { sendError } from './errors.ts';
import { registerGrantRoutes } from './routes/grants.ts';
import { registerInvitationRoutes } from './routes/invitations.ts';
import { registerMeRoutes } from './routes/me.ts';
import { registerPeopleRoutes } from './routes/people.ts';
import { registerSessionRoutes } from './routes/sessions.ts';
import { registerSyncPullRoutes } from './routes/sync-pull.ts';
import { registerSyncPushRoutes } from './routes/sync-push.ts';
import { registerSyncWsRoutes } from './routes/sync-ws.ts';
import { createProtocolCheck } from './protocol.ts';
import { createSessionCheck, createSessionGuard } from './session-guard.ts';
import { createSessionSockets, type SessionSockets } from './session-sockets.ts';
import { createFeedTransaction } from './sync/feed-transaction.ts';
import { createNotifier, type Notifier } from './sync/notifier.ts';
import { purgeExpired } from './sync/purge.ts';

export interface AppDeps {
  db: Db;
  now?: () => number;
  /** Hears whenever a user's feed grows. Defaults to a fresh in-process one. */
  notifier?: Notifier;
  /** The open websockets of each session. Defaults to a fresh registry. */
  sessionSockets?: SessionSockets;
  /** The sync protocol version this server speaks. Defaults to PROTOCOL_VERSION; tests set others. */
  protocolVersion?: string;
  /**
   * How often the 30-day purge runs, after a first run at start. Defaults to hourly; null turns the
   * job off, first run included (tests run it by hand).
   */
  purgeIntervalMs?: number | null;
}

const PURGE_INTERVAL_MS = 60 * 60 * 1000;

// Notifications are small, and a device sends only its auth message.
const MAX_WS_PAYLOAD = 1024;

export async function buildApp(config: Config, deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: config.trustProxy });
  const protocolVersion = deps.protocolVersion ?? PROTOCOL_VERSION;
  const requireProtocol = createProtocolCheck(protocolVersion);
  // Every reply says the server's version, so apps can tell what it supports.
  app.addHook('onSend', async (_request, reply) => {
    void reply.header(PROTOCOL_HEADER, protocolVersion);
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: { info: { title: 'TDL App API', version: '0.0.0' } },
    transform: jsonSchemaTransform,
  });
  // The web app runs SQLite Wasm in a worker served from the same origin, which needs Wasm
  // compilation and workers from 'self'. Everything else keeps helmet's defaults.
  // (Directives given here replace helmet's default of the same name; the rest stay.)
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'", "'wasm-unsafe-eval'"],
        'worker-src': ["'self'"],
        'connect-src': ["'self'"],
      },
    },
  });
  await app.register(websocket, { options: { maxPayload: MAX_WS_PAYLOAD } });
  // The web app is same-origin and sends cookies. The native apps' windows (see `appOrigins`) are
  // cross-origin and send bearer tokens, which they get from `set-auth-token`.
  const corsOrigins = new Set([config.origin, ...config.appOrigins].map(normaliseOrigin));
  await app.register(cors, {
    // Compared after normalising; the allowed origin is echoed as the browser sent it.
    origin: (origin, callback) => {
      callback(null, origin !== undefined && corsOrigins.has(normaliseOrigin(origin)));
    },
    credentials: false,
    allowedHeaders: ['content-type', 'authorization', PROTOCOL_HEADER],
    exposedHeaders: [PROTOCOL_HEADER, 'set-auth-token'],
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      code: 'rate-limited',
      retryAfterSeconds: Math.ceil(context.ttl / 1000),
    }),
  });

  if (config.webRoot !== undefined) {
    // The files, with the app's own routes below as the not-found fallback.
    await app.register(fastifyStatic, { root: config.webRoot, wildcard: false, index: ['index.html'] });
  }
  const serveIndex = config.webRoot !== undefined;
  app.setNotFoundHandler((request, reply) => {
    // A browser navigating to a route of the app gets the app. The API, health check and files
    // (anything with an extension) that don't exist stay 404 JSON.
    const path = request.url.split('?')[0] ?? '';
    const isApp = serveIndex && request.method === 'GET' && request.headers.accept?.includes('text/html') === true
      && path !== '/health' && path !== '/api' && !path.startsWith('/api/') && !/\.[^/]+$/.test(path);
    return isApp ? reply.sendFile('index.html') : sendError(reply, 404, 'not-found');
  });
  app.setErrorHandler((error: unknown, request, reply) => {
    const details = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {};
    const status = typeof details.statusCode === 'number' ? details.statusCode : 500;
    if (Array.isArray(details.validation)) {
      const errors: FieldError[] = (details.validation as { instancePath?: string }[]).map((issue) => ({
        field: (issue.instancePath ?? '').replace(/^\//, '').replaceAll('/', '.'),
        code: 'invalid',
      }));
      return sendError(reply, 422, 'invalid', errors);
    }
    if (status === 429) {
      if (typeof details.retryAfterSeconds === 'number') void reply.header('retry-after', details.retryAfterSeconds);
      return sendError(reply, 429, 'rate-limited');
    }
    if (status >= 400 && status < 500) return sendError(reply, status, 'bad-request');
    request.log.error(error);
    return sendError(reply, 500, 'internal-error');
  });

  app.withTypeProvider<ZodTypeProvider>().get(
    '/health',
    { schema: { response: { 200: z.object({ ok: z.literal(true) }) } } },
    () => ({ ok: true as const }),
  );

  const { db } = deps;
  const now = deps.now ?? Date.now;
  const notifier = deps.notifier ?? createNotifier();
  const sockets = deps.sessionSockets ?? createSessionSockets();
  const feedTransaction = createFeedTransaction(db, notifier);
  const auth = createAuth(config, { db, feedTransaction, now });
  const checkSession = createSessionCheck(auth, db);
  const requireSession = createSessionGuard(checkSession);
  registerAuthRoutes(app, auth, config, { db, sockets });
  await app.register(
    (api, _options, done) => {
      registerMeRoutes(api, { db, feedTransaction, now }, requireSession);
      registerPeopleRoutes(api, db, requireSession);
      registerSessionRoutes(api, { db, auth, sockets }, requireSession);
      registerSyncPushRoutes(api, { db, feedTransaction, now }, requireProtocol, requireSession);
      registerSyncPullRoutes(api, db, requireProtocol, requireSession, now);
      registerSyncWsRoutes(
        api,
        { db, notifier, sockets, origin: config.origin, appOrigins: config.appOrigins, checkSession, now },
        requireProtocol,
        requireSession,
      );
      registerInvitationRoutes(api, { db, feedTransaction, now }, requireSession);
      registerGrantRoutes(api, feedTransaction, requireSession, now);
      done();
    },
    { prefix: '/api' },
  );

  startPurgeJob(app, deps.purgeIntervalMs === undefined ? PURGE_INTERVAL_MS : deps.purgeIntervalMs, () => purgeExpired(feedTransaction, new Date(now())));

  return app;
}

/**
 * Runs `purge` now and every `intervalMs`, one run at a time, until the app closes; closing waits
 * for a run in flight. A failed run is logged, and the next one tries again.
 */
function startPurgeJob(app: FastifyInstance, intervalMs: number | null, purge: () => Promise<number>): void {
  if (intervalMs === null) return;
  let running: Promise<void> | null = null;
  const run = (): void => {
    if (running !== null) return;
    running = purge()
      .then(() => undefined)
      .catch((error: unknown) => {
        app.log.error(error, 'purge failed');
      })
      .finally(() => {
        running = null;
      });
  };
  const timer = setInterval(run, intervalMs).unref();
  app.addHook('onClose', async () => {
    clearInterval(timer);
    await running;
  });
  run();
}
