// Build docs/units/*.json from docs/units/src/*.mjs, running every reference and buggy program.
// --check rebuilds in memory and fails if anything differs from the committed files.
import { spawn } from 'node:child_process';
import { readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { exerciseCases, normalizeOutput, toPublicExercise, UnitSchema } from '@codestudy/shared';
import { findPython, root } from '../python.mjs';

const out = path.join(root, 'docs', 'units');
const src = path.join(out, 'src');
const checkOnly = process.argv.includes('--check');
const problems = [];
const WORKERS = 4;

function python(jobs) {
  return new Promise((resolve, reject) => {
    const child = spawn(findPython(), ['-I', path.join(root, 'scripts/units/run_python.py')], { stdio: ['pipe', 'pipe', 'inherit'] });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Content programs exceeded 100 seconds.')); }, 100_000);
    const chunks = [];
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`Content runner stopped with code ${code}.`));
      return resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    });
    child.stdin.end(JSON.stringify({ jobs }));
  });
}

const files = (await readdir(src)).filter((f) => f.endsWith('.mjs')).sort();
const units = await Promise.all(files.map(async (file) => ({ file, unit: (await import(pathToFileURL(path.join(src, file)))).default })));

const jobs = [];
for (const { unit } of units) {
  for (const exercise of unit.exercises) {
    for (const c of exerciseCases(exercise)) {
      jobs.push({ id: `${exercise.id}|ref|${c.id}`, source: exercise.reference.source, input: c.input });
      for (const bug of exercise.commonBugs) jobs.push({ id: `${bug.id}|${c.id}`, source: bug.source, input: c.input });
    }
  }
}
const buckets = Array.from({ length: WORKERS }, () => []);
jobs.forEach((job, i) => buckets[i % WORKERS].push(job));
const results = Object.assign({}, ...(await Promise.all(buckets.filter((b) => b.length).map(python))));

const seen = new Map();
for (const { file, unit } of units) {
  for (const exercise of unit.exercises) {
    const key = exercise.prompt.toLowerCase();
    if (seen.has(key)) problems.push(`${exercise.id}: same prompt as ${seen.get(key)}`);
    seen.set(key, exercise.id);
    for (const c of exerciseCases(exercise)) {
      const { output, error } = results[`${exercise.id}|ref|${c.id}`];
      const actual = normalizeOutput(output);
      if (error) problems.push(`${exercise.id} ${c.id}: reference stopped with ${error}`);
      const target = c.visibility === 'example' ? exercise.examples[Number(c.id.slice(1)) - 1] : exercise.tests.find((t) => t.id === c.id);
      if (target.output === undefined) target.output = actual;
      else if (normalizeOutput(target.output) !== actual) problems.push(`${exercise.id} ${c.id}: expected ${JSON.stringify(target.output)}, reference printed ${JSON.stringify(actual)}`);
      target.output = normalizeOutput(target.output);
    }
    const inputs = exerciseCases(exercise).map((c) => c.input);
    if (new Set(inputs).size !== inputs.length) problems.push(`${exercise.id}: repeated case input`);
    const signatures = new Map();
    for (const bug of exercise.commonBugs) {
      let differs = 0;
      for (const c of exerciseCases(exercise)) {
        const { output, error } = results[`${bug.id}|${c.id}`];
        bug.outputs[c.id] = error ? null : normalizeOutput(output);
        if (bug.outputs[c.id] !== c.output) differs += 1;
      }
      if (!differs) problems.push(`${bug.id}: no case tells this bug apart from a working program`);
      if (Object.values(bug.outputs).every((o) => o === null)) problems.push(`${bug.id}: only crashes, so it would match any runtime error`);
      const signature = JSON.stringify(bug.outputs);
      if (signatures.has(signature)) problems.push(`${bug.id}: same evidence as ${signatures.get(signature)}`);
      signatures.set(signature, bug.id);
    }
    const reference = normalizeOutput(exercise.reference.source);
    const visible = JSON.stringify([exercise.prompt, exercise.hints, exercise.commonBugs.map((b) => [b.misconception, b.repair])]);
    if (visible.includes(reference)) problems.push(`${exercise.id}: solution appears in learner text`);
    if (/\bwrong\b/i.test(visible)) problems.push(`${exercise.id}: coaching text uses "wrong"`);
  }
  const parsed = UnitSchema.safeParse(unit);
  if (!parsed.success) { problems.push(`${file}: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`); continue; }
  for (const exercise of parsed.data.exercises) {
    try { toPublicExercise(parsed.data, exercise); } catch (error) { problems.push(`${exercise.id}: ${error.message}`); }
  }
  const target = path.join(out, `${file.replace(/\.mjs$/, '')}.json`);
  const json = `${JSON.stringify(parsed.data, null, 1)}\n`;
  if (checkOnly) {
    const current = await readFile(target, 'utf8').catch(() => '');
    if (current.replace(/\r\n/g, '\n') !== json) problems.push(`${path.basename(target)} is out of date. Run npm run units:build.`);
  } else await writeFile(target, json);
}
const expected = new Set(files.map((f) => f.replace(/\.mjs$/, '.json')));
for (const f of (await readdir(out)).filter((name) => name.endsWith('.json'))) {
  if (expected.has(f)) continue;
  if (checkOnly) problems.push(`${f} has no source file.`); else await unlink(path.join(out, f));
}
if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
console.log(`${units.length} units, ${units.length * 4} exercises, ${jobs.length} program runs, ${problems.length} problems.`);
