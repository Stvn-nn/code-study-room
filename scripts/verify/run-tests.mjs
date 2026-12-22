// Run the test projects for one scope and refuse to pass when required files are missing, a file
// ran no tests, or anything was skipped. Usage: node scripts/verify/run-tests.mjs <scope|all>
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from '../python.mjs';

export function auditReport(report, required) {
  const problems = [];
  const files = new Map((report.testResults ?? []).map((r) => [path.relative(root, r.name).replace(/\\/g, '/'), r]));
  for (const file of required) if (!files.has(file)) problems.push(`Required test file did not run: ${file}`);
  for (const [file, result] of files) {
    if (!result.assertionResults.length) problems.push(`No tests ran in ${file}`);
    for (const t of result.assertionResults) if (t.status !== 'passed') problems.push(`${t.status}: ${file} > ${t.fullName}`);
  }
  if (!files.size) problems.push('No test files ran.');
  return problems;
}

export async function manifestFor(scope) {
  const manifest = JSON.parse(await readFile(path.join(root, 'scripts/verify/manifest.json'), 'utf8'));
  const scopes = scope === 'all' ? Object.keys(manifest) : [scope];
  if (!scopes.every((s) => Object.hasOwn(manifest, s))) throw new Error(`Unknown scope "${scope}"`);
  const pick = (key) => [...new Set(scopes.flatMap((s) => manifest[s][key]))];
  // Shared and contract tests belong to every scope.
  return { projects: pick('projects'), modules: pick('modules'), tests: [...new Set([...manifest.foundation.tests, ...pick('tests')])] };
}

if (process.argv[1]?.endsWith('run-tests.mjs')) {
  const scope = process.argv[2] ?? 'all';
  const { projects, modules, tests } = await manifestFor(scope);
  const missing = [...modules, ...tests].filter((f) => !existsSync(path.join(root, f)));
  if (missing.length) { console.error(`Missing required files for ${scope}:\n${missing.join('\n')}`); process.exit(1); }
  const output = path.join(root, '.verify', `tests-${scope}.json`);
  await mkdir(path.dirname(output), { recursive: true });
  // Clear the previous report so an old pass can never be read as this run.
  await writeFile(output, '{}');
  const args = [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${output}`, ...projects.flatMap((p) => ['--project', p])];
  const code = await new Promise((resolve) => { spawn(process.execPath, args, { cwd: root, stdio: 'inherit' }).on('close', resolve); });
  const problems = auditReport(JSON.parse(await readFile(output, 'utf8')), tests);
  if (problems.length) console.error(problems.join('\n'));
  if (code !== 0 || problems.length) process.exit(1);
  console.log(`Tests for ${scope}: all required files ran with nothing skipped.`);
}
