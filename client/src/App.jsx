import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LANGUAGES } from '@codestudy/shared';
import { createRoomClient } from './core/wsClient.js';
import { createMaterialsClient } from './core/materialsClient.js';
import RoomLobby from './core/RoomLobby.jsx';
import CodeWorkspace from './core/CodeWorkspace.jsx';
import QuestionPanel from './core/QuestionPanel.jsx';
import OwnerControls from './core/OwnerControls.jsx';
import PeerDiffViewer from './core/PeerDiffViewer.jsx';
import UnitPicker from './features/UnitPicker.jsx';
import FeedbackPanel from './features/FeedbackPanel.jsx';
import ParticipantRoster from './features/ParticipantRoster.jsx';
import QrJoinModal from './features/QrJoinModal.jsx';
import RemoveParticipants from './features/RemoveParticipants.jsx';
import RoomSettings from './features/RoomSettings.jsx';
import SessionBuilder from './features/SessionBuilder.jsx';
import StudyUpload from './features/StudyUpload.jsx';
import MaterialReview from './features/MaterialReview.jsx';
import Icon from './Icon.jsx';
import { useServerInfo } from './api.js';

const CONNECTION_LABELS = {
  idle: 'Not connected', connecting: 'Connecting…', live: 'Live', reconnecting: 'Reconnecting…', offline: 'Offline',
};

function useStore(store) {
  return useSyncExternalStore(store.subscribe, store.getState);
}

function Timer({ endsAt, offset }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  if (!endsAt) return null;
  const left = Math.max(0, Math.ceil((endsAt - (now + offset)) / 1000));
  const text = left === 0 ? 'Time is up' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
  return <span className="type-label" role="timer" aria-label="Session time">{text}</span>;
}

function RoomCode({ code, onBlocked }) {
  const [copied, setCopied] = useState(null);
  const copy = async () => {
    try {
      // Absent on plain-HTTP addresses other than this computer. The invite dialog has a manual way.
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch { onBlocked(); }
  };
  return (
    <span className="flex items-center gap-1">
      <span className="text-ink-muted"><span className="hidden md:inline">Room code</span><span className="md:hidden">Code</span> <strong className="type-label text-ink" data-testid="room-code">{code}</strong></span>
      <button type="button" className="csr-btn csr-btn-icon" aria-label="Copy room code" onClick={copy}>
        <Icon name={copied === code ? 'check' : 'copy'} />
      </button>
      <span role="status" className="sr-only">{copied === code ? 'Room code copied.' : ''}</span>
    </span>
  );
}

function initialJoinCode() {
  return (new URLSearchParams(window.location.search).get('join') ?? '').trim().toUpperCase();
}

// Each learner's language is theirs alone, so it is remembered in this browser and never sent as a setting.
const LANGUAGE_KEY = 'csr:language';
function savedLanguage() {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.includes(saved) ? saved : 'Python';
  } catch { return 'Python'; }
}

// Dialogs and messages belong to one room and one role. When either changes they are gone, without any cleanup.
const scopeOf = ({ room, self }) => `${room?.id ?? 'lobby'}:${self?.isOwner ?? false}`;

export default function App({ createClient = createRoomClient, createMaterials = createMaterialsClient }) {
  const [client] = useState(() => createClient());
  const [materials] = useState(() => createMaterials());
  const state = useStore(client);
  const study = useStore(materials);
  const server = useServerInfo();
  const [choice, setChoice] = useState(() => ({ unitId: null, level: 'Foundation', language: savedLanguage() }));
  // The code from a join link, until it is used or turned down.
  const [invite, setInvite] = useState(initialJoinCode);
  const [joining, setJoining] = useState(Boolean(invite));
  const [opened, setOpened] = useState(null); // { name, scope } of the open dialog
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false); // small screens only
  const mainRef = useRef(null);
  const peopleRef = useRef(null); // the Participants heading
  const settingsRef = useRef(null);
  const focusPeople = useRef(false);

  const { room, self, session, roster, submission, connection } = state;
  const roomId = room?.id ?? null;
  const isOwner = self?.isOwner ?? false;
  const live = connection.status === 'live';
  const scope = scopeOf(state);
  const dialog = opened?.scope === scope ? opened.name : null;
  const openDialog = useCallback((name) => setOpened({ name, scope: scopeOf(client.getState()) }), [client]);
  if (invite && room?.code === invite) setInvite('');
  const roundId = session?.round.id ?? null;
  const catalog = server.catalog;
  // A question from the host's own files can allow fewer languages. The learner's own choice waits for the next one.
  const allowed = session ? LANGUAGES.filter((name) => session.round.exercise.languages[name]) : LANGUAGES;
  const language = allowed.includes(choice.language) ? choice.language : allowed[0];

  useEffect(() => {
    try { window.localStorage.setItem(LANGUAGE_KEY, choice.language); } catch { /* Storage is blocked: it lasts until a reload. */ }
  }, [choice.language]);
  useEffect(() => { client.connect(); return () => client.close(); }, [client]);
  useEffect(() => { materials.setRoom(isOwner ? roomId : null); }, [materials, isOwner, roomId]);

  // Languages that run in this browser are fetched as soon as they are needed, so the first run is quick.
  const browserLanguages = server.config?.runner.browser;
  useEffect(() => { if (browserLanguages) client.setBrowserLanguages(browserLanguages); }, [client, browserLanguages]);
  useEffect(() => {
    if (roomId && browserLanguages?.includes(language)) client.prepareLanguage(language);
  }, [client, roomId, browserLanguages, language]);

  // The join code is consumed once, so it does not linger in history or a later reload.
  useEffect(() => {
    if (roomId && window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, [roomId]);

  // The room can disappear under the focus, for example when the host removes someone.
  const wasInRoom = useRef(false);
  useEffect(() => {
    if (wasInRoom.current && !roomId && document.activeElement === document.body) mainRef.current?.focus();
    wasInRoom.current = Boolean(roomId);
  }, [roomId]);

  const togglePeople = () => {
    const opening = expanded || !peopleOpen;
    focusPeople.current = opening;
    setExpanded(false);
    setPeopleOpen(opening);
  };
  useEffect(() => {
    if (!focusPeople.current) return;
    focusPeople.current = false;
    peopleRef.current?.focus();
  }, [peopleOpen, expanded]);

  const perform = useCallback(async (label, action) => {
    const at = scopeOf(client.getState());
    setBusy(label);
    setFailure(null);
    try {
      return await action();
    } catch (error) {
      setFailure({ label, scope: at, code: error.code ?? 'INTERNAL', message: error.message });
      return null;
    } finally {
      setBusy(null);
    }
  }, [client]);

  const picked = useMemo(() => ({
    ...choice, unitId: choice.unitId ?? catalog?.units[0]?.id ?? null,
  }), [choice, catalog]);

  const start = (solo) => ({ name }) => perform(solo ? 'solo' : 'create', () => client.create({
    name, solo, unitId: picked.unitId, level: picked.level,
  }));

  const run = state.runs[roundId] ?? { status: 'idle', result: null, stale: false };
  const attemptId = run.result?.attemptId ?? null;
  const revealed = (attemptId && state.feedback[attemptId]) || [];
  const errorFor = (...labels) => (failure?.scope === scope && labels.includes(failure.label) ? failure : null);
  const close = () => { setOpened(null); setFailure(null); };
  const compareCount = (state.peers[roundId]?.items ?? []).filter((item) => item.participantId !== self?.participantId).length;
  // Uploads need a room to belong to, so this starts one first.
  const startWithMaterial = async ({ name, solo }) => { if (await start(solo)({ name })) openDialog('upload'); };

  return (
    <div className="csr-page" data-view={room ? 'room' : 'lobby'}>
      <a className="csr-skip" href="#main">Skip to content</a>
      <header className="csr-header">
        <span className="csr-header-group">
          <span className="csr-mark"><Icon name="code" /></span>
          {room && <strong className="type-section">CodeStudy Room</strong>}
        </span>
        <span className={`csr-header-group ${room ? 'csr-divided' : ''}`}>
          <span className="flex items-center gap-2">
            {room && <span className={`csr-dot ${live ? 'csr-dot-active' : 'csr-dot-stale'}`} aria-hidden="true" />}
            <span role="status" aria-label="Connection" className={room || !live ? 'type-body' : 'sr-only'}>
              {CONNECTION_LABELS[connection.status]}
            </span>
          </span>
          {room && !room.solo && roster && (
            // Shown while the sidebar is out of sight: on small screens and with the wide editor.
            <button
              type="button" className="csr-btn csr-btn-quiet" data-people-toggle data-always={expanded}
              aria-expanded={peopleOpen && !expanded} aria-controls="participants"
              aria-label={`${roster.activeCount} active, show participants`} onClick={togglePeople}
            >
              <span className={`csr-dot ${live ? 'csr-dot-active' : 'csr-dot-stale'}`} aria-hidden="true" />
              {roster.activeCount} active
            </button>
          )}
          {session && <Timer endsAt={session.timerEndsAt} offset={state.clockOffset} />}
        </span>
        <div className="csr-header-group ml-auto">
          {!room && (
            <button
              type="button" className="csr-btn csr-btn-plain" aria-pressed={joining}
              onClick={() => setJoining((now) => !now)}
            >
              <Icon name="users" /> Join with code
            </button>
          )}
          {room && !room.solo && (
            <>
              <RoomCode code={room.code} onBlocked={() => openDialog('qr')} />
              <button type="button" className="csr-btn csr-btn-plain" onClick={() => openDialog('qr')}><Icon name="user-plus" /> Invite</button>
            </>
          )}
          {room && (
            <button type="button" className="csr-btn csr-btn-plain" onClick={() => perform('leave', () => client.leave())}><Icon name="leave" /> Leave</button>
          )}
        </div>
      </header>

      <main id="main" ref={mainRef} className="csr-main" tabIndex={-1}>
        <p className="sr-only" role="status" aria-label="Session updates">{state.announcement}</p>
        <div className="csr-news">
          {state.notice && <p role="alert" className="csr-notice">{state.notice.message}</p>}
          {/* The settings dialog covers this place, so it shows its own messages. */}
          {dialog !== 'settings' && errorFor('session', 'submit', 'collect', 'run', 'editor', 'leave', 'code') && (
            <p role="alert" className="csr-notice">{failure.message}</p>
          )}
          {room && invite && (
            <div role="group" aria-label="Another room" className="csr-notice flex flex-wrap items-center gap-3">
              <p>You opened a link to room {invite}, but you are still in this one.</p>
              <button type="button" className="csr-btn csr-btn-secondary" onClick={() => perform('leave', () => client.leave())}>
                Leave and join {invite}
              </button>
              <button type="button" className="csr-btn csr-btn-quiet" onClick={() => setInvite('')}>Stay here</button>
            </div>
          )}
          {server.status === 'error' && (
            <p role="alert" className="csr-notice">
              The study material did not load.{' '}
              <button type="button" className="csr-btn csr-btn-secondary" onClick={server.retry}>Try again</button>
            </p>
          )}
        </div>

        {!room && (
          <RoomLobby
            unitPicker={(
              <UnitPicker
                variant="lobby" catalog={catalog} value={picked} onChange={setChoice}
                fields={['unit', 'language', 'level']} disabled={!catalog} runnable={server.config?.runner.languages ?? null}
              />
            )}
            joining={joining}
            onJoiningChange={setJoining}
            joinCode={invite}
            ready={live && Boolean(catalog)}
            restoring={state.restoring}
            busy={busy}
            error={errorFor('solo', 'create', 'join')}
            onSolo={start(true)}
            onCreate={start(false)}
            onStudy={server.config?.uploads.enabled ? startWithMaterial : null}
            onJoin={({ name, code }) => perform('join', () => client.join({ name, code }))}
          />
        )}

        {room && session && (
          <div className="csr-room" data-expanded={expanded}>
            <aside className="csr-sidebar" aria-label="Room">
              <div id="participants" className="csr-people" data-open={peopleOpen}>
                <ParticipantRoster
                  roster={roster} selfId={self.participantId} connection={connection} submission={submission}
                  headingRef={peopleRef} onRemove={isOwner && !room.solo ? () => openDialog('remove') : null}
                />
              </div>
              <div className="csr-question">
                <QuestionPanel
                  session={session} language={language} live={live} busy={busy === 'session'}
                  reviewRequested={self.reviewRequested}
                  onRequestReview={(needed) => perform('session', () => client.requestReview(needed))}
                  onNext={isOwner ? () => perform('session', () => client.next()) : null}
                />
              </div>
              {isOwner && (
                <div className="csr-sidebar-foot">
                  <button
                    ref={settingsRef} type="button" className="csr-btn csr-btn-plain csr-btn-row" aria-haspopup="dialog"
                    onClick={() => openDialog('settings')}
                  >
                    <Icon name="sliders" /> <span>Difficulty &amp; room settings</span> <Icon name="chevron-right" />
                  </button>
                </div>
              )}
            </aside>
            <CodeWorkspace
              roomId={room.id}
              participantId={self.participantId}
              session={session}
              language={language}
              onLanguageChange={(next) => setChoice((c) => ({ ...c, language: next }))}
              connection={connection}
              holdsEditor={self.holdsEditor}
              onClaimEditor={() => perform('editor', () => client.claimEditor())}
              run={run}
              submission={submission}
              runnerConfigured={server.config?.runner.configured ?? false}
              onRun={(payload) => perform('run', () => client.run(payload))}
              onEdit={client.markEdited}
              onSubmit={(payload) => perform('submit', () => client.submit(payload))}
              registerBufferProvider={client.registerBufferProvider}
              expanded={expanded}
              onExpandedChange={setExpanded}
              compareCount={compareCount}
              feedback={(
                <FeedbackPanel
                  run={run}
                  revealed={revealed}
                  busy={busy === 'feedback'}
                  hintsAllowed={session.hintsAllowed}
                  error={errorFor('feedback')}
                  onReveal={(level) => perform('feedback', () => client.reveal(attemptId, level))}
                />
              )}
              compare={(
                <PeerDiffViewer
                  currentRoundId={roundId}
                  rounds={state.submittedRounds}
                  peers={state.peers}
                  selfId={self.participantId}
                  connection={connection}
                  onList={client.listPeers}
                  onOpen={client.openPeer}
                />
              )}
            />
          </div>
        )}
      </main>

      {room && (
        <>
          <QrJoinModal
            open={dialog === 'qr'} joinUrl={room.joinUrl} code={room.code} codeExpiresAt={room.codeExpiresAt}
            loopbackOnly={server.config?.loopbackOnly ?? false}
            onRotate={isOwner ? () => perform('code', () => client.rotateCode()) : null}
            onClose={close}
          />
          {isOwner && !room.solo && (
            // Kept apart from the participant list, so nothing that happens to the list can close it.
            <RemoveParticipants
              open={dialog === 'remove'} roster={roster} selfId={self.participantId} connection={connection}
              pending={state.removal} onRemove={client.removeParticipants} onClose={close} fallbackRef={peopleRef}
            />
          )}
          {isOwner && session && (
            <RoomSettings
              open={dialog === 'settings'} live={live} error={errorFor('session', 'collect', 'settings')} onClose={close}
            >
              <OwnerControls
                session={session}
                solo={room.solo}
                submission={submission}
                pendingLevel={state.pendingLevel}
                connection={connection}
                busy={busy}
                onSetLevel={(level) => perform('session', () => client.setDifficulty(level))}
                onForceSubmit={() => perform('collect', () => client.forceSubmit())}
                onSelectSet={(setId) => perform('session', () => client.select({ setId }))}
                onRemoveSet={(setId) => perform('session', () => client.removeSet(setId))}
                onOpenUpload={server.config?.uploads.enabled ? () => openDialog('upload') : null}
              >
                <UnitPicker
                  variant="settings"
                  catalog={catalog}
                  value={{ unitId: session.unitId, level: session.level, language: picked.language }}
                  onChange={({ unitId }) => unitId !== session.unitId && perform('session', () => client.select({ unitId }))}
                  fields={['unit']}
                  disabled={!live}
                />
                {session.setId && (
                  // The picker already shows this unit as selected, so it cannot lead back by itself.
                  <button
                    type="button" className="csr-btn csr-btn-secondary" disabled={!live}
                    onClick={() => perform('session', () => client.select({ unitId: session.unitId }))}
                  >
                    Use the built-in questions
                  </button>
                )}
                <SessionBuilder
                  session={session} live={live} busy={busy === 'settings'}
                  onAdjust={(change) => perform('settings', () => client.adjust(change))}
                  onApply={(settings) => perform('settings', () => client.configure(settings))}
                />
              </OwnerControls>
            </RoomSettings>
          )}
          {isOwner && (
            <StudyUpload
              open={dialog === 'upload'} uploads={server.config?.uploads ?? { enabled: false }} state={study} language={picked.language}
              onAddFiles={materials.addFiles} onPaste={materials.paste} onRetry={materials.retry}
              onDelete={materials.remove} onClear={materials.clear} onClose={close} fallbackRef={settingsRef}
            >
              <MaterialReview
                state={study} catalog={catalog} ai={server.config?.ai ?? { review: false, generate: false }}
                busy={busy === 'material' || busy === 'publish'} error={errorFor('material', 'publish')}
                pageImageUrl={materials.pageImageUrl}
                onPatchItem={(itemId, patch) => perform('material', () => materials.patchItem(itemId, patch))}
                onReparseItem={(itemId) => perform('material', () => materials.reparseItem(itemId))}
                onReviewItem={(itemId, options) => perform('material', () => materials.reviewItem(itemId, options))}
                onPrepare={(itemId, options) => perform('material', () => materials.preparePack(itemId, options))}
                onPatchPack={(packId, patch) => perform('material', () => materials.patchPack(packId, patch))}
                onRegenerate={(packId, options) => perform('material', () => materials.regenerateVariant(packId, options))}
                onPublish={async (packId) => { if (await perform('publish', () => client.publishSet(packId))) close(); }}
              />
            </StudyUpload>
          )}
        </>
      )}
    </div>
  );
}
