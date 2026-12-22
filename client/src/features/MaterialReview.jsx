import { useId, useState } from 'react';
import { LEVELS, LIMITS, PACK_KINDS } from '@codestudy/shared';
import PackEditor from './PackEditor.jsx';
import { containsAnswer, lineDiff, mentionsAnswer } from './reviewText.js';
import { useDrafts } from './useDrafts.js';

const STATUS = { ready: 'Ready', 'needs-review': 'Needs review', unavailable: 'Unavailable' };
const METHOD = {
  text: 'Read from text', 'pdf-text': 'Read from PDF text', ocr: 'Read from an image by text recognition',
  document: 'Read from a document', slides: 'Read from slides',
};
const KINDS = {
  Hybrid: 'Keeps your question at its level and uses related course exercises for the other levels.',
  Preserve: 'Keeps your exact question at its level. You write or approve the other three.',
  Recreate: 'Uses new questions on the same concept at every level, not your wording.',
};
const MARKS = {
  add: ['+', 'Added: ', 'csr-diff-add'], remove: ['−', 'Removed: ', 'csr-diff-remove'], same: [' ', '', undefined],
};

const pagesOf = (item) => (item.startPage === item.endPage
  ? `page ${item.startPage}` : `pages ${item.startPage} to ${item.endPage}`);
const firstLine = (text) => text.split('\n').find((line) => line.trim())?.trim() ?? 'No readable text';

function Suggestion({ suggestion, current }) {
  return (
    <>
      <p className="type-caption text-ink-muted">
        {suggestion.origin === 'ai' ? 'Suggested by the AI service' : 'Suggested by a local check'}. {suggestion.reason}
      </p>
      <p className="type-caption text-ink-muted">Lines marked + are added and lines marked − are removed.</p>
      <div role="group" aria-label="Suggested change" tabIndex={0} className="csr-diff">
        {lineDiff(current, suggestion.text).map((line, index) => {
          const [mark, spoken, className] = MARKS[line.type];
          return (
            <div key={index} className={className}>
              <span aria-hidden="true">{mark}</span>
              <span className="sr-only">{spoken}</span>
              <span className="min-w-0">{line.text || ' '}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function ItemReview({
  item, material, pack, catalog, ai, error, pageImageUrl,
  onPatchItem, onReparseItem, onReviewItem, onPrepare, onPatchPack, onRegenerate, onPublish,
}) {
  const id = useId();
  const drafts = useDrafts({
    working: item.working, restrictions: item.restrictions, unitId: item.unitId ?? '', level: item.level,
    language: item.language ?? '',
  }, (key, value) => onPatchItem(item.id, { [key]: key === 'language' ? value || null : value }));
  const [kind, setKind] = useState('Hybrid');
  const [useAi, setUseAi] = useState(false);
  const [prepareConsent, setPrepareConsent] = useState(false);
  const [reviewConsent, setReviewConsent] = useState(false);
  const [pending, setPending] = useState(null);

  const working = drafts.value('working');
  const unitId = drafts.value('unitId');
  const language = drafts.value('language') || 'Python';
  const answerInText = containsAnswer(working);
  const flagged = answerInText || mentionsAnswer(item.reasons);
  const images = material.pages.filter((p) => p.hasImage && p.number >= item.startPage && p.number <= item.endPage);

  const choose = (key, value) => {
    drafts.change(key, value);
    drafts.flush(key);
  };

  const act = async (name, action, { save = true } = {}) => {
    if (pending) return;
    setPending(name);
    try {
      if (!save || await drafts.flushAll()) await action();
    } catch {
      // The composer reports the failure through `error`.
    } finally {
      setPending(null);
    }
  };
  // Changes that replace the question text drop the local copy so the server's text shows.
  const replaceText = (name, action, options) => act(name, async () => {
    await action();
    drafts.discard('working');
  }, options);

  const blocker = (item.excluded && 'Include this question first.')
    || (item.status === 'unavailable' && 'This question cannot be used. See the reasons above.')
    || (!working.trim() && 'Add the question text first.')
    || (answerInText && 'Remove the answer from the question text first.')
    || (!unitId && 'Choose a concept first.')
    || (useAi && !prepareConsent && 'Confirm what is sent to the AI service first.')
    || null;

  const button = (name, label, onClick, variant = 'secondary', disabled = false) => (
    <button type="button" className={`csr-btn csr-btn-${variant}`} aria-busy={pending === name} disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );
  const select = (key, label, children) => (
    <label className="csr-label" htmlFor={`${id}-${key}`}>
      {label}
      <select
        id={`${id}-${key}`} className="csr-field" value={drafts.value(key)} disabled={key === 'unitId' && !catalog}
        onChange={(event) => choose(key, event.target.value)}
      >
        {children}
      </select>
    </label>
  );

  const original = (
    <pre role="group" aria-label="Original text" tabIndex={0} className="csr-evidence">{item.original}</pre>
  );

  return (
    <section aria-label="Review question" className="csr-section flex min-w-0 flex-col gap-4">
      <div className="min-w-0 wrap-anywhere">
        <h3>Question from {material.name}, {pagesOf(item)}</h3>
        <p className="type-caption text-ink-muted">{METHOD[item.method]}</p>
        <p className={item.status === 'ready' ? 'text-success' : 'text-issue'}>
          {STATUS[item.status]}{item.excluded ? ' · Excluded' : ''}
        </p>
        {item.reasons.length > 0 && (
          <ul aria-label="Reasons" className="type-caption">
            {item.reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        )}
      </div>
      {flagged && (
        <p className="csr-notice">
          Possible answer key. This text may contain a solution, so remove it before preparing or sharing a question.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <h4>Original</h4>
          {images.map((page) => (
            <img
              key={page.number} className="csr-page-image" loading="lazy"
              src={pageImageUrl(material.id, page.number)} alt={`Page ${page.number} of ${material.name}`}
            />
          ))}
          {flagged ? (
            <details>
              <summary className="csr-summary">Show original text, which may include an answer</summary>
              {original}
            </details>
          ) : original}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <label className="csr-label" htmlFor={`${id}-working`}>Question text</label>
          <textarea
            id={`${id}-working`} className="csr-field csr-field-code" maxLength={12_000} spellCheck={false}
            rows={Math.min(16, Math.max(6, working.split('\n').length + 1))} value={working}
            onChange={(event) => drafts.change('working', event.target.value)} onBlur={() => drafts.flush('working')}
          />
          <p className="type-caption text-ink-muted">Saved as you go. Reading again replaces your edits.</p>
          <div className="flex flex-wrap gap-2">
            {button('restore', 'Restore original', () => {
              drafts.discard('working');
              act('restore', () => onPatchItem(item.id, { restore: true }), { save: false });
            })}
            {button('reparse', 'Read again', () => {
              drafts.discard('working');
              act('reparse', () => onReparseItem(item.id), { save: false });
            })}
            {button('exclude', item.excluded ? 'Include again' : 'Exclude',
              () => act('exclude', () => onPatchItem(item.id, { excluded: !item.excluded })), 'quiet')}
          </div>
        </div>
      </div>

      {item.suggestion && item.decision === 'pending' && (
        <div className="flex min-w-0 flex-col gap-2">
          <h4>Suggested change</h4>
          <Suggestion suggestion={item.suggestion} current={working} />
          <div className="flex flex-wrap gap-2">
            {button('accept', 'Accept suggestion', () => replaceText('accept', () => onPatchItem(item.id, { decision: 'accepted' })))}
            {button('reject', 'Reject suggestion', () => act('reject', () => onPatchItem(item.id, { decision: 'rejected' })))}
          </div>
        </div>
      )}
      {item.decision === 'accepted' && <p className="type-caption text-ink-muted">You accepted the suggested change.</p>}
      {item.decision === 'rejected' && <p className="type-caption text-ink-muted">You rejected the suggested change.</p>}

      {ai.review && (
        <div className="flex flex-col items-start gap-2">
          <label className="csr-check">
            <input type="checkbox" checked={reviewConsent} onChange={(event) => setReviewConsent(event.target.checked)} />
            Send this question’s text{images.length ? ' and page image' : ''} to the external AI service for a private check.
            Usage may cost money.
          </label>
          {button('review', 'Check with AI', () => act('review', async () => {
            await onReviewItem(item.id, { consent: true, language });
            setReviewConsent(false);
          }), 'secondary', !reviewConsent)}
        </div>
      )}

      <div className="csr-compare">
        {select('unitId', 'Concept', (
          <>
            {!drafts.value('unitId') && <option value="">Choose a concept</option>}
            {catalog?.courses.map((course) => (
              <optgroup key={course} label={course}>
                {catalog.units.filter((u) => u.course === course).map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
              </optgroup>
            ))}
          </>
        ))}
        {select('level', 'Source level', LEVELS.map((level) => <option key={level} value={level}>{level}</option>))}
        {select('language', 'Source language', (
          <>
            <option value="">Not code</option>
            {(catalog?.languages ?? []).map((name) => <option key={name} value={name}>{name}</option>)}
          </>
        ))}
      </div>
      <label className="csr-label" htmlFor={`${id}-restrictions`}>
        Restrictions
        <textarea
          id={`${id}-restrictions`} className="csr-field" rows={2} maxLength={LIMITS.restrictionsLength}
          value={drafts.value('restrictions')} onBlur={() => drafts.flush('restrictions')}
          onChange={(event) => drafts.change('restrictions', event.target.value)}
        />
      </label>

      <div className="flex min-w-0 flex-col gap-2">
        <label className="csr-label" htmlFor={`${id}-kind`}>
          Practice type
          <select id={`${id}-kind`} className="csr-field" value={kind} onChange={(event) => setKind(event.target.value)}>
            {PACK_KINDS.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <dl className="type-caption text-ink-muted">
          {PACK_KINDS.map((name) => (
            <div key={name}><dt className="inline type-label">{name}: </dt><dd className="inline">{KINDS[name]}</dd></div>
          ))}
        </dl>
        {ai.generate && (
          <>
            <label className="csr-check">
              <input
                type="checkbox" checked={useAi}
                onChange={(event) => { setUseAi(event.target.checked); setPrepareConsent(false); }}
              />
              Use AI to write variations
            </label>
            {useAi && (
              <label className="csr-check">
                <input type="checkbox" checked={prepareConsent} onChange={(event) => setPrepareConsent(event.target.checked)} />
                Send this question’s text, restrictions{images.length ? ' and page image' : ''} to the external AI service,
                and run the programs it writes in the code sandbox. Usage may cost money.
              </label>
            )}
          </>
        )}
        {error && error.label !== 'publish' && <p role="alert" className="csr-notice">{error.message}</p>}
        <div>
          <button
            type="button" className={`csr-btn ${pack ? 'csr-btn-secondary' : 'csr-btn-primary'}`}
            disabled={Boolean(blocker)} aria-busy={pending === 'prepare'}
            aria-describedby={blocker ? `${id}-blocker` : undefined}
            onClick={() => act('prepare', () => onPrepare(item.id, {
              kind, useAi, consent: useAi && prepareConsent, language,
            }))}
          >
            Prepare four levels
          </button>
        </div>
        {blocker && <p id={`${id}-blocker`} className="type-caption text-ink-muted">{blocker}</p>}
        {pending === 'prepare' && <p role="status" className="type-caption">Preparing and checking four levels…</p>}
      </div>

      {pack && (
        <PackEditor
          key={pack.id} pack={pack} ai={ai} language={language} error={error?.label === 'publish' ? error : null}
          onPatchPack={onPatchPack} onRegenerate={onRegenerate} onPublish={onPublish}
        />
      )}
    </section>
  );
}

/** Extracted questions on the host's private side, one reviewed at a time. */
export default function MaterialReview({ state, busy = false, ...props }) {
  const [selectedId, setSelectedId] = useState(null);
  const entries = state.materials.flatMap((material) => material.items.map((item) => ({ item, material })));
  const selected = entries.find((entry) => entry.item.id === selectedId) ?? entries[0];

  if (!selected) {
    return (
      <p className="csr-section text-ink-muted">
        {state.materials.length === 0
          ? 'Add a file or paste text to see its questions here.'
          : 'No questions to review yet.'}
      </p>
    );
  }
  const pack = state.packs.filter((p) => p.itemId === selected.item.id).at(-1) ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="csr-section flex flex-col gap-2">
        <h3>Extracted questions</h3>
        <ul aria-label="Extracted questions" className="csr-scroll flex flex-col gap-2">
          {entries.map(({ item, material }) => {
            const answer = containsAnswer(item.working) || mentionsAnswer(item.reasons);
            return (
              <li key={item.id}>
                <button
                  type="button" className="csr-btn csr-btn-secondary csr-btn-row"
                  aria-pressed={item.id === selected.item.id} onClick={() => setSelectedId(item.id)}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="wrap-anywhere">
                      {STATUS[item.status]}{item.excluded ? ' · Excluded' : ''}
                      {answer ? ' · Possible answer key' : ''}
                    </span>
                    <span className="truncate type-body">{answer ? 'Text hidden in this list' : firstLine(item.working)}</span>
                    <span className="type-caption text-ink-muted wrap-anywhere">{material.name}, {pagesOf(item)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p role="status" aria-label="Save status" className="type-caption text-ink-muted">{busy ? 'Working…' : ''}</p>
      </div>
      <ItemReview key={selected.item.id} {...props} item={selected.item} material={selected.material} pack={pack} />
    </div>
  );
}
