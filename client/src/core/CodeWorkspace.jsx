import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGES, LIMITS, TRACE_LANGUAGE } from '@codestudy/shared';
import { createDraftArchive, DRAFT_UNREADABLE } from './draftArchive.js';
import { MONACO_LANGUAGE, useMonaco } from './monacoLoader.js';
import { applyMonacoTheme, baseEditorOptions } from './monacoTheme.js';
import QuestionPanel, { Block } from './QuestionPanel.jsx';

const LF = 1; // EndOfLinePreference.LF, so a stored draft never depends on the computer it was typed on
const TOO_LONG = `Your code is longer than ${LIMITS.sourceLength.toLocaleString('en-US')} characters. Shorten it to run or submit.`;
const EDITOR_HEIGHT = { height: 'calc(var(--s16) * 8)' };

function starterFor({ exercise, task }, language) {
  if (task.kind === 'trace') return '';
  if (task.kind === 'debug' && task.snippet?.language === language) return task.snippet.source;
  return exercise.starters[language] ?? '';
}

const submissionText = (submission, participantId) => {
  const mine = submission?.mine;
  if (mine) {
    if (mine.origin === 'collected') return `Submitted in ${mine.language} when the host collected the class.`;
    if (mine.origin === 'late') return `Submitted late in ${mine.language}.`;
    return `Submitted in ${mine.language}.`;
  }
  if (submission?.participants.find((p) => p.participantId === participantId)?.state === 'unavailable') {
    return 'Your work was not received in the class submission. You can still submit.';
  }
  if (submission?.collection?.status === 'collecting') return 'The host is collecting work. Your current code is being sent.';
  return 'Not submitted yet.';
};

function Output({ result }) {
  const { evidence } = result;
  const parts = [
    ['Program output', evidence.stdout], ['Compiler output', evidence.compilerOutput], ['Errors', evidence.stderr],
  ].filter(([, text]) => text);
  if (!parts.length) return result.status === 'completed' ? <p className="type-caption">Your program printed nothing.</p> : null;
  return parts.map(([label, text]) => (
    <div key={label} className="flex flex-col gap-1">
      <h3 className="type-label">{label}</h3>
      <Block label={label}>{text}</Block>
    </div>
  ));
}

export default function CodeWorkspace({
  roomId, participantId, session, language, onLanguageChange, connection, holdsEditor, onClaimEditor,
  run, submission, runnerConfigured, reviewRequested, onRequestReview, onRun, onEdit, onSubmit,
  registerBufferProvider, feedback,
}) {
  const { round } = session;
  const roundId = round.id;
  const trace = round.task.kind === 'trace';
  const editorLanguage = trace ? TRACE_LANGUAGE : language;
  const id = useId();
  const [archive] = useState(() => createDraftArchive());

  // Which draft is on screen.
  const target = useMemo(() => {
    const { exercise } = round;
    const draftId = { roomId, participantId, roundId: round.id, exerciseId: exercise.id, language: editorLanguage };
    return {
      id: draftId,
      key: JSON.stringify(Object.values(draftId)),
      meta: { starter: starterFor(round, editorLanguage), title: exercise.title, level: exercise.level, unitTitle: exercise.unitTitle },
    };
  }, [roomId, participantId, round, editorLanguage]);

  const [draft, setDraft] = useState({ key: null, source: '' });
  const [storageMessage, setStorageMessage] = useState(null);
  const [unreadableKey, setUnreadableKey] = useState(null);
  const [editorFailed, setEditorFailed] = useState(false);
  const [tabMoves, setTabMoves] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [stdin, setStdin] = useState('');
  const [chosenKey, setChosenKey] = useState('');
  const [replacing, setReplacing] = useState(null);
  const [panelRound, setPanelRound] = useState(roundId);
  if (panelRound !== roundId) {
    setPanelRound(roundId);
    setCustomOpen(false);
    setStdin('');
    setChosenKey('');
    setReplacing(null);
  }

  const { status: monacoStatus, kit } = useMonaco();
  const failed = monacoStatus === 'error' || editorFailed;
  const hostRef = useRef(null);
  const editorRef = useRef(null);
  const modelsRef = useRef(new Map());
  const targetRef = useRef(target);
  const onEditRef = useRef(onEdit);
  const syncingRef = useRef(false);
  const copyRef = useRef(null);
  const keepRef = useRef(null);
  const focusAfterRef = useRef(null);

  useLayoutEffect(() => {
    onEditRef.current = onEdit;
  }, [onEdit]);

  // Everything that asks "what is on screen" reads this ref, so it changes before anything else runs.
  useLayoutEffect(() => {
    targetRef.current = target;
  }, [target]);

  const currentSource = useCallback(() => {
    const { id: draftId, key, meta } = targetRef.current;
    const model = modelsRef.current.get(key)?.model;
    if (model) return model.getValue(LF);
    return archive.read(draftId)?.source ?? meta.starter;
  }, [archive]);

  useLayoutEffect(() => {
    // A tab without the editor only reads.
    const opened = archive.open(target.id, target.meta, { readOnly: !holdsEditor });
    setDraft({ key: target.key, source: opened.source });
    // A lost draft stays announced for as long as that question is on screen, even while typing.
    if (opened.message === DRAFT_UNREADABLE) setUnreadableKey(target.key);
    else setStorageMessage(opened.message);
  }, [archive, target, holdsEditor]);

  // A collection captures what is on screen now, or the saved draft of an earlier question.
  useLayoutEffect(() => registerBufferProvider((wanted) => {
    const { id: draftId } = targetRef.current;
    if (wanted === draftId.roundId) return { language: draftId.language, source: currentSource() };
    const saved = archive.latestForRound({ roomId, participantId, roundId: wanted });
    return saved ? { language: saved.language, source: saved.source } : null;
  }), [registerBufferProvider, archive, currentSource, roomId, participantId]);

  const save = useCallback((draftId, meta, source) => {
    const written = archive.save(draftId, { ...meta, source });
    setStorageMessage(written.message);
    onEditRef.current?.();
  }, [archive]);

  useEffect(() => {
    if (!kit || failed) return undefined;
    const models = modelsRef.current;
    let editor;
    try {
      const font = applyMonacoTheme(kit.monaco);
      editor = kit.monaco.editor.create(hostRef.current, {
        ...baseEditorOptions(), ...font, model: null, ariaLabel: 'Code', tabSize: 4, insertSpaces: true,
        // A real textarea in every browser, so "Code" is an ordinary text box to assistive technology and tests.
        editContext: false,
      });
    } catch {
      setEditorFailed(true);
      return undefined;
    }
    editorRef.current = editor;
    setTabMoves(kit.tabMovesFocus());
    const focusMode = kit.onTabMovesFocus(setTabMoves);
    return () => {
      focusMode.dispose();
      editorRef.current = null;
      editor.dispose();
      for (const entry of models.values()) {
        entry.subscription.dispose();
        entry.model.dispose();
      }
      models.clear();
    };
  }, [kit, failed]);

  // One model per draft, so each language keeps its own text and undo history.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const models = modelsRef.current;
    const { id: draftId, key, meta } = target;
    let entry = models.get(key);
    if (!entry) {
      const source = archive.read(draftId)?.source ?? meta.starter;
      const model = kit.monaco.editor.createModel(source, MONACO_LANGUAGE[draftId.language]);
      model.setEOL(kit.monaco.editor.EndOfLineSequence.LF);
      const subscription = model.onDidChangeContent(() => {
        const text = model.getValue(LF);
        if (!syncingRef.current) save(draftId, meta, text);
        if (targetRef.current.key === key) setDraft({ key, source: text });
      });
      entry = { model, subscription, roundId: draftId.roundId };
      models.set(key, entry);
    }
    if (editor.getModel() !== entry.model) {
      const hadFocus = editor.hasTextFocus();
      editor.setModel(entry.model);
      if (hadFocus) editor.focus();
    }
    // Earlier questions are finished with here: their drafts are stored.
    for (const [other, old] of models) {
      if (old.roundId === draftId.roundId) continue;
      old.subscription.dispose();
      old.model.dispose();
      models.delete(other);
    }
  }, [kit, failed, target, archive, save]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: !holdsEditor });
  }, [kit, failed, holdsEditor]);

  // Another tab of this browser may own the editor. Show what it saves.
  const showStored = useCallback(() => {
    const { id: draftId, key, meta } = targetRef.current;
    const saved = archive.read(draftId)?.source ?? meta.starter;
    const model = modelsRef.current.get(key)?.model;
    if (model && model.getValue(LF) !== saved) {
      syncingRef.current = true;
      model.setValue(saved);
      syncingRef.current = false;
    }
    setDraft({ key, source: saved });
  }, [archive]);

  useEffect(() => {
    showStored();
    if (holdsEditor) return undefined;
    window.addEventListener('storage', showStored);
    return () => window.removeEventListener('storage', showStored);
  }, [holdsEditor, showStored]);

  useEffect(() => {
    const wanted = focusAfterRef.current;
    focusAfterRef.current = null;
    if (wanted === 'keep') keepRef.current?.focus();
    if (wanted === 'copy') copyRef.current?.focus();
  }, [replacing]);

  const source = draft.key === target.key ? draft.source : target.meta.starter;
  const earlier = useMemo(() => archive.list({ roomId, participantId }).filter((d) => !(
    d.roundId === target.id.roundId && d.exerciseId === target.id.exerciseId && d.language === target.id.language
  )), [archive, roomId, participantId, target]);
  const chosen = earlier.find((d) => d.key === chosenKey) ?? earlier[0];

  const applyCopy = (text) => {
    const model = modelsRef.current.get(target.key)?.model;
    if (model) {
      // An edit operation keeps the previous text one undo away.
      model.pushStackElement();
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null);
      model.pushStackElement();
    } else {
      save(target.id, target.meta, text);
      setDraft({ key: target.key, source: text });
    }
  };

  const copyEarlier = () => {
    const text = currentSource();
    if (text !== target.meta.starter && text.trim() !== '' && text !== chosen.source) {
      focusAfterRef.current = 'keep';
      setReplacing(chosen);
      return;
    }
    applyCopy(chosen.source);
  };

  const finishReplace = (replace) => {
    if (replace) applyCopy(replacing.source);
    focusAfterRef.current = 'copy';
    setReplacing(null);
  };

  const live = connection.status === 'live';
  const support = round.exercise.languages[editorLanguage];
  const running = run.status === 'running';
  const long = source.length > LIMITS.sourceLength;
  let shared = null;
  if (!holdsEditor) shared = 'Select “Edit in this tab” to run or submit.';
  else if (!live) shared = 'Waiting for the connection. Your code is saved in this browser.';
  else if (long) shared = TOO_LONG;
  let runBlock = shared;
  if (!runBlock && !trace && !runnerConfigured) runBlock = 'Running code is not set up on this server. You can still write and submit your code.';
  if (!runBlock && !trace && support?.status === 'unavailable') runBlock = support.note ?? 'This language cannot run on this server.';
  const mine = submission?.roundId === roundId ? submission : null;
  const submitted = Boolean(mine?.mine);

  const send = (withInput) => onRun({
    language: editorLanguage, source: currentSource(), ...(withInput ? { stdin } : {}),
  });

  const changeLanguage = (next) => {
    onLanguageChange(next);
    onEdit?.(); // an earlier result belongs to the other language
  };

  let runStatus = 'Not run yet.';
  if (running) runStatus = trace ? 'Checking your answer…' : 'Running your code…';
  else if (run.result) runStatus = `${run.result.message}${run.stale ? ' Your code has changed since this run.' : ''}`;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <QuestionPanel
          round={round} language={editorLanguage} reviewRequested={reviewRequested}
          reviewDisabled={!live} onRequestReview={onRequestReview}
        />

        <section aria-label="Code editor" className="flex min-w-0 flex-col gap-3 lg:col-span-2">
          <h2 className="sr-only">Your code</h2>
          <div className="flex flex-wrap items-end gap-3">
            {trace ? (
              <p className="type-caption text-ink-muted">Plain text. Write what the program prints.</p>
            ) : (
              <div className="flex flex-col gap-1">
                <label className="csr-label" htmlFor={`${id}-language`}>Language</label>
                <select id={`${id}-language`} className="csr-field" value={language} onChange={(e) => changeLanguage(e.target.value)}>
                  {LANGUAGES.map((name) => (
                    <option key={name} value={name}>
                      {round.exercise.languages[name]?.status === 'unavailable' ? `${name} (cannot run here)` : name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {earlier.length > 0 && (
              <div className="flex min-w-0 flex-wrap items-end gap-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <label className="csr-label" htmlFor={`${id}-earlier`}>Earlier drafts</label>
                  <select
                    id={`${id}-earlier`} className="csr-field w-full" value={chosen.key}
                    onChange={(e) => { setChosenKey(e.target.value); setReplacing(null); }}
                  >
                    {earlier.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                  </select>
                </div>
                <button ref={copyRef} type="button" className="csr-btn csr-btn-secondary" disabled={!holdsEditor} onClick={copyEarlier}>
                  Copy into editor
                </button>
              </div>
            )}
          </div>

          {replacing && (
            <div role="group" aria-label="Replace your code" className="csr-notice flex flex-col gap-2">
              <p>
                {`Replace your current code with the draft “${replacing.label}”?`}
                {replacing.language !== editorLanguage ? ` It was written in ${replacing.language}.` : ''}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="csr-btn csr-btn-secondary" onClick={() => finishReplace(true)}>Replace code</button>
                <button ref={keepRef} type="button" className="csr-btn csr-btn-quiet" onClick={() => finishReplace(false)}>Keep my code</button>
              </div>
            </div>
          )}

          {!holdsEditor && (
            <div className="csr-notice flex flex-wrap items-center gap-3">
              <p>You are editing in another tab. This copy is read-only.</p>
              <button type="button" className="csr-btn csr-btn-primary" disabled={!live} onClick={onClaimEditor}>
                Edit in this tab
              </button>
            </div>
          )}

          {unreadableKey === target.key && <p role="alert" className="csr-notice">{DRAFT_UNREADABLE}</p>}
          {storageMessage && <p role="alert" className="csr-notice">{storageMessage}</p>}

          {failed ? (
            <>
              <p role="alert" className="csr-notice">
                The code editor did not load, so here is a plain text box instead. Reload the page to try again.
              </p>
              <textarea
                aria-label="Code" className="csr-field type-code w-full" style={EDITOR_HEIGHT} spellCheck="false"
                autoCapitalize="off" autoComplete="off" readOnly={!holdsEditor} value={source}
                onChange={(e) => { save(target.id, target.meta, e.target.value); setDraft({ key: target.key, source: e.target.value }); }}
              />
            </>
          ) : (
            <>
              {monacoStatus === 'loading' && <p role="status">Loading the code editor…</p>}
              <div className="w-full min-w-0 resize-y overflow-hidden rounded-field border border-control-line" style={EDITOR_HEIGHT}>
                <div ref={hostRef} className="h-full w-full" data-testid="editor-host" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="type-caption text-ink-muted">
                  {tabMoves ? 'Tab now moves to the next control.' : 'Tab indents your code.'}
                  {' Press Control+M (Control+Shift+M on a Mac) to switch.'}
                </p>
                <button
                  type="button" className="csr-btn csr-btn-quiet" aria-pressed={tabMoves} disabled={!kit}
                  onClick={() => kit.setTabMovesFocus(!tabMoves)}
                >
                  Tab key moves focus
                </button>
              </div>
            </>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button" className="csr-btn csr-btn-secondary" aria-busy={running}
              aria-describedby={runBlock ? `${id}-blocked` : undefined}
              disabled={Boolean(runBlock) || running} onClick={() => send(false)}
            >
              Run
            </button>
            <button
              type="button" className="csr-btn csr-btn-primary" disabled={Boolean(shared) || submitted}
              aria-describedby={shared ? `${id}-blocked` : undefined}
              onClick={() => onSubmit({ language: editorLanguage, source: currentSource() })}
            >
              Submit
            </button>
            {!trace && (
              <button
                type="button" className="csr-btn csr-btn-quiet" aria-expanded={customOpen} aria-controls={`${id}-custom`}
                onClick={() => setCustomOpen((open) => !open)}
              >
                Custom input
              </button>
            )}
          </div>
          {runBlock && <p id={`${id}-blocked`} className="type-caption text-ink-muted">{runBlock}</p>}
          <p role="status" aria-label="Submission status" className="type-label">
            {submissionText(mine, participantId)}
          </p>

          {!trace && (
            <div id={`${id}-custom`} hidden={!customOpen} className="flex flex-col gap-2">
              <label className="csr-label" htmlFor={`${id}-stdin`}>Input for your program</label>
              <textarea
                id={`${id}-stdin`} className="csr-field type-code w-full" rows={4} spellCheck="false"
                maxLength={LIMITS.stdinLength} value={stdin} onChange={(e) => setStdin(e.target.value)}
              />
              <div>
                <button
                  type="button" className="csr-btn csr-btn-secondary" disabled={Boolean(runBlock) || running}
                  onClick={() => send(true)}
                >
                  Run with this input
                </button>
              </div>
            </div>
          )}

          <p role="status" aria-label="Run status" className="type-body">{runStatus}</p>
          {!running && run.result && (run.result.kind === 'custom' || run.result.kind === 'unchecked') && (
            <Output result={run.result} />
          )}
        </section>
      </div>

      {feedback}
    </div>
  );
}
