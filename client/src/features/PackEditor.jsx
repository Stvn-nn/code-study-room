import { useId, useState } from 'react';
import { LIMITS } from '@codestudy/shared';
import { containsAnswer } from './reviewText.js';
import { useDrafts } from './useDrafts.js';

const PROVENANCE = {
  curated: 'From the course', preserved: 'Your original', corrected: 'Your question, corrected',
  generated: 'Generated', 'host-reviewed': 'Edited by you',
};
const CHECKS = { verified: 'Checked automatically', none: 'Practice only' };
const STATUS = { 'needs-review': 'Needs review', unavailable: 'Unavailable' };

function Variant({ variant, value, onChange, onBlur, regenerate }) {
  const id = useId();
  const { level } = variant;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
      <legend className="type-label">{level}</legend>
      <p className="type-caption text-ink-muted">
        {PROVENANCE[variant.provenance]} · {CHECKS[variant.checks]}
        {STATUS[variant.status] && <span className="text-issue"> · {STATUS[variant.status]}</span>}
      </p>
      {variant.title && <p className="type-label wrap-anywhere">{variant.title}</p>}
      {variant.note && <p className="type-caption wrap-anywhere">{variant.note}</p>}
      <label className="csr-label" htmlFor={`${id}-prompt`}>Question for {level}</label>
      <textarea
        id={`${id}-prompt`} className="csr-field csr-field-code" rows={4} maxLength={LIMITS.promptLength}
        spellCheck={false} value={value.prompt} onBlur={onBlur}
        onChange={(event) => onChange({ ...value, prompt: event.target.value })}
      />
      <label className="csr-label" htmlFor={`${id}-hint`}>Hint for {level}</label>
      <textarea
        id={`${id}-hint`} className="csr-field" rows={2} maxLength={LIMITS.hintLength} value={value.hint} onBlur={onBlur}
        onChange={(event) => onChange({ ...value, hint: event.target.value })}
      />
      {regenerate && (
        <div>
          <button
            type="button" className="csr-btn csr-btn-secondary" disabled={regenerate.disabled}
            aria-busy={regenerate.busy} onClick={regenerate.run}
          >
            Write a new {level} question
          </button>
        </div>
      )}
    </fieldset>
  );
}

/** The four prepared levels. Nothing is shared until the host has reviewed exactly this text. */
export default function PackEditor({ pack, ai, language, error, onPatchPack, onRegenerate, onPublish }) {
  const id = useId();
  const server = {
    title: pack.title,
    ...Object.fromEntries(pack.variants.map((v) => [v.level, { prompt: v.prompt, hint: v.hint }])),
  };
  const drafts = useDrafts(server, (key, value) => {
    if (key !== 'title') return onPatchPack(pack.id, { variants: [{ level: key, ...value }] });
    return value.trim() ? onPatchPack(pack.id, { title: value }) : null;
  });
  const [consent, setConsent] = useState(false);
  const [reviewed, setReviewed] = useState(null);
  const [pending, setPending] = useState(null);

  const title = drafts.value('title');
  const texts = pack.variants.map((v) => drafts.value(v.level));
  // The tick belongs to the exact words that were on screen when it was made.
  const signature = JSON.stringify([title, texts]);
  const isReviewed = reviewed === signature;

  const edit = (key, value) => {
    setReviewed(null);
    drafts.change(key, value);
  };

  const act = async (name, action) => {
    if (pending) return;
    setPending(name);
    try {
      if (await drafts.flushAll()) await action();
    } catch {
      // The composer reports the failure through `error`.
    } finally {
      setPending(null);
    }
  };

  const notReady = pack.variants.filter((v) => v.status !== 'ready').map((v) => v.level);
  const leaking = pack.variants.filter((_, i) => containsAnswer(texts[i].prompt)).map((v) => v.level);
  const blockers = [
    !title.trim() && 'Add a set title.',
    leaking.length > 0 && `Remove the answer from: ${leaking.join(', ')}.`,
    !pack.publishable && (notReady.length
      ? `Not ready yet: ${notReady.join(', ')}. See the note on each level.`
      : 'This set cannot be shared yet. See the note on each level.'),
    !isReviewed && 'Tick “I reviewed all four questions”.',
  ].filter(Boolean);

  return (
    <div className="csr-section flex min-w-0 flex-col gap-4">
      <h3>Four levels</h3>
      {pack.changeNote && <p className="wrap-anywhere">{pack.changeNote}</p>}
      <label className="csr-label" htmlFor={`${id}-title`}>
        Set title
        <input
          id={`${id}-title`} className="csr-field" maxLength={LIMITS.titleLength} value={title}
          aria-invalid={!title.trim()} onBlur={() => drafts.flush('title')}
          onChange={(event) => edit('title', event.target.value)}
        />
      </label>

      {ai.generate && (
        <label className="csr-check">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          Send this set’s source question and restrictions to the external AI service when I ask for a new question.
          Usage may cost money.
        </label>
      )}

      {pack.variants.map((variant, index) => (
        <Variant
          key={variant.level} variant={variant} value={texts[index]}
          onChange={(value) => edit(variant.level, value)} onBlur={() => drafts.flush(variant.level)}
          regenerate={ai.generate ? {
            disabled: !consent, busy: pending === variant.level,
            run: () => act(variant.level, async () => {
              setReviewed(null);
              await onRegenerate(pack.id, { level: variant.level, consent: true, language });
              drafts.discard(variant.level);
            }),
          } : null}
        />
      ))}

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <label className="csr-check">
          <input
            type="checkbox" checked={isReviewed}
            onChange={(event) => setReviewed(event.target.checked ? signature : null)}
          />
          I reviewed all four questions
        </label>
        <p className="type-caption text-ink-muted">
          Check that each keeps the same concept and restrictions, and contains no answers or private details.
        </p>
        {error && <p role="alert" className="csr-notice">{error.message}</p>}
        <div>
          <button
            type="button" className="csr-btn csr-btn-primary" disabled={blockers.length > 0}
            aria-busy={pending === 'publish'} aria-describedby={blockers.length ? `${id}-blockers` : undefined}
            onClick={() => act('publish', () => onPublish(pack.id))}
          >
            Share with room
          </button>
        </div>
        {blockers.length > 0 && (
          <ul id={`${id}-blockers`} className="type-caption text-ink-muted">
            {blockers.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
