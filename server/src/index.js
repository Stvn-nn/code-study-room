// HTTP and WebSocket entry point. createApp builds one server. It listens only when run directly.
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { BROWSER_LANGUAGES, COMMANDS, LANGUAGES, LIMITS, RoomError, TIMINGS } from '@codestudy/shared';
import { randomUUID } from 'node:crypto';
import { createCodeRunner } from './codeRunner.js';
import { commandOnPath, originAllowed, readServerConfig, SERVER_TIMINGS } from './config.js';
import { createContent, loadUnits } from './content.js';
import { createFeedbackEngine } from './feedbackEngine.js';
import { createLogger } from './logger.js';
import { createRetriever } from './materials/knowledgeRetriever.js';
import { createMaterialParser } from './materials/materialParser.js';
import { createMaterialStore } from './materials/materialStore.js';
import { createProblemGenerator } from './materials/problemGenerator.js';
import { createProblemValidator } from './materials/problemValidator.js';
import { createMaterialRoutes } from './materials/routes.js';
import { createRateLimiter } from './rateLimiter.js';
import { readJsonBody, sendError, sendJson } from './requests.js';
import { createRoomGateway } from './roomGateway.js';
import { createSessions } from './sessions.js';
import { createStaticFiles } from './staticFiles.js';
import { createSubmissionStore } from './submissionStore.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EMPTY = COMMANDS['room.leave'].payload; // the shared strict {} schema
const SESSIONS_PER_ADDRESS = 300;
const STOP_GRACE_MS = 500;

function securityHeaders({ production, publicOrigin }) {
  // Monaco adds style elements at run time, and its workers are served as ordinary same-origin files.
  // Older Safari versions do not count the socket address as 'self', so the public one is named.
  const live = publicOrigin ? ` ${publicOrigin.replace(/^http/, 'ws')}` : '';
  const headers = {
    'Content-Security-Policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
      "font-src 'self'", `connect-src 'self'${live}`, "worker-src 'self'",
      "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  };
  if (production && publicOrigin?.startsWith('https:')) headers['Strict-Transport-Security'] = 'max-age=31536000';
  return headers;
}

export function createApp({
  env = process.env, timings: timingOverrides = {}, limits: limitOverrides = {},
  unitsDir = path.join(root, 'docs', 'units'), clientDir = path.join(root, 'client', 'dist'),
  logger = createLogger(), now = Date.now, fetchImpl = fetch,
} = {}) {
  const config = readServerConfig(env);
  const timings = { ...TIMINGS, ...SERVER_TIMINGS, ...timingOverrides };
  const limits = { ...LIMITS, ...limitOverrides };
  const runner = createCodeRunner({
    env, fetchImpl, logger,
    options: { pollMs: timings.runnerPollMs, pollMaxMs: timings.runnerPollMaxMs, requestTimeoutMs: timings.runnerRequestMs, jobTimeoutMs: timings.runnerJobMs },
  });
  // The sandbox comes first. The learner's own browser runs what is left of the languages it can run.
  const browserLanguages = config.browserRun ? BROWSER_LANGUAGES.filter((l) => !runner.languages.includes(l)) : [];
  const runnable = LANGUAGES.filter((l) => runner.languages.includes(l) || browserLanguages.includes(l));
  const units = loadUnits(unitsDir);
  const content = createContent({ units, runnerLanguages: runnable });
  const retriever = createRetriever(units);
  const submissions = createSubmissionStore({ now });
  const feedback = createFeedbackEngine({ retriever, newId: randomUUID });
  const parser = createMaterialParser({ env, wallMs: timings.parserWallMs, logger });
  const generator = createProblemGenerator({ env, fetchImpl, requestMs: timings.aiRequestMs, logger });
  const materials = createMaterialStore({
    content, retriever, parser, generator, validator: createProblemValidator({ runner }), uploadsEnabled: config.uploadsEnabled, limits, logger,
  });
  const gateway = createRoomGateway({
    content, runner, browserLanguages, feedback, submissions, materials, timings, limits, now, logger, publicOrigin: config.publicOrigin,
  });
  const materialRoutes = createMaterialRoutes({ store: materials, gateway, limits, now });
  const sessions = createSessions({ now, inUse: gateway.hasSession, secure: config.production });
  const sessionLimit = createRateLimiter({ perMinute: SESSIONS_PER_ADDRESS, now });
  const serveFile = createStaticFiles(clientDir);
  const headers = securityHeaders(config);
  const publicConfig = {
    runner: { configured: runnable.length > 0, languages: runnable, browser: browserLanguages },
    // A generated question must be checked in the sandbox, so writing one needs both services.
    ai: { review: generator.configured, generate: generator.configured && runner.configured },
    uploads: { enabled: config.uploadsEnabled, ocr: commandOnPath('tesseract', env) },
    loopbackOnly: config.loopbackOnly,
  };

  async function api(request, response, url) {
    const route = `${request.method} ${url.pathname}`;
    if (route === 'GET /api/config') return sendJson(response, publicConfig);
    if (route === 'GET /api/catalog') return sendJson(response, content.catalog);
    if (route === 'POST /api/session') {
      await readJsonBody(request, EMPTY, 1024);
      if (sessions.find(request)) return sendJson(response, { ok: true });
      const cookie = sessionLimit.take(request.socket.remoteAddress) ? sessions.issue() : null;
      if (!cookie) throw new RoomError('RATE_LIMITED');
      return sendJson(response, { ok: true }, 200, { 'Set-Cookie': cookie });
    }
    if (url.pathname.startsWith('/api/rooms/')) return materialRoutes(request, response, url, sessions.find(request));
    throw new RoomError('NOT_FOUND');
  }

  async function handle(request, response) {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    // Joined as text, so a path such as //name stays a path and is never read as another host.
    let url = null;
    if (request.url.startsWith('/')) try { url = new URL(`http://server.invalid${request.url}`); } catch { /* answered below */ }
    if (!url) throw new RoomError('PAYLOAD_INVALID');
    const reading = request.method === 'GET' || request.method === 'HEAD';
    if (!reading && !originAllowed(request.headers.origin, config)) {
      throw new RoomError('FORBIDDEN_ROLE', 'Open the app from its own address to continue.');
    }
    if (url.pathname.startsWith('/api/')) return api(request, response, url);
    if (reading && await serveFile(request, response, url.pathname)) return undefined;
    if (reading && url.pathname === '/') return sendJson(response, { error: { code: 'NOT_FOUND', message: 'The app is not built yet. Run "npm run build".', retryable: false } }, 404);
    throw new RoomError('NOT_FOUND');
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (error instanceof RoomError) { sendError(request, response, error); return; }
      if (request.destroyed && !request.complete) return; // the visitor went away
      logger.error('http.error', error, { method: request.method });
      sendError(request, response, new RoomError('INTERNAL'));
    });
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 120_000;

  // The hard cap is above the documented limit, so a slightly large message gets an answer.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: limits.messageBytes * 2, perMessageDeflate: false });
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {});
    const refuse = (status, text) => socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    if (request.url !== '/live') return refuse(404, 'Not Found');
    if (!originAllowed(request.headers.origin, config)) return refuse(403, 'Forbidden');
    const session = sessions.find(request);
    if (!session) return refuse(401, 'Unauthorized');
    if (gateway.counts().connections >= limits.connections) return refuse(503, 'Service Unavailable');
    return sockets.handleUpgrade(request, socket, head, (ws) => {
      gateway.accept(ws, { session, origin: request.headers.origin, address: request.socket.remoteAddress });
    });
  });

  const housekeeping = setInterval(() => { sessions.sweep(); sessionLimit.sweep(); }, timings.sweepIntervalMs);
  housekeeping.unref();
  let stopping = null;

  return {
    listen({ port = config.port, host = config.host } = {}) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          resolve({ port: server.address().port });
        });
      });
    },
    close() {
      stopping ??= new Promise((resolve) => {
        clearInterval(housekeeping);
        gateway.close();
        materials.close();
        parser.close();
        runner.close();
        if (!server.listening) { resolve(); return; }
        const force = setTimeout(() => {
          for (const ws of sockets.clients) ws.terminate();
          server.closeAllConnections();
        }, STOP_GRACE_MS);
        server.close(() => { clearTimeout(force); resolve(); });
        server.closeIdleConnections();
      });
      return stopping;
    },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const logger = createLogger();
  try {
    const app = createApp({ logger });
    const { port } = await app.listen();
    logger.info('server.listening', { port });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { app.close().then(() => process.exit(0)); });
  } catch (error) {
    // Startup problems are configuration mistakes with fixed wording, so the message is safe to show.
    logger.warn('server.not_started', { reason: error.code ?? error.message });
    process.exitCode = 1;
  }
}
