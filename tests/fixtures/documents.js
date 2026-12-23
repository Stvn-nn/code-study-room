// Real documents for the material tests, created once per run by documents.py.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPython } from '../../scripts/python.mjs';

export function createDocuments() {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'documents.py');
  const { status, stdout, stderr } = spawnSync(findPython(), ['-I', '-B', script], { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', windowsHide: true });
  if (status !== 0) throw new Error(`Test documents could not be created: ${stderr.slice(-800)}`);
  return Object.fromEntries(Object.entries(JSON.parse(stdout)).map(([name, body]) => [name, Buffer.from(body, 'base64')]));
}
