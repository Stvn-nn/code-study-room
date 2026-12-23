import { readFileSync } from 'node:fs';
import path from 'node:path';
import { StrictMode, useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import RoomLobby from './RoomLobby.jsx';

const DEFAULTS = { unitPicker: <p>units here</p>, joinCode: '', ready: true, restoring: false, busy: null, error: null };

// Holds the joining flag the way the app does, with the header toggle beside the lobby.
function Harness({ startJoining = false, ...props }) {
  const [joining, setJoining] = useState(startJoining);
  return (
    <>
      <button type="button" onClick={() => setJoining((now) => !now)}>Join with code</button>
      <RoomLobby {...props} joining={joining} onJoiningChange={setJoining} />
    </>
  );
}

function setup(props = {}, { strict = false } = {}) {
  const calls = { onSolo: vi.fn(), onCreate: vi.fn(), onJoin: vi.fn(), onStudy: vi.fn() };
  let all = { ...DEFAULTS, ...calls, ...props };
  const element = () => (strict ? <StrictMode><Harness {...all} /></StrictMode> : <Harness {...all} />);
  const view = render(element());
  const update = (next) => {
    all = { ...all, ...next };
    view.rerender(element());
  };
  return { user: userEvent.setup(), ...calls, ...view, update };
}
const name = () => screen.getByRole('textbox', { name: 'Your name' });
const code = () => screen.getByRole('textbox', { name: 'Room code' });
const button = (label) => screen.getByRole('button', { name: label });
const choice = (label) => screen.getByRole('radio', { name: label });
const toJoin = (user) => user.click(button('Join with code'));

test('leads with the name of the place, the unit choice and the ways in', async () => {
  const { user } = setup();
  expect(screen.getByRole('heading', { level: 1, name: 'CodeStudy Room' })).toBeInTheDocument();
  expect(screen.getByText('Let’s get started.')).toBeInTheDocument();
  expect(screen.getByText('units here')).toBeInTheDocument();
  const modes = within(screen.getByRole('radiogroup', { name: 'How to start' })).getAllByRole('radio');
  expect(modes).toHaveLength(2);
  expect(choice('Practice solo')).toBeChecked();
  expect(button('Start practice')).toBeEnabled();
  expect(button('Use my own study material')).toBeEnabled();
  expect(screen.queryByRole('textbox', { name: 'Room code' })).not.toBeInTheDocument();
  await user.click(choice('Host a room'));
  expect(button('Create room')).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Start practice' })).not.toBeInTheDocument();
  await toJoin(user);
  expect(screen.getByRole('heading', { name: 'Join a room' })).toBeInTheDocument();
  expect(button('Join room')).toBeEnabled();
  expect(screen.queryByText('units here')).not.toBeInTheDocument();
  // The title stays beside whichever view is shown.
  expect(screen.getByRole('heading', { level: 1, name: 'CodeStudy Room' })).toBeInTheDocument();
});

test('the segments use the native radios as the theme expects them', () => {
  setup();
  const group = screen.getByRole('radiogroup', { name: 'How to start' });
  expect(group).toHaveClass('csr-segments', 'csr-segments-quiet');
  for (const radio of within(group).getAllByRole('radio')) {
    expect(radio.parentElement).toHaveClass('csr-segment');
    expect(radio.parentElement.tagName).toBe('LABEL');
    // The theme hides the radio and stretches it over the segment.
    expect(radio).not.toHaveClass('sr-only');
  }
  expect(button('Start practice')).toHaveClass('csr-btn-primary', 'csr-btn-wide');
});

test('the two ways to start work from the keyboard', async () => {
  const { user, onCreate } = setup();
  choice('Practice solo').focus();
  await user.keyboard('{ArrowRight}');
  expect(choice('Host a room')).toBeChecked();
  await user.type(name(), 'Sam{Enter}');
  expect(onCreate).toHaveBeenCalledWith({ name: 'Sam' });
});

test('solo and create pass the trimmed name', async () => {
  const { user, onSolo, onCreate } = setup();
  await user.type(name(), '  Sam  ');
  await user.click(button('Start practice'));
  await user.click(choice('Host a room'));
  await user.click(button('Create room'));
  expect(onSolo).toHaveBeenCalledWith({ name: 'Sam' });
  expect(onCreate).toHaveBeenCalledWith({ name: 'Sam' });
});

test('own study material needs a name too, and says how to start', async () => {
  const { user, onStudy } = setup();
  await user.click(button('Use my own study material'));
  expect(onStudy).not.toHaveBeenCalled();
  expect(name()).toHaveFocus();
  expect(name()).toHaveAccessibleDescription('Enter your name first.');
  await user.type(name(), ' Sam ');
  await user.click(button('Use my own study material'));
  expect(onStudy).toHaveBeenLastCalledWith({ name: 'Sam', solo: true });
  await user.click(choice('Host a room'));
  await user.click(button('Use my own study material'));
  expect(onStudy).toHaveBeenLastCalledWith({ name: 'Sam', solo: false });
});

test('there is no upload offer when uploads are off', () => {
  setup({ onStudy: null });
  expect(screen.queryByRole('button', { name: 'Use my own study material' })).not.toBeInTheDocument();
});

test('a missing name is asked for and focused', async () => {
  const { user, onSolo, onJoin } = setup();
  await user.click(button('Start practice'));
  expect(onSolo).not.toHaveBeenCalled();
  expect(name()).toHaveFocus();
  expect(name()).toHaveAccessibleDescription('Enter your name first.');
  await toJoin(user);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await user.type(code(), 'abc');
  await user.click(button('Join room'));
  expect(onJoin).not.toHaveBeenCalled();
  expect(name()).toHaveFocus();
  expect(name()).toHaveAccessibleDescription('Enter your name first.');
});

test('join needs a code, upper-cases it and works with Enter', async () => {
  const { user, onJoin } = setup();
  await toJoin(user);
  await user.type(name(), 'Ana');
  await user.click(button('Join room'));
  expect(code()).toHaveFocus();
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the room code');
  expect(code()).toHaveAccessibleDescription('Enter the room code from your host.');
  await user.type(code(), 'k7m2qx{Enter}');
  expect(onJoin).toHaveBeenCalledWith({ name: 'Ana', code: 'K7M2QX' });
});

test('a join link fills the code and leads with joining, without taking focus', async () => {
  const { user, onJoin } = setup({ joinCode: 'k7m2qx', startJoining: true }, { strict: true });
  expect(document.body).toHaveFocus();
  expect(code()).toHaveValue('K7M2QX');
  expect(screen.getByText(/You have been invited to a room/)).toBeInTheDocument();
  expect(button('Join room')).toHaveClass('csr-btn-primary');
  expect(screen.queryByRole('button', { name: 'Start practice' })).not.toBeInTheDocument();
  await user.type(name(), 'Ana');
  await user.click(button('Join room'));
  expect(onJoin).toHaveBeenCalledWith({ name: 'Ana', code: 'K7M2QX' });
});

test('a code offered after the first render appears in the field', async () => {
  const { user, update } = setup();
  update({ joinCode: 'abcdef' });
  await toJoin(user);
  expect(code()).toHaveValue('ABCDEF');
  await user.clear(code());
  await user.type(code(), 'zz');
  update({ joinCode: '' });
  expect(code()).toHaveValue('ZZ');
  update({ joinCode: 'ghjkmn' });
  expect(code()).toHaveValue('GHJKMN');
});

test('opening the join view focuses the first empty field, and the name survives going back', async () => {
  const { user } = setup({}, { strict: true });
  await toJoin(user);
  expect(name()).toHaveFocus();
  await user.type(name(), 'Ana');
  await user.click(button('Back'));
  expect(choice('Practice solo')).toHaveFocus();
  expect(name()).toHaveValue('Ana');
  await toJoin(user);
  expect(code()).toHaveFocus();
  // Closing from the header leaves focus on the header button.
  await toJoin(user);
  expect(button('Join with code')).toHaveFocus();
});

test.each([
  [{ ready: false }, 'Connecting…'],
  [{ ready: false, restoring: true }, 'Restoring your room…'],
  [{ busy: 'create' }, ''],
])('the ways in are disabled while %o', async (props, status) => {
  const { user, onSolo } = setup(props);
  for (const label of ['Start practice', 'Use my own study material']) expect(button(label)).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent(status);
  await user.type(name(), 'Sam{Enter}');
  expect(onSolo).not.toHaveBeenCalled();
  await user.click(choice('Host a room'));
  expect(button('Create room')).toBeDisabled();
  await toJoin(user);
  expect(button('Join room')).toBeDisabled();
});

test('the busy action and the server error are shown', async () => {
  const error = { label: 'join', code: 'ROOM_FULL', message: 'This room is full.' };
  const { user, update } = setup({ busy: 'join', error, startJoining: true });
  expect(button('Join room')).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('This room is full.');
  update({ busy: 'create' });
  await toJoin(user);
  await user.click(choice('Host a room'));
  expect(button('Create room')).toHaveAttribute('aria-busy', 'true');
});

const styles = () => readFileSync(path.resolve(process.cwd(), 'client/src/core/core.css'), 'utf8').replace(/\r\n/g, '\n');

test('below 48rem the title shares the column, and so the left edge, of the form', () => {
  const { container } = setup();
  expect(container.querySelector('.csr-lobby-intro')).toContainElement(screen.getByRole('heading', { level: 1 }));
  const [narrow, wide] = styles().split('@media (min-width: 48rem)');
  const column = /\n {2}\.csr-lobby-intro, \.csr-lobby-panel \{([^}]*)\}/.exec(narrow)?.[1];
  expect(column).toContain('justify-self: center;');
  expect(column).toContain('width: 100%; max-width: calc(var(--rail) * 1.75);');
  // Beside the form the title column is as wide as the title, as before.
  expect(wide).toMatch(/\.csr-lobby-intro \{ width: auto; max-width: 100%; \}/);
});
