import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { BROWSER_LIMITS, CatalogSchema, ConfigSchema, LANGUAGES, SANDBOX_LANGUAGES } from '@codestudy/shared';
import { startFakeJudge0 } from '../../tests/fakes/judge0.mjs';
import { createApp } from './index.js';
import { originAllowed, readServerConfig, SERVER_TIMINGS } from './config.js';
import { createLogger } from './logger.js';
import { createStaticFiles } from './staticFiles.js';
import { AI_ENV } from './testing/ai.js';
import { units, unitsDir } from './testing/content.js';
import { Client, startServer, stopTimers, until } from './testing/harness.js';

const open = [];
const start = async (options) => { const server = await startServer(options); open.push(server); return server; };
let clientDir;
let server;
beforeAll(async () => {
  clientDir = await mkdtemp(path.join(os.tmpdir(), 'csr-client-'));
  await mkdir(path.join(clientDir, 'dist', 'assets', 'runner', 'python'), { recursive: true });
  await writeFile(path.join(clientDir, 'secret.txt'), 'outside the client folder');
  await writeFile(path.join(clientDir, 'dist', 'index.html'), '<!doctype html><title>CodeStudy Room</title>');
  await writeFile(path.join(clientDir, 'dist', '.env'), 'HIDDEN=1');
  await writeFile(path.join(clientDir, 'dist', 'assets', 'app-1a2b.js'), `console.log(${JSON.stringify('x'.repeat(3000))});`);
  for (const name of ['runner/work-3c4d.js', 'runner/python/core.wasm', 'runner/python/library.zip', 'runner.js', 'module.wasm']) {
    await writeFile(path.join(clientDir, 'dist', 'assets', name), `// ${name} ${'y'.repeat(3000)}`);
  }
  server = await startServer({ clientDir: path.join(clientDir, 'dist') });
});
afterEach(async () => { vi.useRealTimers(); await Promise.all(open.splice(0).map((s) => s.close())); });
afterAll(async () => {
  await server.close();
  // Only the folder this suite created.
  await rm(clientDir, { recursive: true });
});

/** A request whose path is sent exactly as written. fetch would tidy up dots before sending. */
const raw = (target, options = {}) => new Promise((resolve, reject) => {
  const request = http.request({ host: '127.0.0.1', port: server.port, path: target, ...options }, (response) => {
    const chunks = [];
    response.on('data', (c) => chunks.push(c));
    response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
  });
  request.on('error', reject);
  request.end(options.body);
});

describe('public information', () => {
  test('the configuration says what works without naming any provider or key', async () => {
    const fake = await startFakeJudge0();
    const live = await start({ env: { ...fake.env, ANTHROPIC_API_KEY: 'sk-secret-value' } });
    const text = await (await live.fetch('/api/config')).text();
    const config = ConfigSchema.parse(JSON.parse(text));
    expect(config.runner).toEqual({ configured: true, languages: SANDBOX_LANGUAGES, browser: [] });
    expect(config.loopbackOnly).toBe(true);
    expect(text).not.toMatch(/sk-secret|judge0|127\.0\.0\.1/i);
    const off = await start({ env: { BROWSER_RUN: 'off' } });
    expect(ConfigSchema.parse(await (await off.fetch('/api/config')).json()).runner).toEqual({ configured: false, languages: [], browser: [] });
    await fake.close();
  });
  test('the browser runs the languages that the sandbox does not', async () => {
    const config = async (env) => ConfigSchema.parse(await (await (await start({ env })).fetch('/api/config')).json());
    const both = ['Python', 'JavaScript'];
    for (const env of [{}, { BROWSER_RUN: '' }, { BROWSER_RUN: 'on' }]) expect((await config(env)).runner).toEqual({ configured: true, languages: both, browser: both });
    const sandbox = { JUDGE0_URL: 'http://127.0.0.1:1', JUDGE0_LANGUAGE_IDS: '{"JavaScript":63,"C":50}' };
    expect((await config(sandbox)).runner).toEqual({ configured: true, languages: LANGUAGES.filter((l) => ['Python', 'C', 'JavaScript'].includes(l)), browser: ['Python'] });
    expect((await config({ ...sandbox, BROWSER_RUN: 'off' })).runner).toEqual({ configured: true, languages: LANGUAGES.filter((l) => ['C', 'JavaScript'].includes(l)), browser: [] });
    // Questions written by a service are checked in the sandbox, which no browser replaces.
    expect((await config(AI_ENV)).ai).toEqual({ review: true, generate: false });
    expect((await config({ ...AI_ENV, ...sandbox })).ai).toEqual({ review: true, generate: true });
  });
  test('the catalog lists every unit and level, and nothing private', async () => {
    const text = await (await server.fetch('/api/catalog')).text();
    expect(CatalogSchema.parse(JSON.parse(text)).units.map((u) => u.id)).toEqual(units.map((u) => u.id));
    for (const { exercises } of units) for (const e of exercises) for (const secret of [e.reference.source, e.hints.hint, e.commonBugs[0].source]) {
      expect(text).not.toContain(JSON.stringify(secret).slice(1, -1));
    }
  });
});

describe('browser sessions', () => {
  test('the cookie is private to the browser and is not replaced on the next visit', async () => {
    const response = await server.fetch('/api/session', { method: 'POST', body: '{}' });
    const cookie = response.headers.get('set-cookie');
    expect(cookie).toMatch(/^csr_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/$/);
    expect(await response.json()).toEqual({ ok: true });
    const next = await server.fetch('/api/session', { method: 'POST', body: '{}', cookie: cookie.split(';')[0] });
    expect(next.headers.get('set-cookie')).toBeNull();
    const forged = await server.fetch('/api/session', { method: 'POST', body: '{}', cookie: `csr_session=${'A'.repeat(43)}` });
    expect(forged.headers.get('set-cookie')).toMatch(/^csr_session=(?!A{43})/);
  });
  test('the cookie is marked secure in production', async () => {
    const live = await start({ env: { NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://study.example' } });
    const response = await live.fetch('/api/session', { method: 'POST', body: '{}', headers: { origin: 'https://study.example' } });
    expect(response.headers.get('set-cookie')).toMatch(/; Secure$/);
    expect(response.headers.get('strict-transport-security')).toMatch(/^max-age=\d+$/);
    expect(response.headers.get('content-security-policy')).toContain("connect-src 'self' wss://study.example;");
    expect((await live.fetch('/api/session', { method: 'POST', body: '{}' })).status).toBe(403);
  });
  test('one address cannot create sessions without limit', async () => {
    const busy = await start();
    const create = async () => (await busy.fetch('/api/session', { method: 'POST', body: '{}' })).status;
    const statuses = [];
    // In batches, because the operating system refuses a few hundred connections at the same moment.
    for (let i = 0; i < 31; i += 1) statuses.push(...await Promise.all(Array.from({ length: 10 }, create)));
    expect(statuses.filter((s) => s === 200)).toHaveLength(300);
    expect(statuses.filter((s) => s === 429)).toHaveLength(10);
    // 300 a minute is one every 200 ms.
    busy.clock.advance(199);
    expect(await create()).toBe(429);
    busy.clock.advance(1);
    expect([await create(), await create()]).toEqual([200, 429]);
  });
});

describe('request checks', () => {
  test.each([['no origin', undefined], ['another site', 'https://evil.example'], ['an opaque origin', 'null'], ['a lookalike', 'http://127.0.0.1.evil.example']])('a change from %s is refused', async (_, origin) => {
    const { status, body } = await raw('/api/session', { method: 'POST', body: '{}', headers: origin ? { origin } : {} });
    expect(status).toBe(403);
    expect(JSON.parse(body).error.code).toBe('FORBIDDEN_ROLE');
  });
  test('bodies are limited in size and checked for shape', async () => {
    const post = (body, headers) => server.fetch('/api/session', { method: 'POST', body, headers });
    expect((await post('{"isOwner":true}')).status).toBe(400);
    expect((await post('{')).status).toBe(400);
    expect((await post('[]')).status).toBe(400);
    expect((await post(`{"a":"${'x'.repeat(5000)}"}`)).status).toBe(413);
    // The size is also counted while a body without a declared length arrives.
    const stream = new ReadableStream({ start(c) { for (let i = 0; i < 10; i += 1) c.enqueue(new TextEncoder().encode('x'.repeat(500))); c.close(); } });
    expect((await server.fetch('/api/session', { method: 'POST', body: stream, duplex: 'half' })).status).toBe(413);
  });
  test('unknown addresses and methods are not found, with an error the client can read', async () => {
    for (const [method, target] of [['GET', '/api/nothing'], ['GET', '/api/session'], ['DELETE', '/api/config'], ['GET', '/rooms/1'], ['POST', '/']]) {
      const response = await server.fetch(target, { method });
      expect(response.status, `${method} ${target}`).toBe(404);
      expect((await response.json()).error).toMatchObject({ code: 'NOT_FOUND', retryable: false });
    }
  });
  test('a malformed request does not stop the server', async () => {
    const socket = net.connect(server.port, '127.0.0.1');
    socket.on('error', () => {});
    const closed = new Promise((resolve) => { socket.on('close', resolve); });
    socket.resume();
    socket.write('GET //[ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    await closed;
    expect((await server.fetch('/api/config')).status).toBe(200);
  });
});

describe('the client files', () => {
  test('every reply has the security headers and the policy the editor needs', async () => {
    for (const target of ['/', '/assets/app-1a2b.js', '/api/config', '/missing']) {
      const { headers } = await server.fetch(target);
      expect(headers.get('content-security-policy')).toBe([
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'",
        "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
      ].join('; '));
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('x-frame-options')).toBe('DENY');
      expect(headers.get('referrer-policy')).toBe('same-origin');
      expect(headers.get('x-powered-by')).toBeNull();
    }
  });
  test('the app opens at the start address, also from a join link', async () => {
    for (const target of ['/', '/?join=ABC234', '/index.html']) {
      const response = await server.fetch(target);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(await response.text()).toContain('CodeStudy Room');
    }
  });
  test('built files are compressed and cached, and HEAD sends no body', async () => {
    const zipped = await raw('/assets/app-1a2b.js', { headers: { 'accept-encoding': 'gzip' } });
    expect(zipped.headers).toMatchObject({ 'content-encoding': 'gzip', 'content-type': 'text/javascript; charset=utf-8', 'cache-control': expect.stringContaining('immutable') });
    const plain = await raw('/assets/app-1a2b.js');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(gunzipSync(zipped.body).equals(plain.body)).toBe(true);
    const head = await raw('/assets/app-1a2b.js', { method: 'HEAD' });
    expect(head).toMatchObject({ status: 200, headers: { 'content-length': String(plain.body.length) } });
    expect(head.body).toHaveLength(0);
  });
  test('files for running programs have a policy of their own, which allows evaluation and no request', async () => {
    const policy = "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'";
    for (const [name, type] of [['work-3c4d.js', 'text/javascript; charset=utf-8'], ['python/core.wasm', 'application/wasm'], ['python/library.zip', 'application/zip']]) {
      for (const method of ['GET', 'HEAD']) {
        const { status, headers } = await raw(`/assets/runner/${name}?v=1`, { method });
        expect(status).toBe(200);
        expect(headers).toMatchObject({ 'content-security-policy': policy, 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': expect.stringContaining('immutable') });
      }
    }
  });
  test.each([
    ['/assets/runner.js', 200], ['/assets/module.wasm', 200], ['/assets/runner/../app-1a2b.js', 200], ['/assets/runner/%2e%2e/app-1a2b.js', 200], ['/?x=/assets/runner/work-3c4d.js', 200],
    ['/assets/runner/', 404], ['/assets/runner/missing.js', 404], ['//assets/runner/work-3c4d.js', 404], ['/assets//runner/work-3c4d.js', 404], ['/assets/runner//work-3c4d.js', 404],
    ['/assets/runner%2fwork-3c4d.js', 404], ['/assets/%72unner/work-3c4d.js', 404], ['/assets/RUNNER/work-3c4d.js', 404], ['/assets/runner/..%2fapp-1a2b.js', 404], ['/assets/runner/..%5capp-1a2b.js', 404],
    ['/assets/runner/work-3c4d.js/', 404], ['/assets/runner/work-3c4d.js%00', 404], ['/x/assets/runner/work-3c4d.js', 404],
  ])('%s keeps the policy of the page', async (target, status) => {
    const reply = await raw(target);
    expect(reply.status).toBe(status);
    expect(reply.headers['content-security-policy']).toContain("script-src 'self';");
    expect(reply.headers['content-security-policy']).toContain("connect-src 'self'");
  });
  test('a file is compressed once, however many people ask at the same moment', async () => {
    const serve = createStaticFiles(path.join(clientDir, 'dist'));
    const ask = async (target, encoding = 'gzip, br') => {
      const reply = {};
      const response = { writeHead: (_, headers) => { reply.headers = headers; }, end: (body) => { reply.body = body; } };
      expect(await serve({ method: 'GET', headers: { 'accept-encoding': encoding } }, response, target)).toBe(true);
      return reply;
    };
    const target = '/assets/runner/python/core.wasm';
    const replies = [...await Promise.all(Array.from({ length: 6 }, () => ask(target))), await ask(target)];
    expect(replies[0].headers).toMatchObject({ 'Content-Encoding': 'gzip', 'Content-Length': replies[0].body.length });
    expect(gunzipSync(replies[0].body).toString()).toMatch(/^\/\/ runner\/python\/core\.wasm y{3000}$/);
    // The very same bytes, not an equal copy.
    for (const { body } of replies) expect(body).toBe(replies[0].body);
    // An archive is compressed already.
    expect((await raw('/assets/runner/python/library.zip', { headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding']).toBeUndefined();
  });
  test('a file that cannot be read once can be read later', async () => {
    const root = path.join(clientDir, 'moving');
    await mkdir(root);
    const file = path.join(root, 'index.html');
    await writeFile(file, 'a'.repeat(3000));
    const serve = createStaticFiles(root);
    const ask = () => new Promise((resolve, reject) => {
      serve({ method: 'GET', headers: { 'accept-encoding': 'gzip' } }, { writeHead() {}, end: resolve }, '/').catch(reject);
    });
    await rm(file);
    await expect(ask()).rejects.toThrow('ENOENT');
    await writeFile(file, 'b'.repeat(3000));
    expect(gunzipSync(await ask()).toString()).toBe('b'.repeat(3000));
  });
  test.each(['/../secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/assets/..%5c..%5csecret.txt', '/.env', '/assets', '//secret.txt', '/index.html%00.js', '/C:/Windows/win.ini'])('%s cannot leave the client folder', async (target) => {
    const { status, body } = await raw(target);
    expect(status).toBe(404);
    expect(body.toString()).not.toMatch(/outside|HIDDEN/);
  });
  test('a missing build is explained instead of failing', async () => {
    const empty = await start({ clientDir: path.join(clientDir, 'not-built') });
    const response = await empty.fetch('/');
    expect(response.status).toBe(404);
    expect((await response.json()).error.message).toContain('npm run build');
  });
});

describe('live connections', () => {
  test('need the server\'s own origin, a session cookie and the right address', async () => {
    const cookie = await server.cookie();
    const attempt = (headers, value = cookie) => new Client(server, value).open({ headers }).catch((error) => error.message);
    expect(await attempt({ origin: 'https://evil.example' })).toBe('HTTP 403');
    expect(await attempt({}, 'csr_session=unknown')).toBe('HTTP 401');
    expect(await attempt({}, `csr_session=${'A'.repeat(43)}`)).toBe('HTTP 401');
    expect((await raw('/api/config', { headers: { connection: 'Upgrade', upgrade: 'websocket' } }).catch((e) => ({ status: e.code }))).status).not.toBe(101);
  });
  test('are limited in number', async () => {
    const small = await start({ limits: { connections: 1 } });
    const [one, cookie] = [await small.client(), await small.cookie()];
    await expect(small.client(cookie)).rejects.toThrow('HTTP 503');
    await one.drop();
    await until(async () => small.client(cookie).then(() => true, () => false));
  });
  test('get the public address in the join link', async () => {
    const named = await start({ env: { PUBLIC_ORIGIN: 'https://study.example' } });
    const owner = await named.client();
    await owner.enter('room.create', { name: 'Host', solo: false });
    expect(owner.room.joinUrl).toBe(`https://study.example/?join=${owner.room.code}`);
  });
  test('are closed when the server stops, which happens promptly and only once', async () => {
    const stopping = await startServer();
    const [owner] = await stopping.room();
    // Without timers this ends only if nothing has to wait for the forced stop.
    stopTimers();
    await Promise.all([stopping.close(), stopping.close()]);
    expect(await owner.closed).toBe(1001);
    vi.useRealTimers();
    expect(owner.last('room.closed')).toEqual({ reason: 'expired' });
    await expect(stopping.fetch('/api/config')).rejects.toThrow();
  });
});

describe('configuration', () => {
  const read = (env) => readServerConfig(env);
  test.each([
    [{ NODE_ENV: 'production' }, 'Set PUBLIC_ORIGIN'], [{ NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://study.example' }, 'HTTPS'],
    [{ PUBLIC_ORIGIN: 'study.example' }, 'PUBLIC_ORIGIN'], [{ PUBLIC_ORIGIN: 'https://study.example/app' }, 'PUBLIC_ORIGIN'],
    [{ PUBLIC_ORIGIN: 'https://user@study.example' }, 'PUBLIC_ORIGIN'], [{ PUBLIC_ORIGIN: 'javascript:alert(1)' }, 'PUBLIC_ORIGIN'],
  ])('%j stops the server before it listens', (env, message) => {
    expect(() => createApp({ env, unitsDir, logger: { info() {}, warn() {}, error() {} } })).toThrow(message);
  });
  test.each(['OFF', 'false', '0', 'no', ' off', 'true', 'secret-value'])('BROWSER_RUN=%j stops the server with a message that does not repeat it', (value) => {
    expect(() => createApp({ env: { BROWSER_RUN: value }, unitsDir, logger: { info() {}, warn() {}, error() {} } })).toThrow(/^BROWSER_RUN must be "on" or "off"\.$/);
  });
  test('a browser has the agreed time for its report', () => {
    expect(SERVER_TIMINGS.browserJobMs).toBe(BROWSER_LIMITS.jobMs);
  });
  test('production may use plain HTTP on this computer only', () => {
    expect(read({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://localhost:4180' })).toMatchObject({ production: true, loopbackOnly: true });
    expect(read({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://study.example' }).loopbackOnly).toBe(false);
  });
  test('uploads are on unless they are turned off, in production too', () => {
    const production = { NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://study.example' };
    for (const env of [{}, production]) {
      expect(read(env).uploadsEnabled).toBe(true);
      expect(read({ ...env, UPLOADS_ENABLED: '' }).uploadsEnabled).toBe(true);
      expect(read({ ...env, UPLOADS_ENABLED: 'true' }).uploadsEnabled).toBe(true);
      expect(read({ ...env, UPLOADS_ENABLED: 'false' }).uploadsEnabled).toBe(false);
    }
  });
  test.each(['off', 'FALSE', '0', ' false'])('UPLOADS_ENABLED=%j stops the server instead of leaving uploads on', (value) => {
    expect(() => read({ UPLOADS_ENABLED: value })).toThrow(/^UPLOADS_ENABLED must be "true" or "false"\.$/);
  });
  test('in production only the public address is a valid origin', () => {
    const production = { production: true, publicOrigin: 'https://study.example' };
    expect(originAllowed('https://study.example', production)).toBe(true);
    expect(originAllowed('http://localhost:5173', production)).toBe(false);
    expect(originAllowed('http://localhost:5173', { production: false, publicOrigin: null })).toBe(true);
    expect(originAllowed('http://localhost.evil.example', { production: false, publicOrigin: null })).toBe(false);
  });
});

test('log lines never repeat an error message or a nested value', () => {
  const lines = [];
  const logger = createLogger((line) => lines.push(line));
  logger.error('run.finish', new Error('private source print("x")'), { type: 'execution.run', payload: { source: 'print("x")' } });
  logger.info('server.listening', { port: 1 });
  expect(lines.map((l) => JSON.parse(l))).toMatchObject([{ level: 'error', event: 'run.finish', type: 'execution.run', error: 'Error' }, { level: 'info', port: 1 }]);
  expect(lines.join('\n')).not.toMatch(/private source|print\(/);
});
