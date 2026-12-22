import { afterAll, beforeAll, expect, test } from 'vitest';
import { LANGUAGE_IDS, startFakeJudge0 } from '../fakes/judge0.mjs';

let fake;
beforeAll(async () => { fake = await startFakeJudge0(); });
afterAll(() => fake.close());
const b64 = (v) => Buffer.from(v).toString('base64');
const call = (path, options = {}) => fetch(fake.url + path, { ...options, headers: { 'x-auth-token': 'test-token', 'content-type': 'application/json', ...options.headers } });

async function runAll(submissions) {
  const tokens = (await (await call('/submissions/batch?base64_encoded=true', { method: 'POST', body: JSON.stringify({ submissions }) })).json()).map((t) => t.token);
  for (let i = 0; i < 100; i += 1) {
    const { submissions: list } = await (await call(`/submissions/batch?base64_encoded=true&tokens=${tokens.join(',')}`)).json();
    if (list.every((s) => s.status.id > 2)) return list;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('fake did not finish');
}
test('runs both test languages, reports failures by status and needs the token', async () => {
  const list = await runAll([
    { language_id: LANGUAGE_IDS.Python, source_code: b64('print(int(input()) * 2)'), stdin: b64('21\n') },
    { language_id: LANGUAGE_IDS.JavaScript, source_code: b64('console.log("ok")'), stdin: '' },
    { language_id: LANGUAGE_IDS.Python, source_code: b64('print(1/0)'), stdin: '' },
    { language_id: LANGUAGE_IDS['C++'], source_code: b64('// fake:compile-error'), stdin: '' },
  ]);
  expect(list.map((s) => s.status.id)).toEqual([3, 3, 11, 6]);
  expect(Buffer.from(list[0].stdout, 'base64').toString().trim()).toBe('42');
  expect((await call('/languages', { headers: { 'x-auth-token': 'nope' } })).status).toBe(401);
  fake.behavior.mode = 'down';
  expect((await call('/languages')).status).toBe(503);
  fake.behavior.mode = 'ok';
});
