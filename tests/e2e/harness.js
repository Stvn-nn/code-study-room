// Shared setup for the browser suite. Each worker runs the real server and the production client build
// on a free port, with a loopback stand-in for the hosted sandbox. Every person gets their own browser context.
import net from 'node:net';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test as base } from '@playwright/test';
import WebSocket from 'ws';
import { createApp } from '../../server/src/index.js';
import { startFakeJudge0 } from '../fakes/judge0.mjs';
import { findPython, root } from '../../scripts/python.mjs';

export { expect };
export const SHOTS = path.join(root, '.verify', 'shots');

const FAST = {
  heartbeatIntervalMs: 1_000, heartbeatTimeoutMs: 4_000, reconnectGraceMs: 6_000,
  collectDeadlineMs: 3_000, collectRetryAtMs: [500, 1_500], sweepIntervalMs: 500,
};
const ROOMY = { joinAttemptsPerMinute: 500, messagesPerMinute: 5_000, runsPerMinute: 500 };

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

async function startApp({ timings = {}, env = {} } = {}) {
  const clientDir = path.join(root, 'client', 'dist');
  if (!existsSync(path.join(clientDir, 'index.html'))) throw new Error('client/dist is missing. Run npm run build first.');
  const judge = await startFakeJudge0();
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const logs = [];
  const keep = (...parts) => logs.push(parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' '));
  const app = createApp({
    env: { NODE_ENV: 'test', PUBLIC_ORIGIN: url, STUDY_PYTHON: findPython(), UPLOADS_ENABLED: 'true', ...judge.env, ...env },
    timings: { ...FAST, ...timings }, limits: ROOMY, clientDir,
    logger: { info: keep, warn: keep, error: keep, debug: keep },
  });
  await app.listen({ port, host: '127.0.0.1' });
  return { url, port, judge, logs, close: async () => { await app.close(); await judge.close(); } };
}

/** A cable that can be pulled: a TCP relay to the server whose connections can be cut and refused. */
async function startCable(target) {
  const open = new Set();
  let connected = true;
  const relay = net.createServer((near) => {
    if (!connected) { near.destroy(); return; }
    const far = net.connect(target, '127.0.0.1');
    for (const s of [near, far]) {
      open.add(s);
      s.on('error', () => {}).on('close', () => { open.delete(s); near.destroy(); far.destroy(); });
    }
    near.pipe(far).pipe(near);
  });
  await new Promise((resolve) => { relay.listen(0, '127.0.0.1', resolve); });
  const cut = () => { connected = false; for (const s of open) s.destroy(); };
  return {
    url: `http://127.0.0.1:${relay.address().port}`, cut, restore: () => { connected = true; },
    close: () => { cut(); return new Promise((resolve) => { relay.close(resolve); }); },
  };
}

export function createTest(options) {
  return base.extend({
    app: [async ({}, use) => { // eslint-disable-line no-empty-pattern -- Playwright requires the pattern
      const app = await startApp(options);
      await use(app);
      await app.close();
    }, { scope: 'worker' }],
    /** person(options) opens a new browser context, so nobody shares cookies or storage. */
    person: async ({ browser, app }, use) => {
      const cleanup = [];
      const problems = [];
      await use(async ({ cable = false, path: at = '/', ...contextOptions } = {}) => {
        const line = cable ? await startCable(app.port) : null;
        const context = await browser.newContext(contextOptions);
        cleanup.push(async () => { await context.close(); await line?.close(); });
        const page = await context.newPage();
        const someone = { context, page, cable: line, base: line?.url ?? app.url, received: [], sent: [] };
        watch(page, someone);
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
        await page.goto(at.startsWith('http') ? at : someone.base + at);
        return someone;
      });
      for (const close of cleanup) await close();
      expect(problems, 'uncaught page errors or blocked resources').toEqual([]);
    },
  });
}

function watch(page, log) {
  page.on('websocket', (socket) => {
    const parse = ({ payload }) => JSON.parse(payload.toString());
    socket.on('framereceived', (frame) => log.received.push(parse(frame)));
    socket.on('framesent', (frame) => log.sent.push(parse(frame)));
  });
}

/* ------------------------------------------------------------- what people do */

export async function startSolo({ page }, { name = 'Ana', course, unit = 'Loops', level = 'Foundation', language = 'Python' } = {}) {
  await fillLobby(page, { name, course, unit, level, language });
  await page.getByRole('radio', { name: 'Practice solo' }).check();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(question(page)).toBeVisible();
}
export async function createRoom({ page }, { name = 'Host', course, unit = 'Loops', level = 'Foundation', language = 'Python' } = {}) {
  await fillLobby(page, { name, course, unit, level, language });
  await page.getByRole('radio', { name: 'Host a room' }).check();
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(question(page)).toBeVisible();
  return page.getByTestId('room-code').innerText();
}
async function fillLobby(page, { name, course = 'Programming Fundamentals', unit, level, language }) {
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  await page.getByRole('combobox', { name: 'Course' }).selectOption(course);
  await page.getByRole('combobox', { name: 'Unit' }).selectOption({ label: unit });
  await page.getByRole('combobox', { name: 'Difficulty' }).selectOption(level);
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption(language);
}
export async function joinRoom({ page }, code, name) {
  await openJoining(page);
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  await page.getByRole('textbox', { name: 'Room code' }).fill(code);
  await page.getByRole('button', { name: 'Join room' }).click();
  await expect(question(page)).toBeVisible();
}
/** The join form. A join link opens it by itself. */
export async function openJoining(page) {
  const toggle = page.getByRole('button', { name: 'Join with code' });
  if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click();
}
export const question = (page) => page.getByRole('region', { name: 'Question', exact: true });
export const questionTitle = (page) => question(page).getByRole('heading', { level: 1 });
export const settings = (page) => page.getByRole('dialog', { name: 'Room settings' });
export async function openSettings(page) {
  await page.getByRole('button', { name: 'Difficulty & room settings' }).click();
  await expect(host(page)).toBeVisible();
}
export async function closeSettings(page) {
  await settings(page).getByRole('button', { name: 'Done' }).click();
  await expect(settings(page)).toBeHidden();
}
// Inside the room settings dialog, so it exists only while that is open.
export const host = (page) => page.getByRole('region', { name: 'Host controls' });
export const people = (page) => page.getByRole('region', { name: 'Participants' });
export const names = (page) => people(page).getByRole('list', { name: 'Participant names' }).getByRole('listitem');
export const feedback = (page) => page.getByRole('region', { name: 'Feedback', exact: true });
export const compare = (page) => page.getByRole('region', { name: 'Compare approaches' });
export const openCompare = (page) => page.getByRole('tab', { name: /^Compare/ }).click();
export const removal = (page) => page.getByRole('dialog', { name: 'Remove participants' });
export const openRemoval = (page) => people(page).getByRole('button', { name: 'Remove', exact: true }).click();
export const outputButton = (page) => page.getByRole('button', { name: 'Output', exact: true });
export async function openOutput(page) {
  if (await outputButton(page).getAttribute('aria-expanded') !== 'true') await outputButton(page).click();
}
export const editor = (page) => page.getByTestId('editor-host');
export const runStatus = (page) => page.getByRole('status', { name: 'Run status' });
export const mySubmission = (page) => page.getByRole('status', { name: 'Submission status' });
export async function setLevel(page, level) {
  await openSettings(page);
  await host(page).getByRole('group', { name: 'Difficulty' }).getByRole('button', { name: level }).click();
  await closeSettings(page);
}

/** Paste over the editor's text, then check that the saved draft is exact. */
export async function writeCode(page, source) {
  await page.getByRole('textbox', { name: 'Code', exact: true }).focus();
  await page.keyboard.press('ControlOrMeta+A');
  // A real paste. Typed text would be re-indented by the editor's language rules, as it should be.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((text) => navigator.clipboard.writeText(text), source);
  await page.keyboard.press('ControlOrMeta+V');
  await expect.poll(() => page.evaluate(
    (text) => Object.values(window.localStorage).some((v) => v.includes(JSON.stringify(text).slice(1, -1))), source,
  ), { message: 'the draft is saved exactly as written' }).toBe(true);
}
export async function run(page) {
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(runStatus(page)).not.toHaveText(/Running your code|Not run yet/);
}
export async function submit(page) {
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(mySubmission(page)).toContainText('Submitted');
}
export async function forceSubmit(page) {
  await openSettings(page);
  await host(page).getByRole('button', { name: 'Submit for everyone' }).click();
  await host(page).getByRole('button', { name: 'Collect now' }).click();
  await closeSettings(page);
}

/** People without a browser: real sessions on real sockets that answer pings, for large rooms. */
export async function crowd({ url }, code, names) {
  const members = await Promise.all(names.map(async (name) => {
    const reply = await fetch(`${url}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: '{}' });
    const cookie = reply.headers.get('set-cookie').split(';')[0];
    const socket = new WebSocket(`${url.replace('http', 'ws')}/live`, { headers: { Cookie: cookie, Origin: url } });
    const received = [];
    socket.on('error', () => {});
    socket.on('message', (data) => {
      const message = JSON.parse(data);
      received.push(message);
      if (message.type === 'presence.ping') socket.send(JSON.stringify({ v: 1, type: 'presence.pong', nonce: message.payload.nonce }));
    });
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    return { name, socket, received };
  }));
  // One after another, so the order of the list is known.
  for (const { name, socket, received } of members) {
    socket.send(JSON.stringify({ v: 1, type: 'room.join', requestId: `join-${name}`, payload: { name, code } }));
    await expect.poll(() => received.some((m) => m.type === 'ack' && m.requestId === `join-${name}`)).toBe(true);
  }
  return members;
}

/** Send hand-written commands on a second socket with this person's own cookie. Returns the replies in order. */
export function rawCommands(page, commands) {
  return page.evaluate(async (list) => {
    const socket = new WebSocket(`${window.location.origin.replace('http', 'ws')}/live`);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('socket refused')); });
    const replies = [];
    for (const [index, command] of list.entries()) {
      const requestId = command.requestId ?? `raw-${index}-${Math.random()}`;
      replies.push(await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no reply to ${command.type}`)), 8000);
        const listen = ({ data }) => {
          const message = JSON.parse(data);
          if (message.requestId !== requestId) return;
          clearTimeout(timer); socket.removeEventListener('message', listen); resolve(message);
        };
        socket.addEventListener('message', listen);
        socket.send(JSON.stringify({ v: 1, payload: {}, ...command, requestId }));
      }));
    }
    socket.close();
    return replies;
  }, commands);
}
/** The room and round this person's own connection last saw. */
export function whereabouts({ received }) {
  const found = { roomId: null, roundId: null };
  for (const m of received) {
    const snapshot = m.type === 'ack' ? m.result?.snapshot : null;
    if (snapshot) { found.roomId = snapshot.room.id; found.roundId = snapshot.session.round.id; }
    const changed = m.type === 'round.changed' ? m.payload.session : m.type === 'ack' ? m.result?.session : null;
    if (changed) found.roundId = changed.round.id;
  }
  return found;
}

/* ---------------------------------------------------------- authored content */

const FILES = { u4: 'u04-loops', u6: 'u06-strings' };
export function authored(id) {
  const unit = JSON.parse(readFileSync(path.join(root, 'docs/units', `${FILES[id.split('.')[0]]}.json`), 'utf8'));
  return unit.exercises.find((e) => e.id === id);
}
export const bugOf = (exercise, key) => exercise.commonBugs.find((b) => b.id.endsWith(`.${key}`));
