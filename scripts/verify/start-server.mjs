// Start the real server module on a free port with real units and make real requests.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { BROWSER_LANGUAGES, CatalogSchema, ConfigSchema } from '@codestudy/shared';
import { root } from '../python.mjs';

const { createApp } = await import(pathToFileURL(path.join(root, 'server/src/index.js')));

async function visit(env) {
  const app = createApp({ env: { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://127.0.0.1:1', ...env } });
  const { port } = await app.listen({ port: 0, host: '127.0.0.1' });
  const get = async (url) => { const r = await fetch(`http://127.0.0.1:${port}${url}`); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };
  try {
    return { catalog: CatalogSchema.parse(await get('/api/catalog')), config: ConfigSchema.parse(await get('/api/config')) };
  } finally { await app.close(); }
}

const { catalog, config: { runner } } = await visit({});
for (const list of [runner.languages, runner.browser]) {
  if (list.join() !== BROWSER_LANGUAGES.join()) throw new Error('Without credentials exactly the browser languages must be offered.');
}
const off = (await visit({ BROWSER_RUN: 'off' })).config.runner;
if (off.configured || off.languages.length) throw new Error('With browser runs off, the sandbox must be reported as unconfigured without credentials.');
console.log(`Server started twice, served ${catalog.units.length} units and stopped cleanly.`);
