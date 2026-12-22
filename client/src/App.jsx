import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { LANGUAGES } from '@codestudy/shared';
import { createRoomClient } from './core/wsClient.js';
import { createMaterialsClient } from './core/materialsClient.js';
import RoomLobby from './core/RoomLobby.jsx';
import CodeWorkspace from './core/CodeWorkspace.jsx';
import OwnerControls from './core/OwnerControls.jsx';
import PeerDiffViewer from './core/PeerDiffViewer.jsx';
import UnitPicker from './features/UnitPicker.jsx';
import FeedbackPanel from './features/FeedbackPanel.jsx';
import ParticipantRoster from './features/ParticipantRoster.jsx';
import QrJoinModal from './features/QrJoinModal.jsx';
import SessionBuilder from './features/SessionBuilder.jsx';
import StudyUpload from './features/StudyUpload.jsx';
import MaterialReview from './features/MaterialReview.jsx';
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

export default function App({ createClient = createRoomClient, createMaterials = createMaterialsClient }) {
  const [client] = useState(() => createClient());
  const [materials] = useState(() => createMaterials());
  const state = useStore(client);
  const study = useStore(materials);
  const server = useServerInfo();
  const [choice, setChoice] = useState(() => ({ unitId: null, level: 'Foundation', language: savedLanguage() }));
  // The code from a join link, until it is used or turned down.
  const [invite, setInvite] = useState(initialJoinCode);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState(null);

  const { room, self, session, roster, submission, connection } = state;
  const roomId = room?.id ?? null;
  const isOwner = self?.isOwner ?? false;
  if (invite && room?.code === invite) setInvite('');
  const roundId = session?.round.id ?? null;
  const catalog = server.catalog;

  useEffect(() => {
    try { window.localStorage.setItem(LANGUAGE_KEY, choice.language); } catch { /* Storage is blocked: it lasts until a reload. */ }
  }, [choice.language]);
  useEffect(() => { client.connect(); return () => client.close(); }, [client]);
  useEffect(() => { materials.setRoom(isOwner ? roomId : null); }, [materials, isOwner, roomId]);

  // Languages that run in this browser are fetched as soon as they are needed, so the first run is quick.
  const browserLanguages = server.config?.runner.browser;
  useEffect(() => { if (browserLanguages) client.setBrowserLanguages(browserLanguages); }, [client, browserLanguages]);
  useEffect(() => {
    if (roomId && browserLanguages?.includes(choice.language)) client.prepareLanguage(choice.language);
  }, [client, roomId, browserLanguages, choice.language]);

  // The join code is consumed once, so it does not linger in history or a later reload.
  useEffect(() => {
    if (roomId && window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, [roomId]);

  const perform = useCallback(async (label, action) => {
    setBusy(label);
    setFailure(null);
    try {
      return await action();
    } catch (error) {
      setFailure({ label, code: error.code ?? 'INTERNAL', message: error.message });
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  const picked = useMemo(() => ({
    ...choice, unitId: choice.unitId ?? catalog?.units[0]?.id ?? null,
  }), [choice, catalog]);

  const start = (solo) => ({ name }) => perform(solo ? 'solo' : 'create', () => client.create({
    name, solo, unitId: picked.unitId, level: picked.level,
  }));

  const run = state.runs[roundId] ?? { status: 'idle', result: null, stale: false };
  const attemptId = run.result?.attemptId ?? null;
  const revealed = (attemptId && state.feedback[attemptId]) || [];
  const errorFor = (...labels) => (failure && labels.includes(failure.label) ? failure : null);
  const close = () => { setDialog(null); setFailure(null); };

  return (
    <div className="csr-page">
      <a className="csr-skip" href="#main">Skip to content</a>
      <header className="csr-header">
        <strong className="type-section">CodeStudy Room</strong>
        <span role="status" aria-label="Connection" className="type-caption text-ink-muted">
          {CONNECTION_LABELS[connection.status]}
        </span>
        {room && !room.solo && roster && (
          // The roster itself is far down the page on narrow screens, so its count is also here.
          <a href="#participants" className="csr-btn csr-btn-quiet lg:hidden" aria-label={`${roster.activeCount} active, go to participants`}>
            <span className={`csr-dot ${connection.status === 'live' ? 'csr-dot-active' : 'csr-dot-stale'}`} aria-hidden="true" />
            {roster.activeCount} active
          </a>
        )}
        {session && <Timer endsAt={session.timerEndsAt} offset={state.clockOffset} />}
        {room && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!room.solo && (
              <>
                <span className="type-label">Room code <span className="type-code" data-testid="room-code">{room.code}</span></span>
                <button type="button" className="csr-btn csr-btn-secondary" onClick={() => setDialog('qr')}>Invite</button>
              </>
            )}
            <button type="button" className="csr-btn csr-btn-secondary" onClick={() => perform('leave', () => client.leave())}>Leave</button>
          </div>
        )}
      </header>

      <main id="main" className="csr-main" tabIndex={-1}>
        <p className="sr-only" role="status" aria-label="Session updates">{state.announcement}</p>
        {state.notice && <p role="alert" className="csr-notice">{state.notice.message}</p>}
        {errorFor('session', 'submit', 'collect', 'run', 'editor', 'leave', 'code') && (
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

        {!room && (
          <RoomLobby
            unitPicker={(
              <UnitPicker catalog={catalog} value={picked} onChange={setChoice} fields={['unit', 'level', 'language']} disabled={!catalog} />
            )}
            joinCode={invite}
            ready={connection.status === 'live' && Boolean(catalog)}
            restoring={state.restoring}
            busy={busy}
            error={errorFor('solo', 'create', 'join')}
            onSolo={start(true)}
            onCreate={start(false)}
            onJoin={({ name, code }) => perform('join', () => client.join({ name, code }))}
          />
        )}

        {room && session && (
          <div className="csr-room">
            <div className="flex flex-col gap-6">
              <CodeWorkspace
                roomId={room.id}
                participantId={self.participantId}
                session={session}
                language={picked.language}
                onLanguageChange={(language) => setChoice((c) => ({ ...c, language }))}
                connection={connection}
                holdsEditor={self.holdsEditor}
                onClaimEditor={() => perform('editor', () => client.claimEditor())}
                run={run}
                submission={submission}
                runnerConfigured={server.config?.runner.configured ?? false}
                reviewRequested={self.reviewRequested}
                onRequestReview={(needed) => perform('session', () => client.requestReview(needed))}
                onRun={(payload) => perform('run', () => client.run(payload))}
                onEdit={client.markEdited}
                onSubmit={(payload) => perform('submit', () => client.submit(payload))}
                registerBufferProvider={client.registerBufferProvider}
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
              />
              <PeerDiffViewer
                currentRoundId={roundId}
                rounds={state.submittedRounds}
                peers={state.peers}
                selfId={self.participantId}
                connection={connection}
                onList={client.listPeers}
                onOpen={client.openPeer}
              />
            </div>
            <aside id="participants" tabIndex={-1} className="csr-rail flex flex-col gap-6" aria-label="Room">
              <ParticipantRoster roster={roster} selfId={self.participantId} connection={connection} submission={submission} />
              {isOwner && (
                <OwnerControls
                  session={session}
                  solo={room.solo}
                  submission={submission}
                  pendingLevel={state.pendingLevel}
                  connection={connection}
                  busy={busy}
                  unitPicker={(
                    <div className="flex flex-col gap-3">
                      <UnitPicker
                        catalog={catalog}
                        value={{ unitId: session.unitId, level: session.level, language: picked.language }}
                        onChange={({ unitId }) => unitId !== session.unitId && perform('session', () => client.select({ unitId }))}
                        fields={['unit']}
                        disabled={connection.status !== 'live'}
                      />
                      {session.setId && (
                        // The picker already shows this unit as selected, so it cannot lead back by itself.
                        <button
                          type="button" className="csr-btn csr-btn-secondary" disabled={connection.status !== 'live'}
                          onClick={() => perform('session', () => client.select({ unitId: session.unitId }))}
                        >
                          Use the built-in questions
                        </button>
                      )}
                    </div>
                  )}
                  onSetLevel={(level) => perform('session', () => client.setDifficulty(level))}
                  onNext={() => perform('session', () => client.next())}
                  onForceSubmit={() => perform('collect', () => client.forceSubmit())}
                  onSelectSet={(setId) => perform('session', () => client.select({ setId }))}
                  onRemoveSet={(setId) => perform('session', () => client.removeSet(setId))}
                  onOpenSettings={() => setDialog('settings')}
                  onOpenUpload={() => setDialog('upload')}
                />
              )}
            </aside>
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
          {isOwner && session && (
            <SessionBuilder
              open={dialog === 'settings'} session={session} busy={busy === 'settings'} error={errorFor('settings')}
              onApply={async (settings) => { if (await perform('settings', () => client.configure(settings))) close(); }}
              onClose={close}
            />
          )}
          {isOwner && (
            <StudyUpload
              open={dialog === 'upload'} uploads={server.config?.uploads ?? { enabled: false, ocr: false }} state={study}
              onAddFiles={materials.addFiles} onPaste={materials.paste} onRetry={materials.retry}
              onDelete={materials.remove} onClear={materials.clear} onClose={close}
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
