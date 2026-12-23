import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'src');
const fixtures = path.resolve(here, '../tests/fixtures/modules');

// Which sibling directories each scoped build replaces with documented fixtures.
// A full build replaces nothing, and tests/contract/verify.test.js asserts that.
const FIXTURED = { full: [], foundation: ['core', 'features', 'styles'], core: ['features', 'styles'], features: ['core'] };

export function scopeFixtures(scope) {
  if (!Object.hasOwn(FIXTURED, scope)) throw new Error(`Unknown CSR_SCOPE "${scope}"`);
  return {
    name: 'csr-scope-fixtures',
    enforce: 'pre',
    resolveId(id, importer) {
      if (!FIXTURED[scope].length || !importer || !id.startsWith('.')) return null;
      const target = path.resolve(path.dirname(importer.split('?')[0]), id);
      const relative = path.relative(src, target);
      const owner = relative.split(path.sep)[0];
      if (!FIXTURED[scope].includes(owner)) return null;
      const fixture = path.join(fixtures, relative);
      if (!existsSync(fixture)) throw new Error(`No ${scope} fixture for ${relative}`);
      return fixture;
    },
  };
}

const scope = process.env.CSR_SCOPE ?? 'full';
const backend = process.env.CSR_BACKEND ?? 'http://127.0.0.1:4180';

export default defineConfig({
  root: here,
  plugins: [scopeFixtures(scope), react(), tailwindcss()],
  server: {
    port: 5173, strictPort: true,
    proxy: { '/api': { target: backend }, '/live': { target: backend, ws: true } },
  },
  build: {
    outDir: path.resolve(here, process.env.CSR_OUT_DIR ?? 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 6000,
  },
  worker: {
    format: 'es',
    rolldownOptions: {
      output: {
        // The server gives this folder its own security policy: programs and file readers run there, without any network.
        entryFileNames: ({ name }) => (/^(?:pythonRunner|javascriptRunner|documentWorker)$/.test(name) ? 'assets/runner/[name]-[hash].js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});
