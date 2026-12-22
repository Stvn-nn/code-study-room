// Locate the project's Python 3.12 environment. Fails loudly instead of using an unknown interpreter.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function findPython(env = process.env) {
  const candidates = [
    env.STUDY_PYTHON,
    path.join(root, '.venv', 'Scripts', 'python.exe'),
    path.join(root, '.venv', 'bin', 'python'),
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new Error('Python environment missing. Run "bash scripts/setup-python.sh" or set STUDY_PYTHON to its absolute path.');
  }
  return path.resolve(found);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(findPython());
