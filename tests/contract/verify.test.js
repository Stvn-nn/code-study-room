import path from 'node:path';
import { expect, test } from 'vitest';
import { scopeFixtures } from '../../client/vite.config.js';
import { auditReport, manifestFor } from '../../scripts/verify/run-tests.mjs';
import { root } from '../../scripts/python.mjs';

const file = (name, statuses) => ({ name: path.join(root, name), assertionResults: statuses.map((status) => ({ status, fullName: 'x' })) });

test('the audit fails on missing files, empty files, skips and an absent report', () => {
  expect(auditReport({ testResults: [file('a.test.js', ['passed'])] }, ['a.test.js'])).toEqual([]);
  expect(auditReport({ testResults: [file('a.test.js', ['passed'])] }, ['b.test.js'])[0]).toMatch(/did not run/);
  expect(auditReport({ testResults: [file('a.test.js', [])] }, [])[0]).toMatch(/No tests ran/);
  expect(auditReport({ testResults: [file('a.test.js', ['skipped'])] }, [])[0]).toMatch(/skipped/);
  expect(auditReport({}, [])).toHaveLength(1);
});
test('every scope lists modules and tests, and unknown scopes are refused', async () => {
  for (const scope of ['foundation', 'core', 'backend', 'features']) {
    const m = await manifestFor(scope);
    expect(m.modules.length).toBeGreaterThan(0); expect(m.tests.length).toBeGreaterThan(5);
  }
  await expect(manifestFor('nope')).rejects.toThrow(/Unknown scope/);
});
test('a full build never uses fixtures, and scoped builds replace only siblings', () => {
  const importer = path.join(root, 'client/src/App.jsx');
  const resolve = (scope, id) => scopeFixtures(scope).resolveId(id, importer);
  expect(resolve('full', './core/wsClient.js')).toBeNull();
  expect(resolve('core', './core/wsClient.js')).toBeNull();
  expect(resolve('core', './features/UnitPicker.jsx')).toContain('fixtures');
  expect(resolve('features', './features/UnitPicker.jsx')).toBeNull();
  expect(() => scopeFixtures('partial')).toThrow(/Unknown/);
});
