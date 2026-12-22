import { expect, test } from 'vitest';
import {
  CatalogSchema, ConfigSchema, FeedbackSchema, LIMITS, MaterialSchema, PackSchema, RoomSnapshotSchema, RunResultSchema, SubmissionMetaSchema, TIMINGS,
} from '@codestudy/shared';
import * as views from '../fixtures/views.js';

test('sample views match the schemas they stand for', () => {
  RoomSnapshotSchema.parse(views.snapshot());
  for (const run of [views.passedRun(), views.differentRun(), views.compileErrorRun(), views.providerErrorRun()]) RunResultSchema.parse(run);
  for (const level of ['hint', 'concept', 'repair']) FeedbackSchema.parse(views.feedback(level));
  ConfigSchema.parse(views.config()); CatalogSchema.parse(views.catalog()); MaterialSchema.parse(views.material()); PackSchema.parse(views.pack());
  expect(SubmissionMetaSchema.parse(views.submissionMeta()).origin).toBe('individual');
});
test('the active count equals the active names', () => {
  const { activeCount, participants } = views.roster();
  expect(participants.filter((p) => p.connection === 'active')).toHaveLength(activeCount);
});
test('timings are consistent', () => {
  expect(TIMINGS.heartbeatTimeoutMs).toBeGreaterThan(2 * TIMINGS.heartbeatIntervalMs);
  expect(Math.max(...TIMINGS.collectRetryAtMs)).toBeLessThan(TIMINGS.collectDeadlineMs);
  expect(LIMITS.codeAlphabet).not.toMatch(/[01ILOU]/);
});
