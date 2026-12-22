// Start the real server module on a free port with real units and make real requests.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { CatalogSchema, ConfigSchema } from '@codestudy/shared';
import { root } from '../python.mjs';

const { createApp } = await import(pathToFileURL(path.join(root, 'server/src/index.js')));
const app = createApp({ env: { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://127.0.0.1:1' } });
const { port } = await app.listen({ port: 0, host: '127.0.0.1' });
const get = async (url) => { const r = await fetch(`http://127.0.0.1:${port}${url}`); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };
const catalog = CatalogSchema.parse(await get('/api/catalog'));
const config = ConfigSchema.parse(await get('/api/config'));
await app.close();
if (config.runner.configured) throw new Error('The sandbox must be reported as unconfigured without credentials.');
console.log(`Server started, served ${catalog.units.length} units and stopped cleanly.`);
