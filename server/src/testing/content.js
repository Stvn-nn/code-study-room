// Test helpers shared by the colocated suites. Never imported by production modules.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, LEVELS } from '@codestudy/shared';
import { createContent, loadUnits } from '../content.js';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
// CSR_UNITS_DIR runs the same suites against another complete set of units.
export const unitsDir = process.env.CSR_UNITS_DIR ?? path.join(repoRoot, 'docs', 'units');
export const units = loadUnits(unitsDir);
export const content = createContent({ units, runnerLanguages: [] });

/** A context whose IDs and random choices are fixed. */
export function context(overrides = {}) {
  let n = 0;
  return { content, now: 1_000_000, newId: () => `id-${n += 1}`, random: () => 0, needs: new Map(), ...overrides };
}

/** A published set as materialStore.approvedSet returns it. */
export function approvedSet({ packId = 'pack-1', id = 'set-1', unitId = units[0].id, title = 'Week 3', fingerprint = 'a', prompt = 'Print the total.' } = {}) {
  const unit = content.unit(unitId);
  return {
    id, packId, title, unitId, fingerprint, checks: 'none',
    variants: Object.fromEntries(LEVELS.map((level, i) => [level, {
      status: 'ready', curated: false,
      exercise: {
        public: {
          id: 'draft', version: 1, unitId, unitTitle: unit.title, course: unit.course, level, title: `${title} ${i + 1}`,
          prompt: `${prompt} Part ${i + 1}.`, inputDescription: '', outputDescription: '', examples: [], restrictions: [],
          provenance: 'host-reviewed', checks: 'none',
          languages: Object.fromEntries(LANGUAGES.map((l) => [l, { status: 'supported' }])),
          starters: Object.fromEntries(LANGUAGES.map((l) => [l, ''])),
        },
        unit, checks: 'none', cases: [], commonBugs: [], hints: { hint: '', concept: '', repair: '' }, source: { label: title, page: 2 },
      },
    }])),
  };
}
