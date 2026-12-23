// The real modules from all three owners composed by App.jsx. Only the two clients and the network are fake.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { RoomError } from '@codestudy/shared';
import App from '../../client/src/App.jsx';
import * as views from '../fixtures/views.js';

// Monaco needs a real browser, so the editor uses its documented text box fallback here.
vi.mock('../../client/src/core/monacoLoader.js', () => ({ useMonaco: () => ({ status: 'error', kit: null }), loadMonaco: () => Promise.reject(new Error('no Monaco in jsdom')) }));

const lobbyState = {
  connection: { status: 'live', attempt: 0, lastSyncAt: 1 }, restoring: false, clockOffset: 0,
  room: null, self: null, session: null, roster: null, submission: null, submittedRounds: [],
  runs: {}, feedback: {}, peers: {}, pendingLevel: null, notice: null, announcement: '', removal: null,
};
function fakeStore(initial, actions) {
  let state = initial;
  const listeners = new Set();
  const store = {
    getState: () => state,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    set: (patch) => act(() => { state = { ...state, ...patch }; for (const fn of listeners) fn(); }),
  };
  for (const name of actions) store[name] = vi.fn(async () => ({}));
  return store;
}
function setup(patch = {}) {
  const client = fakeStore({ ...lobbyState, ...patch }, [
    'connect', 'close', 'create', 'join', 'leave', 'rotateCode', 'claimEditor', 'setDifficulty', 'select', 'next', 'configure',
    'publishSet', 'removeSet', 'submit', 'forceSubmit', 'run', 'reveal', 'requestReview', 'listPeers', 'openPeer', 'prepareLanguage',
    'adjust', 'removeParticipants',
  ]);
  client.setBrowserLanguages = vi.fn();
  client.markEdited = vi.fn();
  client.registerBufferProvider = vi.fn(() => () => {});
  const materials = fakeStore({ status: 'ready', uploads: [], materials: [], packs: [], error: null }, [
    'addFiles', 'paste', 'retry', 'remove', 'clear', 'patchItem', 'reparseItem', 'reviewItem', 'preparePack', 'patchPack', 'regenerateVariant',
  ]);
  materials.setRoom = vi.fn();
  materials.pageImageUrl = () => '';
  render(<App createClient={() => client} createMaterials={() => materials} />);
  return { client, materials, user: userEvent.setup() };
}
const inRoom = (overrides = {}) => {
  const { room, self, session, roster, submission, submittedRounds } = views.snapshot(overrides);
  return { room, self, session, roster, submission, submittedRounds };
};
const openSettings = async (user) => {
  await user.click(screen.getByRole('button', { name: 'Difficulty & room settings' }));
  return within(screen.getByRole('dialog', { name: 'Room settings' }));
};
const guest = { participantId: 'p2', name: 'Sam', isOwner: false, holdsEditor: true, reviewRequested: false };

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(String(url).includes('catalog') ? views.catalog() : views.config()))));
});

test('the lobby sends the chosen unit and level, and shows a refusal beside the form', async () => {
  const { client, user } = setup();
  await user.type(screen.getByRole('textbox', { name: 'Your name' }), 'Ana');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Start practice' })).toBeEnabled());
  await user.selectOptions(screen.getByRole('combobox', { name: 'Course' }), 'Algorithms');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Difficulty' }), 'Application');
  await user.click(screen.getByRole('radio', { name: 'Practice solo' }));
  await user.click(screen.getByRole('button', { name: 'Start practice' }));
  expect(client.create).toHaveBeenLastCalledWith({ name: 'Ana', solo: true, unitId: 'u29', level: 'Application' });
  await user.click(screen.getByRole('radio', { name: 'Host a room' }));
  await user.click(screen.getByRole('button', { name: 'Create room' }));
  expect(client.create).toHaveBeenLastCalledWith({ name: 'Ana', solo: false, unitId: 'u29', level: 'Application' });

  await user.click(screen.getByRole('button', { name: 'Join with code' }));
  expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveValue('Ana');
  client.join.mockRejectedValueOnce(new RoomError('ROOM_NOT_FOUND'));
  await user.type(screen.getByRole('textbox', { name: 'Room code' }), 'zzzzzz');
  await user.click(screen.getByRole('button', { name: 'Join room' }));
  expect(await screen.findByText(/No open room uses that code/)).toBeVisible();
});

test('the chosen language is still there after a reload', async () => {
  const first = setup(inRoom());
  await first.user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'JavaScript');
  cleanup();
  setup(inRoom());
  expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('JavaScript');
  cleanup();
  window.localStorage.setItem('csr:language', 'nonsense');
  setup(inRoom());
  expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('Python');
});

test('the host gets controls and private material access, and a guest gets neither', async () => {
  const host = setup(inRoom());
  await openSettings(host.user);
  expect(screen.getByRole('region', { name: 'Host controls' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove', hidden: true })).toBeInTheDocument();
  expect(host.materials.setRoom).toHaveBeenLastCalledWith('room-1');
  host.client.set({ self: guest, session: views.session() });
  expect(screen.queryByRole('region', { name: 'Host controls', hidden: true })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Difficulty & room settings', hidden: true })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Next question', hidden: true })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Remove/, hidden: true })).toBeNull();
  expect(host.materials.setRoom).toHaveBeenLastCalledWith(null);
  expect(screen.queryByRole('dialog', { name: 'Custom study', hidden: true })).toBeNull();
});

test('level, unit and custom-set actions reach the client', async () => {
  const { client, user } = setup(inRoom({ session: views.hostSession({ setId: 'set-1' }) }));
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  expect(client.next).toHaveBeenCalledOnce();
  await openSettings(user);
  const controls = within(screen.getByRole('region', { name: 'Host controls' }));
  await user.click(within(controls.getByRole('group', { name: 'Difficulty' })).getByRole('button', { name: 'Challenge' }));
  expect(client.setDifficulty).toHaveBeenCalledWith('Challenge');
  // The picker already shows this unit, so the way back is its own button.
  await user.click(controls.getByRole('button', { name: 'Use the built-in questions' }));
  expect(client.select).toHaveBeenCalledWith({ unitId: 'u4' });
  client.set({ session: views.hostSession() });
  expect(controls.queryByRole('button', { name: 'Use the built-in questions' })).toBeNull();
});

test('running shows evidence, and help opens for that attempt only', async () => {
  const { client, user } = setup(inRoom());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Run' }));
  expect(client.run).toHaveBeenCalledWith({ language: 'Python', source: expect.stringContaining('n = int(input())') });
  client.set({ runs: { 'round-1': { status: 'done', result: views.differentRun(), stale: false } } });
  const panel = within(screen.getByRole('region', { name: 'Feedback' }));
  await user.click(panel.getByRole('button', { name: 'Show a hint' }));
  expect(client.reveal).toHaveBeenCalledWith('attempt-1', 'hint');
  client.set({ feedback: { 'attempt-1': [views.feedback('hint')] } });
  expect(panel.getByText(views.feedback('hint').text)).toBeVisible();
  expect(panel.getByRole('button', { name: 'Explain the concept' })).toBeVisible();
});

test('a join link opened while still in another room is offered, not dropped', async () => {
  window.history.replaceState(null, '', '/?join=abcdef');
  const { client, user } = setup(inRoom());
  expect(window.location.search).toBe('');
  await user.click(screen.getByRole('button', { name: 'Leave and join ABCDEF' }));
  expect(client.leave).toHaveBeenCalled();
  client.set({ room: null, self: null, session: null, roster: null, submission: null });
  expect(await screen.findByRole('textbox', { name: 'Room code' })).toHaveValue('ABCDEF');
  // Once it has been used, a later code change must not bring the offer back.
  client.set({ ...inRoom(), room: { ...inRoom().room, code: 'ABCDEF' } });
  client.set({ room: { ...inRoom().room, code: 'NEWCDE' } });
  expect(screen.queryByRole('group', { name: 'Another room' })).toBeNull();
});

test('a dropped connection marks the roster stale and pauses submitting', async () => {
  const { client } = setup(inRoom());
  const people = within(screen.getByRole('region', { name: 'Participants' }));
  expect(people.getByText('3 active')).toBeVisible();
  client.set({ connection: { status: 'reconnecting', attempt: 2, lastSyncAt: 1 } });
  expect(people.getByText(/Last updated before the connection dropped/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
  expect(screen.getByRole('status', { name: 'Connection' })).toHaveTextContent('Reconnecting…');
});

test('a language that runs in this browser is fetched on entering a room, and only then', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(String(url).includes('catalog') ? views.catalog()
    : views.config({ runner: { configured: true, languages: ['Python', 'JavaScript'], browser: ['Python', 'JavaScript'] } })))));
  const { client } = setup();
  await waitFor(() => expect(client.setBrowserLanguages).toHaveBeenCalledWith(['Python', 'JavaScript']));
  expect(client.prepareLanguage).not.toHaveBeenCalled();
  client.set(inRoom());
  expect(client.prepareLanguage).toHaveBeenCalledExactlyOnceWith('Python');
});

test('a language that runs in the sandbox is never fetched', async () => {
  const { client } = setup(inRoom());
  await waitFor(() => expect(client.setBrowserLanguages).toHaveBeenCalledWith([]));
  expect(client.prepareLanguage).not.toHaveBeenCalled();
});

test('a question for one language only is answered in it, and the own choice comes back afterwards', async () => {
  const only = (name, record) => ({ [name]: record[name] });
  const { languages, starters } = views.exercise();
  const go = views.round({ id: 'round-2', exercise: views.exercise({ languages: only('Go', languages), starters: only('Go', starters) }) });
  const { client } = setup(inRoom());
  const menu = () => screen.getByRole('combobox', { name: 'Language' });
  expect(menu()).toHaveValue('Python');
  client.set({ session: views.hostSession({ round: go }) });
  expect(menu()).toHaveValue('Go');
  expect(within(menu()).getAllByRole('option')).toHaveLength(1);
  client.set({ session: views.hostSession({ round: views.round({ id: 'round-3' }) }) });
  expect(menu()).toHaveValue('Python');
});

test('timer and hints are sent at once, and a refusal shows inside the settings', async () => {
  const { client, user } = setup(inRoom());
  const dialog = await openSettings(user);
  await user.selectOptions(dialog.getByRole('combobox', { name: 'Timer' }), '20');
  expect(client.adjust).toHaveBeenLastCalledWith({ minutes: 20 });
  client.adjust.mockRejectedValueOnce(new RoomError('RATE_LIMITED'));
  await user.click(dialog.getByRole('switch', { name: 'Allow hints' }));
  expect(client.adjust).toHaveBeenLastCalledWith({ hints: false });
  expect(await dialog.findByRole('alert')).toHaveTextContent(new RoomError('RATE_LIMITED').message);
  await user.click(dialog.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog', { name: 'Room settings' })).toBeNull();
  expect(screen.queryByText(new RoomError('RATE_LIMITED').message)).toBeNull();
});

test('the removal dialog stays open through roster changes and closes with the room', async () => {
  const { client, user } = setup(inRoom());
  const full = views.roster();
  await user.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Remove participants' }));
  await user.click(dialog.getByRole('checkbox', { name: 'Sam (2)' }));
  const left = { ...full, revision: 4, activeCount: 2, participants: full.participants.filter((p) => p.id !== 'p2') };
  client.removeParticipants.mockImplementationOnce(async () => { client.set({ roster: left }); return { removed: ['p2'], unavailable: [], roster: left }; });
  await user.click(dialog.getByRole('button', { name: 'Remove (1)' }));
  expect(client.removeParticipants).toHaveBeenCalledExactlyOnceWith(['p2']);
  await waitFor(() => expect(dialog.queryByRole('checkbox', { name: 'Sam (2)' })).toBeNull());
  client.set({ roster: { revision: 5, activeCount: 1, participants: [full.participants[0]] } });
  expect(screen.getByRole('dialog', { name: 'Remove participants' })).toBeVisible();
  expect(dialog.getByText('No other participants in this room')).toBeVisible();

  // Another room must not open with the dialog of the last one.
  client.set({ ...lobbyState });
  expect(screen.queryByRole('dialog', { name: 'Remove participants' })).toBeNull();
  client.set({ ...inRoom(), room: { ...inRoom().room, id: 'room-2' } });
  expect(screen.queryByRole('dialog', { name: 'Remove participants' })).toBeNull();
});

test('someone who is removed lands in the lobby with the reason and a sensible focus', async () => {
  const { client, user } = setup({ ...inRoom(), self: guest, session: views.session() });
  await user.click(screen.getByRole('button', { name: 'Review later' }));
  client.set({ ...lobbyState, notice: { code: 'REMOVED', message: new RoomError('REMOVED').message } });
  expect(screen.getByRole('alert')).toHaveTextContent('The host removed you from this room');
  expect(screen.queryByRole('region', { name: 'Participants' })).toBeNull();
  expect(document.activeElement).not.toBe(document.body);
});
