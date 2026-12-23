import { useId, useState } from 'react';
import { LIMITS } from '@codestudy/shared';
import Icon from '../Icon.jsx';
import { useModal } from './useModal.js';

const ACCEPT = '.pdf,.docx,.pptx,.jpg,.jpeg,.png,.webp,.txt,.md,.py,.java,.cpp,.cc,.cs,.c,.h,.js,.ts,.json,.csv';
const MEGABYTES = LIMITS.materialBytes / (1024 * 1024);
const SENDING = { waiting: 'Waiting to send', sending: 'Sending…', failed: 'Not sent' };
const messageOf = (error) => (typeof error === 'string' ? error : error?.message);

function counts(materials) {
  const items = materials.flatMap((material) => material.items);
  const included = items.filter((item) => !item.excluded);
  const of = (status) => included.filter((item) => item.status === status).length;
  return {
    total: items.length, ready: of('ready'), review: of('needs-review'), unavailable: of('unavailable'),
    excluded: items.length - included.length,
  };
}

function Source({ name, state, error, warnings = [], onRetry, onDelete }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line py-3">
      <div className="min-w-0 wrap-anywhere">
        <p className="type-label">{name}</p>
        <p className="type-caption text-ink-muted">{state}</p>
        {error && <p className="type-caption text-issue">{error}</p>}
        {warnings.map((warning) => <p key={warning} className="type-caption text-issue">{warning}</p>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {onRetry && (
          <button type="button" className="csr-btn csr-btn-secondary" aria-label={`Retry ${name}`} onClick={onRetry}>
            Retry
          </button>
        )}
        {onDelete && (
          <button type="button" className="csr-btn csr-btn-quiet" aria-label={`Delete ${name}`} onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

function readingState(material) {
  if (material.status === 'queued') return 'Waiting to be read';
  if (material.status === 'reading') return 'Reading…';
  if (material.status === 'failed') return 'Could not be read';
  const found = material.items.length;
  return found === 0 ? 'No questions found' : `${found} ${found === 1 ? 'question' : 'questions'} found`;
}

function Library({ uploads, state, onAddFiles, onPaste, onRetry, onDelete, onClear, onClose, children, titleId }) {
  const id = useId();
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState(null);
  const { materials } = state;
  const sources = state.uploads.length + materials.length;
  const total = counts(materials);

  const attempt = async (action) => {
    setProblem(null);
    try {
      await action();
      return true;
    } catch (error) {
      setProblem(messageOf(error) ?? 'That did not work. Try again.');
      return false;
    }
  };

  const addFiles = (list) => {
    const files = Array.from(list ?? []);
    if (!files.length || !uploads.enabled) return;
    if (files.length > LIMITS.materialsPerBatch) {
      setProblem(`Choose up to ${LIMITS.materialsPerBatch} files at a time. Nothing was added.`);
      return;
    }
    const large = files.filter((file) => file.size > LIMITS.materialBytes);
    const rest = files.filter((file) => !large.includes(file));
    const skipped = large.map((file) => `${file.name} is over ${MEGABYTES} MB and was not added.`).join(' ');
    (rest.length ? attempt(() => onAddFiles(rest)) : Promise.resolve(true))
      .then((ok) => { if (ok && skipped) setProblem(skipped); });
  };

  const addText = async (event) => {
    event.preventDefault();
    if (!text.trim()) {
      setProblem('Type or paste something first.');
      return;
    }
    const sent = text;
    // Keep the text if sending failed.
    if (await attempt(() => onPaste(sent))) setText((now) => (now === sent ? '' : now));
  };

  return (
    <>
      <div className="csr-dialog-head">
        <Icon name="upload" />
        <h2 id={titleId}>Custom study</h2>
        <button type="button" className="csr-btn csr-btn-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="csr-dialog-body">
        <div className="flex min-w-0 flex-col gap-4">
          <p className="max-w-measure text-ink-muted">
            Only you see your sources. Classmates see only the questions you review and share.
            Remove names, answers and other private details before sharing.
          </p>

          {!uploads.enabled ? (
            <p className="csr-notice">Uploads are turned off on this server.</p>
          ) : (
            <>
              {!uploads.ocr && (
                <p className="type-caption text-ink-muted">
                  This server cannot read text in photos or scanned pages. Paste that text instead.
                </p>
              )}
              <div
                className="csr-drop flex flex-col gap-2" data-over={over} data-testid="drop-target"
                onDragOver={(event) => { event.preventDefault(); setOver(true); }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false); }}
                onDrop={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setOver(false);
                  addFiles(event.dataTransfer?.files);
                }}
              >
                <label className="csr-label" htmlFor={`${id}-files`}>Add files</label>
                <input
                  id={`${id}-files`} className="csr-file" type="file" multiple accept={ACCEPT}
                  aria-describedby={`${id}-help`}
                  onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }}
                />
                <p id={`${id}-help`} className="type-caption text-ink-muted">
                  Choose files or drop them here: PDF, image, Word, PowerPoint, text or code.
                  Up to {LIMITS.materialsPerBatch} at a time, {MEGABYTES} MB each.
                </p>
              </div>
              <form onSubmit={addText} className="flex flex-col items-start gap-2">
                <label className="csr-label w-full" htmlFor={`${id}-paste`}>Paste text or code</label>
                <textarea
                  id={`${id}-paste`} className="csr-field csr-field-code" rows={4} spellCheck={false} value={text}
                  onChange={(event) => setText(event.target.value)}
                />
                <button type="submit" className="csr-btn csr-btn-secondary">Add text</button>
              </form>
            </>
          )}

          {problem && <p role="alert" className="csr-notice">{problem}</p>}
          {state.error && <p role="alert" className="csr-notice">{messageOf(state.error)}</p>}
          {state.status === 'loading' && <p role="status">Loading your sources…</p>}

          {(uploads.enabled || sources > 0) && (
            <div className="csr-section flex flex-col gap-2">
              <h3 id={`${id}-sources`}>Sources</h3>
              {sources === 0 && <p className="text-ink-muted">Nothing added yet.</p>}
              <ul aria-label="Sources" className="flex flex-col">
                {state.uploads.map((upload) => (
                  <Source
                    key={upload.id} name={upload.name} state={SENDING[upload.status]} error={messageOf(upload.error)}
                    onRetry={upload.status === 'failed' ? () => attempt(() => onRetry(upload.id)) : null}
                    onDelete={upload.status === 'failed' ? () => attempt(() => onDelete(upload.id)) : null}
                  />
                ))}
                {materials.map((material) => (
                  <Source
                    key={material.id} name={material.name} state={readingState(material)} error={material.error}
                    warnings={material.pages.filter((page) => page.warning).map((page) => `Page ${page.number}: ${page.warning}`)}
                    onRetry={material.status === 'failed' ? () => attempt(() => onRetry(material.id)) : null}
                    onDelete={() => attempt(() => onDelete(material.id))}
                  />
                ))}
              </ul>
              {total.total > 0 && (
                <p role="status" aria-label="Question counts" className="type-label">
                  Ready: {total.ready} · Needs review: {total.review} · Unavailable: {total.unavailable}
                  {total.excluded > 0 && ` · Excluded: ${total.excluded}`}
                </p>
              )}
            </div>
          )}

          {(uploads.enabled || materials.length > 0) && children}
        </div>
      </div>
      {sources > 0 && (
        <div className="csr-dialog-foot">
          <button type="button" className="csr-btn csr-btn-quiet" onClick={() => attempt(onClear)}>
            Clear private sources
          </button>
          <p className="min-w-0 type-caption text-ink-muted">Removes every source and draft set you have not shared.</p>
        </div>
      )}
    </>
  );
}

// A file dropped beside the target must not replace the app with the file. Dragged text still works.
function keepFileInPage(event) {
  if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) event.preventDefault();
}

export default function StudyUpload({ open, onClose, fallbackRef, ...library }) {
  const titleId = useId();
  const dialog = useModal(open, onClose, fallbackRef);
  return (
    <dialog
      {...dialog} className="csr-dialog csr-dialog-wide" aria-labelledby={titleId}
      onDragOver={keepFileInPage} onDrop={keepFileInPage}
    >
      {open && <Library {...library} onClose={onClose} titleId={titleId} />}
    </dialog>
  );
}
