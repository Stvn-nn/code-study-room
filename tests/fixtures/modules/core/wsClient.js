// Fixture for scoped builds. Holds an idle client so the shell renders the lobby.
const idle = Object.freeze({
  connection: { status: 'idle', attempt: 0, lastSyncAt: null }, restoring: false, clockOffset: 0,
  room: null, self: null, session: null, roster: null, submission: null, submittedRounds: [],
  runs: {}, feedback: {}, peers: {}, pendingLevel: null, removal: null, notice: null, announcement: '',
});
const refuse = async () => { throw Object.assign(new Error('Fixture client'), { code: 'INTERNAL' }); };

export function createRoomClient() {
  return {
    connect() {}, close() {}, getState: () => idle, subscribe: () => () => {},
    registerBufferProvider: () => () => {}, markEdited() {}, setBrowserLanguages() {}, prepareLanguage: async () => {},
    create: refuse, join: refuse, leave: refuse, rotateCode: refuse, claimEditor: refuse, setDifficulty: refuse,
    select: refuse, next: refuse, configure: refuse, adjust: refuse, removeParticipants: refuse, publishSet: refuse, removeSet: refuse, submit: refuse,
    forceSubmit: refuse, run: refuse, reveal: refuse, requestReview: refuse, listPeers: refuse, openPeer: refuse,
  };
}
