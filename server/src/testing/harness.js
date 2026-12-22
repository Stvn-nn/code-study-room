// Real HTTP and WebSocket clients for tests. Every message a client receives is checked against the
// shared contract, and kept so a test can prove what was never sent.
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { clientMessage, parseServerMessage, RESULTS } from '@codestudy/shared';
import { createApp } from '../index.js';
import { unitsDir } from './content.js';

export const FAST = { collectDeadlineMs: 400, collectRetryAtMs: [100, 200], runnerPollMs: 10, runnerPollMaxMs: 40, sweepIntervalMs: 50 };
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function until(check, what = 'a condition', ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await wait(5);
  }
}

export class Client {
  constructor(server, cookie) { Object.assign(this, { server, cookie, log: [], waiting: new Map(), ws: null, room: null }); }

  async open({ answerPings = true, headers = {} } = {}) {
    const ws = new WebSocket(`${this.server.url.replace('http', 'ws')}/live`, { headers: { origin: this.server.url, cookie: this.cookie, ...headers } });
    this.ws = ws;
    this.closed = new Promise((resolve) => { ws.on('close', (code) => resolve(code)); });
    ws.on('message', (data) => {
      const message = parseServerMessage(JSON.parse(data));
      this.log.push(message);
      if (message.type === 'presence.ping' && answerPings) this.raw({ v: 1, type: 'presence.pong', nonce: message.payload.nonce });
      const pending = this.waiting.get(message.requestId);
      if (!pending) return;
      this.waiting.delete(message.requestId);
      if (message.type === 'ack') RESULTS[pending.type].parse(message.result);
      pending.resolve(message);
    });
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('unexpected-response', (_, response) => { response.resume(); reject(new Error(`HTTP ${response.statusCode}`)); });
      ws.on('error', reject);
    });
    return this;
  }

  raw(value) { this.ws.send(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)); }

  /** Send a command and resolve with its ack or nack. */
  send(type, payload = {}, { requestId = randomUUID(), ...fields } = {}) {
    const reply = new Promise((resolve) => { this.waiting.set(requestId, { type, resolve }); });
    this.raw(clientMessage(type, { requestId, roomId: this.room?.id, payload, ...fields }));
    return reply;
  }

  /** Send a command that must succeed, and resolve with its result. */
  async ok(type, payload, fields) {
    const reply = await this.send(type, payload, fields);
    if (reply.type !== 'ack') throw new Error(`${type} was refused: ${reply.error.code}`);
    return reply.result;
  }

  /** Send a command that must be refused, and resolve with the error code. */
  async refused(type, payload, fields) {
    const reply = await this.send(type, payload, fields);
    if (reply.type !== 'nack') throw new Error(`${type} was accepted`);
    return reply.error.code;
  }

  async enter(type, payload, fields) {
    const { snapshot } = await this.ok(type, payload, fields);
    Object.assign(this, { room: snapshot.room, self: snapshot.self, snapshot });
    return snapshot;
  }

  events(type) { return this.log.filter((m) => m.type === type).map((m) => m.payload); }
  last(type) { return this.events(type).at(-1); }
  next(type, match = () => true) { return until(() => this.events(type).find(match), type); }
  replies(requestId) { return this.log.filter((m) => m.requestId === requestId); }
  session() { return this.last('round.changed')?.session ?? this.snapshot.session; }
  round() { return this.session().round; }
  roster() { return this.last('presence.roster') ?? this.snapshot.roster; }

  /** An owner command at the current revision. Resolves when this client also received the event. */
  async change(type, payload = {}) {
    const { session } = await this.ok(type, payload, { baseRevision: this.session().revision });
    await until(() => this.session().revision >= session.revision, `revision ${session.revision}`);
    return session;
  }
  submit(source, { roundId = this.round().id, submissionId = randomUUID(), language = 'Python', ...fields } = {}) {
    return this.send('submission.submit', { submissionId, language, source }, { roundId, ...fields });
  }
  run(source, { roundId = this.round().id, runId = randomUUID(), language = 'Python', stdin, ...fields } = {}) {
    return this.send('execution.run', { runId, language, source, ...(stdin === undefined ? {} : { stdin }) }, { roundId, ...fields });
  }
  async result(source, options = {}) {
    const runId = options.runId ?? randomUUID();
    const reply = await this.run(source, { ...options, runId });
    if (reply.type !== 'ack') throw new Error(`run was refused: ${reply.error.code}`);
    return this.next('execution.result', (r) => r.runId === runId);
  }
  /** Drop the connection without a goodbye. */
  async drop() { this.ws.terminate(); await this.closed; return this; }
}

export async function startServer({ env = {}, timings = {}, ...options } = {}) {
  const lines = [];
  const logger = Object.fromEntries(['debug', 'info', 'warn', 'error'].map((level) => [level, (event, ...details) => lines.push({ level, event, details })]));
  const app = createApp({ env: { NODE_ENV: 'test', STUDY_PYTHON: process.env.STUDY_PYTHON, ...env }, timings: { ...FAST, ...timings }, logger, unitsDir, ...options });
  const { port } = await app.listen({ port: 0, host: '127.0.0.1' });
  const server = { app, port, url: `http://127.0.0.1:${port}`, lines };
  server.fetch = (path, { cookie, headers = {}, ...init } = {}) => fetch(server.url + path, {
    ...init, headers: { origin: server.url, ...(cookie ? { cookie } : {}), ...headers },
  });
  server.cookie = async () => {
    const response = await server.fetch('/api/session', { method: 'POST', body: '{}' });
    return response.headers.get('set-cookie').split(';')[0];
  };
  /** A connected client, in a new browser session or in an existing one. */
  server.client = async (cookie, settings) => new Client(server, cookie ?? await server.cookie()).open(settings);
  server.room = async (names = [], { solo = false, unitId, level, host = 'Host' } = {}) => {
    const owner = await server.client();
    await owner.enter('room.create', { name: host, solo, ...(unitId ? { unitId } : {}), ...(level ? { level } : {}) });
    const guests = [];
    for (const name of names) {
      const guest = await server.client();
      await guest.enter('room.join', { name, code: owner.room.code });
      guests.push(guest);
    }
    if (names.length) await until(() => owner.roster().participants.length === names.length + 1, 'the full roster');
    return [owner, ...guests];
  };
  server.close = () => app.close();
  return server;
}
