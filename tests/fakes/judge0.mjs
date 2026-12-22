// TEST ONLY. A loopback stand-in for a Judge0-compatible sandbox. It runs programs written by this
// repository's own tests, so it must never be pointed at by a real deployment.
// C and C++ sources are answered from "fake:" markers because no compiler is assumed.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { findPython } from '../../scripts/python.mjs';

export const LANGUAGE_IDS = { Python: 71, Java: 62, 'C++': 54, C: 50, JavaScript: 63, 'C#': 51 };
const b64 = (v) => (v === null ? null : Buffer.from(v).toString('base64'));
const text = (v) => Buffer.from(v ?? '', 'base64').toString('utf8');

function runProgram(command, args, stdin) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, stdio: 'pipe' });
    let stdout = ''; let stderr = ''; let late = false;
    const timer = setTimeout(() => { late = true; child.kill(); }, 5000);
    child.stdout.on('data', (d) => { stdout += d; }); child.stderr.on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {});
    child.on('close', (code) => {
      clearTimeout(timer);
      if (late) return resolve({ status: 5, stdout, stderr });
      return resolve({ status: code === 0 ? 3 : 11, stdout, stderr });
    });
    child.stdin.end(stdin);
  });
}

async function execute({ language_id: id, source_code: source, stdin }) {
  const code = text(source);
  const input = text(stdin);
  if (code.includes('fake:compile-error')) {
    return { status: 6, stdout: null, stderr: null, compile: "main.cpp: In function 'int main()':\nmain.cpp:3:5: error: expected ';' before 'return'\n" };
  }
  if (code.includes('fake:timeout')) return { status: 5, stdout: null, stderr: null };
  if (code.includes('fake:internal')) return { status: 13, stdout: null, stderr: null };
  if (id === LANGUAGE_IDS.Python) return runProgram(findPython(), ['-I', '-c', code], input);
  if (id === LANGUAGE_IDS.JavaScript) return runProgram(process.execPath, ['-e', code], input);
  return { status: 3, stdout: code.match(/fake:prints (.*)/)?.[1] ?? '', stderr: null };
}

/** Start the fake. `behavior.mode` may be changed during a test: 'ok', 'down' or 'slow'. */
export async function startFakeJudge0({ token = 'test-token', port = 0 } = {}) {
  const behavior = { mode: 'ok' };
  const requests = [];
  const results = new Map();
  let next = 1;
  const accept = (submission) => {
    const id = `fake-${next++}`;
    results.set(id, null);
    execute(submission).then((r) => results.set(id, r));
    return id;
  };
  const view = (id) => {
    const r = results.get(id);
    const base = { token: id, stdout: null, stderr: null, compile_output: null, message: null, time: '0.01', memory: 3000 };
    if (r === undefined) return null;
    if (r === null) return { ...base, status: { id: 2, description: 'Processing' } };
    return { ...base, stdout: b64(r.stdout), stderr: b64(r.stderr), compile_output: b64(r.compile ?? null), status: { id: r.status, description: '' } };
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fake');
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    requests.push({ method: req.method, path: url.pathname, body });
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (behavior.mode === 'down') return send(503, { error: 'queue is full' });
    if (behavior.mode === 'slow') await new Promise((r) => setTimeout(r, 1500));
    if (req.headers['x-auth-token'] !== token) return send(401, { error: 'unauthorized' });
    if (url.pathname === '/languages') return send(200, Object.entries(LANGUAGE_IDS).map(([name, id]) => ({ id, name })));
    if (url.pathname === '/submissions/batch' && req.method === 'POST') return send(201, body.submissions.map((s) => ({ token: accept(s) })));
    if (url.pathname === '/submissions/batch') return send(200, { submissions: url.searchParams.get('tokens').split(',').map(view) });
    if (url.pathname === '/submissions' && req.method === 'POST') return send(201, { token: accept(body) });
    const id = url.pathname.match(/^\/submissions\/([\w-]+)$/)?.[1];
    const one = id && view(id);
    return one ? send(200, one) : send(404, { error: 'not found' });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, behavior, requests,
    env: { JUDGE0_URL: url, JUDGE0_AUTH_TOKEN: token, JUDGE0_LANGUAGE_IDS: JSON.stringify(LANGUAGE_IDS) },
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}
