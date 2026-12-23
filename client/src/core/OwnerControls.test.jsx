import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { LEVELS } from '@codestudy/shared';
import { hostSession, submissionStatus } from '../../../tests/fixtures/views.js';
import OwnerControls from './OwnerControls.jsx';

const calls = () => ({
  onSetLevel: vi.fn(), onForceSubmit: vi.fn(), onSelectSet: vi.fn(), onRemoveSet: vi.fn(), onOpenUpload: vi.fn(),
});

function setup(props = {}) {
  const handlers = calls();
  const all = {
    session: hostSession(), solo: false, submission: submissionStatus(), pendingLevel: null,
    connection: { status: 'live' }, busy: null, children: <p>unit picker</p>, ...handlers, ...props,
  };
  const view = render(<OwnerControls {...all} />);
  return { user: userEvent.setup(), ...handlers, update: (next) => view.rerender(<OwnerControls {...all} {...next} />) };
}
const button = (name) => screen.getByRole('button', { name });
const difficulty = () => within(screen.getByRole('group', { name: 'Difficulty' }));
const classStatus = () => screen.getByRole('status', { name: 'Class submission' });
const collection = (status) => ({ id: 'col-1', roundId: 'round-1', startedAt: 1, deadlineAt: 2, status });

test('has one toggle per level and marks the confirmed one', () => {
  setup();
  expect(screen.getByRole('region', { name: 'Host controls' })).toBeInTheDocument();
  expect(difficulty().getAllByRole('button').map((b) => b.textContent)).toEqual(LEVELS);
  expect(difficulty().getByRole('button', { name: 'Foundation' })).toHaveAttribute('aria-pressed', 'true');
  expect(difficulty().getByRole('button', { name: 'Practice' })).toHaveAttribute('aria-pressed', 'false');
});

test('levels stay clickable while a change is pending, and the pending one is shown', async () => {
  const { user, onSetLevel } = setup({ pendingLevel: 'Practice' });
  const practice = difficulty().getByRole('button', { name: 'Practice' });
  expect(practice).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByText('Changing to Practice…')).toBeInTheDocument();
  await user.click(difficulty().getByRole('button', { name: 'Challenge' }));
  await user.click(practice);
  await user.click(difficulty().getByRole('button', { name: 'Foundation' }));
  expect(onSetLevel.mock.calls.map((c) => c[0])).toEqual(['Challenge', 'Practice', 'Foundation']);
});

test('a level that is preparing or unavailable is disabled with a reason', () => {
  const session = hostSession({
    levels: [
      { level: 'Foundation', status: 'ready' }, { level: 'Practice', status: 'preparing' },
      { level: 'Application', status: 'unavailable' }, { level: 'Challenge', status: 'ready' },
    ],
  });
  setup({ session });
  const practice = difficulty().getByRole('button', { name: 'Practice' });
  expect(practice).toBeDisabled();
  expect(practice).toHaveAccessibleDescription('Practice is still being prepared.');
  expect(difficulty().getByRole('button', { name: 'Application' })).toHaveAccessibleDescription('Application is not available for this question.');
});

test('what is passed in follows Difficulty, and custom study is reachable', async () => {
  const { user, onOpenUpload } = setup();
  const passed = screen.getByText('unit picker');
  const after = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(after(screen.getByRole('group', { name: 'Difficulty' }), passed)).toBe(true);
  expect(after(passed, button('Submit for everyone'))).toBe(true);
  await user.click(button('Custom study'));
  expect(onOpenUpload).toHaveBeenCalledOnce();
});

test('a server without uploads shows no custom study button', () => {
  setup({ onOpenUpload: null });
  expect(screen.queryByRole('button', { name: 'Custom study' })).not.toBeInTheDocument();
});

test('moving on and the session options are no longer here', () => {
  setup();
  expect(screen.queryByRole('button', { name: 'Next question' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Session options' })).not.toBeInTheDocument();
});

test('says what changing the difficulty does, to a class and to a solo learner', () => {
  const { update } = setup();
  expect(screen.getByText('Changing difficulty replaces the question for everyone. Current drafts are saved.')).toBeInTheDocument();
  update({ solo: true });
  expect(screen.getByText('Changing difficulty replaces the question. Your current draft is saved.')).toBeInTheDocument();
});

test('keeps its heading for screen readers, directly under the dialog title without a rule', () => {
  setup();
  const region = screen.getByRole('region', { name: 'Host controls' });
  expect(within(region).getByRole('heading', { name: 'Host controls' })).toHaveClass('sr-only');
  expect(region).not.toHaveClass('csr-section');
});

test('the levels form one segmented control', () => {
  setup();
  for (const level of difficulty().getAllByRole('button')) expect(level).toHaveClass('csr-btn', 'csr-segment');
  expect(difficulty().getByRole('button', { name: 'Foundation' }).parentElement).toHaveClass('csr-segments');
});

test('submit for everyone asks first and can be cancelled', async () => {
  const { user, onForceSubmit } = setup();
  await user.click(button('Submit for everyone'));
  expect(onForceSubmit).not.toHaveBeenCalled();
  expect(button('Cancel')).toHaveFocus();
  await user.click(button('Cancel'));
  expect(button('Submit for everyone')).toHaveFocus();
  await user.click(button('Submit for everyone'));
  await user.click(button('Collect now'));
  expect(onForceSubmit).toHaveBeenCalledOnce();
  expect(classStatus()).toHaveFocus();
});

test('a new question closes an unanswered confirmation', async () => {
  const { user, update } = setup();
  await user.click(button('Submit for everyone'));
  update({ session: hostSession({ revision: 2, round: { ...hostSession().round, id: 'round-2' } }) });
  expect(screen.queryByRole('button', { name: 'Collect now' })).not.toBeInTheDocument();
});

test('collection progress and missing names are shown without scores', () => {
  const { update } = setup({ submission: submissionStatus({ collection: collection('collecting') }) });
  expect(classStatus()).toHaveTextContent('Collecting work: 1 of 4 received.');
  expect(button('Submit for everyone')).toBeDisabled();
  update({ submission: submissionStatus({ collection: collection('complete') }) });
  expect(classStatus()).toHaveTextContent('Class submission finished: 1 of 4 received. Not received from Rui. They can still submit.');
  update({ submission: submissionStatus({ roundId: 'round-0', collection: collection('collecting') }) });
  expect(classStatus()).toHaveTextContent('No class submission yet');
});

test('a solo host has no class submission', () => {
  setup({ solo: true });
  expect(screen.queryByRole('button', { name: 'Submit for everyone' })).not.toBeInTheDocument();
  expect(screen.queryByRole('status', { name: 'Class submission' })).not.toBeInTheDocument();
});

test('the review signal is one neutral sentence', () => {
  setup({ session: hostSession({ host: { sets: [], reviewSuggested: true } }) });
  const text = screen.getByText('Some participants would like to review this concept again.');
  expect(text.textContent).not.toMatch(/\d/);
});

test('a published set can be selected, or deleted after confirming', async () => {
  const session = hostSession({ host: { sets: [{ id: 'set-1', title: 'Week 3', checks: 'none' }, { id: 'set-2', title: 'Week 4', checks: 'verified' }], reviewSuggested: false } });
  const { user, onSelectSet, onRemoveSet } = setup({ session });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Published sets' }), 'set-2');
  await user.click(button('Use this set'));
  expect(onSelectSet).toHaveBeenCalledWith('set-2');
  await user.click(button('Delete set'));
  await user.click(button('Keep set'));
  expect(onRemoveSet).not.toHaveBeenCalled();
  await user.click(button('Delete set'));
  await user.click(button('Confirm delete'));
  expect(onRemoveSet).toHaveBeenCalledWith('set-2');
});

test('everything waits for a live connection', () => {
  setup({ connection: { status: 'reconnecting' } });
  for (const each of screen.getAllByRole('button')) expect(each).toBeDisabled();
  expect(screen.getByText('Controls return when the connection is back.')).toBeInTheDocument();
});

test('leaves blue for the chosen level until a collection is being confirmed', async () => {
  const { user } = setup();
  expect(button('Submit for everyone')).toHaveClass('csr-btn-secondary');
  expect(screen.getByRole('region', { name: 'Host controls' }).querySelector('.csr-btn-primary')).toBeNull();
  await user.click(button('Submit for everyone'));
  expect(button('Collect now')).toHaveClass('csr-btn-primary');
});
