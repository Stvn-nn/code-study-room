import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LONG_NAME, submissionMeta } from '../../../tests/fixtures/views.js';
import PeerDiffViewer from './PeerDiffViewer.jsx';
import * as kit from './monacoSetup.js';

vi.mock('./monacoSetup.js', async () => {
  const { createFakeKit } = await import('./testing/fakeMonaco.js');
  return createFakeKit();
});

const originalMatchMedia = window.matchMedia;
let media;
function widthIs(wide) {
  const listeners = new Set();
  media = {
    matches: wide, listeners,
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  };
  window.matchMedia = (query) => (query.includes('min-width') ? media : originalMatchMedia(query));
}
beforeEach(() => {
  kit.reset();
  widthIs(true);
});
afterEach(() => { window.matchMedia = originalMatchMedia; });

const rounds = [{ roundId: 'round-1', title: 'Count up', level: 'Foundation' }];
const meta = (overrides) => submissionMeta(overrides);
const mine = meta({ id: 'sub-me', participantId: 'p1', authorName: 'Sam' });
const theirs = meta({ id: 'sub-1', participantId: 'p2', authorName: 'Sam (2)', language: 'Java' });
const open = {
  'sub-me': { ...mine, source: 'my code' },
  'sub-1': { ...theirs, source: 'their code' },
};

function setup(overrides = {}, { strict = false } = {}) {
  const onList = vi.fn(async () => {});
  const onOpen = vi.fn(async () => {});
  let props = {
    currentRoundId: 'round-1', rounds, peers: { 'round-1': { items: [mine, theirs], opened: {} } },
    selfId: 'p1', connection: { status: 'live' }, onList, onOpen, ...overrides,
  };
  const element = () => (strict ? <StrictMode><PeerDiffViewer {...props} /></StrictMode> : <PeerDiffViewer {...props} />);
  const view = render(element());
  return {
    user: userEvent.setup(), onList: props.onList, onOpen: props.onOpen, ...view,
    update(next) {
      props = { ...props, ...next };
      view.rerender(element());
    },
  };
}
const compare = (name) => screen.getByRole('button', { name: `Compare with ${name}` });
const diff = () => kit.record.diffs.filter((d) => !d.disposed).at(-1);
const liveModels = () => kit.record.models.filter((m) => !m.disposed);
const shown = () => waitFor(() => expect(diff()?.model?.modified).toBeTruthy());

test('asks the learner to submit before anything is listed', () => {
  const { onList } = setup({ rounds: [], peers: {} });
  expect(screen.getByRole('region', { name: 'Compare approaches' })).toHaveTextContent('Submit your own code to compare approaches.');
  expect(screen.queryByRole('list', { name: 'Submitted classmates' })).not.toBeInTheDocument();
  expect(onList).not.toHaveBeenCalled();
});

test('lists classmates for the submitted question, not the learner', () => {
  const { onList } = setup();
  expect(onList).toHaveBeenCalledWith('round-1');
  const list = screen.getByRole('list', { name: 'Submitted classmates' });
  expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['Compare with Sam (2)']);
  expect(list).toHaveTextContent('Java');
});

test('shows an empty state, then classmates as their submissions arrive', () => {
  const { update } = setup({ peers: { 'round-1': { items: [mine], opened: {} } } });
  expect(screen.getByText(/No classmates have submitted yet/)).toBeInTheDocument();
  update({ peers: { 'round-1': { items: [mine, theirs, meta({ id: 'sub-3', participantId: 'p3', authorName: LONG_NAME, origin: 'late' })], opened: {} } } });
  expect(compare('Sam (2)')).toBeInTheDocument();
  expect(compare(LONG_NAME)).toBeInTheDocument();
  expect(screen.getByText('Python · submitted late')).toBeInTheDocument();
});

test('opens both submissions and shows a read-only comparison, yours on the left', async () => {
  const { user, onOpen, update } = setup();
  await user.click(compare('Sam (2)'));
  expect(onOpen.mock.calls).toEqual([['round-1', 'sub-me'], ['round-1', 'sub-1']]);
  expect(screen.getByText('Opening the comparison…')).toBeInTheDocument();
  expect(compare('Sam (2)')).toHaveAttribute('aria-pressed', 'true');
  update({ peers: { 'round-1': { items: [mine, theirs], opened: open } } });
  await shown();
  expect(diff().options).toMatchObject({ readOnly: true, originalEditable: false, renderSideBySide: true });
  expect(diff().model.original).toMatchObject({ value: 'my code', language: 'python' });
  expect(diff().model.modified).toMatchObject({ value: 'their code', language: 'java' });
  expect(screen.getByText('Yours · Python')).toBeInTheDocument();
  expect(screen.getByText('Sam (2) · Java')).toBeInTheDocument();
});

test('switches to an inline view on narrow screens', async () => {
  widthIs(false);
  setupOpened();
  await userEvent.setup().click(compare('Sam (2)'));
  await shown();
  expect(diff().options.renderSideBySide).toBe(false);
  expect(screen.getByText(/lines marked −/)).toBeInTheDocument();
  act(() => {
    media.matches = true;
    for (const listener of media.listeners) listener();
  });
  expect(diff().options.renderSideBySide).toBe(true);
  expect(diff().options).toMatchObject({ originalAriaLabel: 'Your submitted code', modifiedAriaLabel: 'Classmate’s submitted code' });
});

function setupOpened(options) {
  return setup({ peers: { 'round-1': { items: [mine, theirs], opened: open } } }, options);
}

test('difference buttons work from the keyboard', async () => {
  const { user, onOpen } = setupOpened();
  compare('Sam (2)').focus();
  await user.keyboard('{Enter}');
  expect(onOpen).not.toHaveBeenCalled(); // already opened
  await shown();
  screen.getByRole('button', { name: 'Next difference' }).focus();
  await user.keyboard('{Enter}');
  await user.click(screen.getByRole('button', { name: 'Previous difference' }));
  expect(diff().jumps).toEqual(['next', 'previous']);
});

test('picking someone else replaces the models, and unmounting releases everything', async () => {
  const other = meta({ id: 'sub-3', participantId: 'p3', authorName: 'Rui' });
  const { user, unmount } = setup({
    peers: { 'round-1': { items: [mine, theirs, other], opened: { ...open, 'sub-3': { ...other, source: 'rui code' } } } },
  });
  await user.click(compare('Sam (2)'));
  await shown();
  const first = liveModels();
  await user.click(compare('Rui'));
  expect(diff().model.modified.value).toBe('rui code');
  for (const each of first) expect(each.disposed).toBe(true);
  expect(liveModels()).toHaveLength(2);
  const editor = diff();
  unmount();
  expect(editor.disposed).toBe(true);
  expect(liveModels()).toHaveLength(0);
  expect(media.listeners.size).toBe(0);
});

test('StrictMode leaves one diff editor with its two models', async () => {
  const { user } = setupOpened({ strict: true });
  await user.click(compare('Sam (2)'));
  await shown();
  expect(kit.record.diffs.filter((d) => !d.disposed)).toHaveLength(1);
  expect(liveModels()).toHaveLength(2);
});

test('a new question closes the comparison, and earlier ones stay reachable', async () => {
  const both = [...rounds, { roundId: 'round-0', title: 'Warm up', level: 'Foundation' }];
  const { user, update, onList } = setup({ rounds: both, peers: { 'round-1': { items: [mine, theirs], opened: open } } });
  await user.click(compare('Sam (2)'));
  await shown();
  update({ currentRoundId: 'round-2' });
  expect(kit.record.diffs.every((d) => d.disposed)).toBe(true);
  expect(screen.getByRole('region', { name: 'Compare approaches' })).toHaveTextContent('Submit your own code for this question');
  const picker = screen.getByRole('combobox', { name: 'Question' });
  expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual(['Count up · Foundation', 'Warm up · Foundation']);
  await user.selectOptions(picker, 'round-0');
  expect(onList).toHaveBeenLastCalledWith('round-0');
  expect(screen.getByText(/No classmates have submitted yet/)).toBeInTheDocument();
});

test('refusals are shown, and the list is asked for again after a reconnect', async () => {
  const onList = vi.fn()
    .mockRejectedValueOnce({ code: 'NOT_SUBMITTED', message: 'Submit your own code to compare approaches.' })
    .mockResolvedValue();
  const onOpen = vi.fn().mockRejectedValue({ code: 'NOT_FOUND', message: 'That item is not available.' });
  const { user, update } = setup({ onList, onOpen });
  expect(await screen.findByRole('alert')).toHaveTextContent('Submit your own code');
  update({ connection: { status: 'reconnecting' } });
  expect(screen.getByText(/Reconnecting/)).toBeInTheDocument();
  expect(compare('Sam (2)')).toBeDisabled();
  update({ connection: { status: 'live' } });
  expect(onList).toHaveBeenCalledTimes(2);
  await user.click(compare('Sam (2)'));
  expect(await screen.findByRole('alert')).toHaveTextContent('That item is not available.');
});

test('if the comparison view cannot start, both versions are shown as text', async () => {
  kit.record.failCreate = true;
  const { user } = setupOpened();
  await user.click(compare('Sam (2)'));
  expect(await screen.findByRole('alert')).toHaveTextContent('did not load');
  expect(screen.getByRole('heading', { name: 'Sam (2) · Java' })).toBeInTheDocument();
  expect(screen.getByText('their code')).toBeInTheDocument();
});
