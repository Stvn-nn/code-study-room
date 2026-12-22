import { useEffect, useId, useRef, useState } from 'react';
import { MONACO_LANGUAGE, useMonaco } from './monacoLoader.js';
import { applyMonacoTheme, baseEditorOptions } from './monacoTheme.js';
import { Block } from './QuestionPanel.jsx';

// Below this width the two versions are shown inline, one above the other.
const WIDE = '(min-width: 48rem)';
const DIFF_HEIGHT = { height: 'calc(var(--s16) * 7)' };
// Monaco drops these labels on any options pass that does not carry them, so every update sends them.
const PANE_LABELS = { originalAriaLabel: 'Your submitted code', modifiedAriaLabel: 'Classmate’s submitted code' };
const ORIGIN = { individual: '', collected: ' · collected by the host', late: ' · submitted late' };

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

/** Read-only comparison. The learner's own code is on the left, the classmate's on the right. */
function Comparison({ mine, theirs }) {
  const wide = useWide();
  const { status, kit } = useMonaco();
  const [editorFailed, setEditorFailed] = useState(false);
  const hostRef = useRef(null);
  const editorRef = useRef(null);
  const failed = status === 'error' || editorFailed;

  useEffect(() => {
    if (!kit || failed) return undefined;
    let editor;
    try {
      const font = applyMonacoTheme(kit.monaco);
      editor = kit.monaco.editor.createDiffEditor(hostRef.current, {
        ...baseEditorOptions(), ...font, ...PANE_LABELS, readOnly: true, originalEditable: false, domReadOnly: true,
        useInlineViewWhenSpaceIsLimited: false, renderOverviewRuler: false, editContext: false,
      });
    } catch {
      setEditorFailed(true);
      return undefined;
    }
    editorRef.current = editor;
    return () => {
      editorRef.current = null;
      editor.setModel(null);
      editor.dispose();
    };
  }, [kit, failed]);

  useEffect(() => {
    editorRef.current?.updateOptions({ ...PANE_LABELS, renderSideBySide: wide });
  }, [kit, failed, wide]);

  useEffect(() => {
    if (!editorRef.current) return undefined;
    const original = kit.monaco.editor.createModel(mine.source, MONACO_LANGUAGE[mine.language]);
    const modified = kit.monaco.editor.createModel(theirs.source, MONACO_LANGUAGE[theirs.language]);
    editorRef.current.setModel({ original, modified });
    return () => {
      // The editor lets go of the models before they are disposed.
      editorRef.current?.setModel(null);
      original.dispose();
      modified.dispose();
    };
  }, [kit, failed, mine, theirs]);

  const yourLabel = `Yours · ${mine.language}`;
  const theirLabel = `${theirs.authorName} · ${theirs.language}`;

  if (failed) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <p role="alert" className="csr-notice">The comparison view did not load, so both versions are shown as plain text.</p>
        {[[yourLabel, mine], [theirLabel, theirs]].map(([label, submission]) => (
          <div key={submission.id} className="flex min-w-0 flex-col gap-1">
            <h3 className="type-label">{label}</h3>
            <Block label={label}>{submission.source}</Block>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {wide ? (
        <div className="grid grid-cols-2 gap-3">
          <p className="type-label break-words">{yourLabel}</p>
          <p className="type-label break-words">{theirLabel}</p>
        </div>
      ) : (
        <p className="type-label break-words">{`${yourLabel} (lines marked −) and ${theirLabel} (lines marked +)`}</p>
      )}
      {status === 'loading' && <p role="status">Loading the comparison…</p>}
      <div className="w-full min-w-0 overflow-hidden rounded-field border border-control-line" style={DIFF_HEIGHT}>
        <div ref={hostRef} className="h-full w-full" data-testid="diff-host" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="csr-btn csr-btn-secondary" disabled={!kit} onClick={() => editorRef.current?.goToDiff('previous')}>
          Previous difference
        </button>
        <button type="button" className="csr-btn csr-btn-secondary" disabled={!kit} onClick={() => editorRef.current?.goToDiff('next')}>
          Next difference
        </button>
        <p className="type-caption text-ink-muted">Read-only. Press F7 in the code to step through differences.</p>
      </div>
    </div>
  );
}

const roundLabels = (rounds) => {
  const seen = new Map();
  return rounds.map((r) => {
    const base = `${r.title} · ${r.level}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { roundId: r.roundId, label: count > 1 ? `${base} (${count})` : base };
  });
};

export default function PeerDiffViewer({ currentRoundId, rounds, peers, selfId, connection, onList, onOpen }) {
  const id = useId();
  const [pickedRound, setPickedRound] = useState(null);
  const [pickedPeer, setPickedPeer] = useState(null);
  const [error, setError] = useState(null);
  const [seenRound, setSeenRound] = useState(currentRoundId);
  if (seenRound !== currentRoundId) {
    setSeenRound(currentRoundId);
    setPickedRound(null);
    setPickedPeer(null);
    setError(null);
  }

  // Only rounds this learner submitted to can be compared.
  const shown = rounds.find((r) => r.roundId === pickedRound)
    ?? rounds.find((r) => r.roundId === currentRoundId) ?? rounds[0] ?? null;
  const roundId = shown?.roundId ?? null;
  const submittedCurrent = rounds.some((r) => r.roundId === currentRoundId);
  const live = connection.status === 'live';

  useEffect(() => {
    if (!roundId || !live) return undefined;
    let current = true;
    Promise.resolve(onList(roundId)).then(
      () => { if (current) setError(null); },
      (failure) => { if (current) setError(failure.message); },
    );
    return () => { current = false; };
  }, [roundId, live, onList]);

  const items = peers[roundId]?.items ?? [];
  const opened = peers[roundId]?.opened ?? {};
  const own = items.find((item) => item.participantId === selfId);
  const others = items.filter((item) => item.participantId !== selfId);
  const picked = others.find((item) => item.id === pickedPeer) ?? null;
  const mine = own ? opened[own.id] : null;
  const theirs = picked ? opened[picked.id] : null;

  const compare = (submissionId) => {
    setPickedPeer(submissionId);
    setError(null);
    for (const wanted of [own?.id, submissionId]) {
      if (!wanted || opened[wanted]) continue;
      Promise.resolve(onOpen(roundId, wanted)).catch((failure) => setError(failure.message));
    }
  };

  return (
    <section aria-label="Compare approaches" className="csr-section flex min-w-0 flex-col gap-3">
      <h2>Compare approaches</h2>

      {!submittedCurrent && (
        <p className="text-ink-muted">
          {rounds.length
            ? 'Submit your own code for this question to compare approaches on it. Earlier questions are still here.'
            : 'Submit your own code to compare approaches. Classmates’ code stays hidden until then.'}
        </p>
      )}

      {rounds.length > 1 && (
        <div className="flex flex-col gap-1">
          <label className="csr-label" htmlFor={`${id}-round`}>Question</label>
          <select
            id={`${id}-round`} className="csr-field w-full" value={roundId}
            onChange={(e) => { setPickedRound(e.target.value); setPickedPeer(null); setError(null); }}
          >
            {roundLabels(rounds).map((r) => <option key={r.roundId} value={r.roundId}>{r.label}</option>)}
          </select>
        </div>
      )}
      {shown && rounds.length === 1 && <p className="type-caption text-ink-muted">{`${shown.title} · ${shown.level}`}</p>}

      {shown && (
        <>
          {!live && <p className="type-caption text-ink-muted">Reconnecting. The list updates when you are back.</p>}
          {others.length === 0 ? (
            <p>No classmates have submitted yet. New submissions appear here as they arrive.</p>
          ) : (
            <ul aria-label="Submitted classmates" className="flex flex-col gap-2">
              {others.map((item) => (
                <li key={item.id} className="flex min-w-0 flex-wrap items-center gap-3">
                  <button
                    type="button" className="csr-btn csr-btn-secondary break-words" aria-pressed={item.id === pickedPeer}
                    disabled={!live && !opened[item.id]} onClick={() => compare(item.id)}
                  >
                    {`Compare with ${item.authorName}`}
                  </button>
                  <span className="type-caption text-ink-muted">{`${item.language}${ORIGIN[item.origin]}`}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {error && <p role="alert" className="csr-notice">{error}</p>}
      {picked && !error && !(mine && theirs) && <p role="status">Opening the comparison…</p>}
      {picked && mine && theirs && <Comparison mine={mine} theirs={theirs} />}
    </section>
  );
}
