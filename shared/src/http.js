import { z } from 'zod';
import { ACTIVITIES, BROWSER_LANGUAGES, COURSES, LANGUAGES, LEVELS, LIMITS, PACK_KINDS, PROVENANCE } from './constants.js';

const id = z.string().min(1).max(100);

/** GET /api/config */
export const ConfigSchema = z.strictObject({
  runner: z.strictObject({
    // languages: everything that can run, in any way. configured: that list is not empty.
    configured: z.boolean(), languages: z.array(z.enum(LANGUAGES)),
    // The part of languages that runs in the learner's own browser.
    browser: z.array(z.enum(BROWSER_LANGUAGES)),
  }),
  ai: z.strictObject({ review: z.boolean(), generate: z.boolean() }),
  uploads: z.strictObject({ enabled: z.boolean(), ocr: z.boolean() }),
  // True when the public address only works on this computer, so a QR code cannot help a phone.
  loopbackOnly: z.boolean(),
});

/** GET /api/catalog. No hints, invariants or tests. */
export const CatalogSchema = z.strictObject({
  courses: z.array(z.enum(COURSES)), levels: z.array(z.enum(LEVELS)),
  languages: z.array(z.enum(LANGUAGES)), activities: z.array(z.enum(ACTIVITIES)),
  units: z.array(z.strictObject({
    id, course: z.enum(COURSES), title: z.string(), concept: z.string(),
    exercises: z.array(z.strictObject({ id, level: z.enum(LEVELS), title: z.string() })).length(4),
  })),
});

/** One extracted question. Private to the host. */
export const MaterialItemSchema = z.strictObject({
  id, materialId: id, status: z.enum(['ready', 'needs-review', 'unavailable']), reasons: z.array(z.string()),
  startPage: z.number().int().min(1), endPage: z.number().int().min(1),
  method: z.enum(['text', 'pdf-text', 'ocr', 'document', 'slides']),
  original: z.string(), working: z.string(),
  suggestion: z.strictObject({ text: z.string(), reason: z.string(), origin: z.enum(['local', 'ai']) }).nullable(),
  decision: z.enum(['pending', 'accepted', 'rejected']),
  excluded: z.boolean(), restrictions: z.string(),
  unitId: id.nullable(), level: z.enum(LEVELS), language: z.enum(LANGUAGES).nullable(),
});

export const MaterialSchema = z.strictObject({
  id, name: z.string(), bytes: z.number().int().min(0),
  status: z.enum(['queued', 'reading', 'done', 'failed']), error: z.string().nullable(),
  pages: z.array(z.strictObject({ number: z.number().int().min(1), hasImage: z.boolean(), warning: z.string() })),
  items: z.array(MaterialItemSchema),
});

export const PackVariantSchema = z.strictObject({
  level: z.enum(LEVELS), title: z.string(), prompt: z.string(), hint: z.string(),
  provenance: z.enum(PROVENANCE), checks: z.enum(['verified', 'none']),
  status: z.enum(['ready', 'needs-review', 'unavailable']), note: z.string(),
});

/** A draft set. Private to the host until session.publishSet succeeds. */
export const PackSchema = z.strictObject({
  id, title: z.string(), unitId: id, kind: z.enum(PACK_KINDS), restrictions: z.string(), itemId: id,
  variants: z.array(PackVariantSchema).length(4), changeNote: z.string(),
  languages: z.array(z.enum(LANGUAGES)), publishable: z.boolean(),
});

export const MaterialsViewSchema = z.strictObject({
  materials: z.array(MaterialSchema), packs: z.array(PackSchema),
});

export const ItemPatchSchema = z.strictObject({
  working: z.string().max(12_000), restrictions: z.string().max(LIMITS.restrictionsLength),
  unitId: id, level: z.enum(LEVELS), language: z.enum(LANGUAGES).nullable(),
  excluded: z.boolean(), decision: z.enum(['accepted', 'rejected', 'pending']),
  // Puts the original transcription back and clears the decision.
  restore: z.literal(true),
}).partial();

export const PreparePackSchema = z.strictObject({
  kind: z.enum(PACK_KINDS), useAi: z.boolean(), consent: z.boolean(), language: z.enum(LANGUAGES),
});

export const PackPatchSchema = z.strictObject({
  title: z.string().trim().min(1).max(LIMITS.titleLength),
  variants: z.array(z.strictObject({
    level: z.enum(LEVELS), prompt: z.string().max(LIMITS.promptLength), hint: z.string().max(LIMITS.hintLength),
  })).max(4),
}).partial();

export const ConsentSchema = z.strictObject({ consent: z.boolean(), language: z.enum(LANGUAGES) });
