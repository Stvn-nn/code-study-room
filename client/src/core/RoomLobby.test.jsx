import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import RoomLobby from './RoomLobby.jsx';

function setup(props = {}) {
  const calls = { onSolo: vi.fn(), onCreate: vi.fn(), onJoin: vi.fn() };
  const view = render(<RoomLobby unitPicker={<p>units here</p>} joinCode="" ready restoring={false} busy={null} error={null} {...calls} {...props} />);
  return { user: userEvent.setup(), ...calls, ...view };
}
const name = () => screen.getByRole('textbox', { name: 'Your name' });
const code = () => screen.getByRole('textbox', { name: 'Room code' });
const button = (label) => screen.getByRole('button', { name: label });

test('leads with the question, the unit choice and the three ways in', () => {
  setup();
  expect(screen.getByRole('heading', { name: 'What are you practicing?' })).toBeInTheDocument();
  expect(screen.getByText('units here')).toBeInTheDocument();
  for (const label of ['Practice solo', 'Create a room', 'Join room']) expect(button(label)).toBeEnabled();
});

test('solo and create pass the trimmed name', async () => {
  const { user, onSolo, onCreate } = setup();
  await user.type(name(), '  Sam  ');
  await user.click(button('Practice solo'));
  await user.click(button('Create a room'));
  expect(onSolo).toHaveBeenCalledWith({ name: 'Sam' });
  expect(onCreate).toHaveBeenCalledWith({ name: 'Sam' });
});

test('a missing name is asked for and focused', async () => {
  const { user, onSolo, onJoin } = setup();
  await user.click(button('Practice solo'));
  expect(onSolo).not.toHaveBeenCalled();
  expect(name()).toHaveFocus();
  expect(name()).toHaveAccessibleDescription('Enter your name first.');
  await user.type(code(), 'abc');
  await user.click(button('Join room'));
  expect(onJoin).not.toHaveBeenCalled();
});

test('join needs a code, upper-cases it and works with Enter', async () => {
  const { user, onJoin } = setup();
  await user.type(name(), 'Ana');
  await user.click(button('Join room'));
  expect(code()).toHaveFocus();
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the room code');
  await user.type(code(), 'k7m2qx{Enter}');
  expect(onJoin).toHaveBeenCalledWith({ name: 'Ana', code: 'K7M2QX' });
});

test('a join link fills the code and leads with joining', async () => {
  const { user, onJoin } = setup({ joinCode: 'k7m2qx' });
  expect(code()).toHaveValue('K7M2QX');
  expect(button('Join room')).toHaveClass('csr-btn-primary');
  expect(button('Practice solo')).toHaveClass('csr-btn-secondary');
  await user.type(name(), 'Ana');
  await user.click(button('Join room'));
  expect(onJoin).toHaveBeenCalledWith({ name: 'Ana', code: 'K7M2QX' });
});

test.each([
  [{ ready: false }, 'Connecting…'],
  [{ ready: false, restoring: true }, 'Restoring your room…'],
  [{ busy: 'create' }, ''],
])('the ways in are disabled while %o', (props, status) => {
  setup(props);
  for (const label of ['Practice solo', 'Create a room', 'Join room']) expect(button(label)).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent(status);
});

test('the busy action and the server error are shown', () => {
  setup({ busy: 'join', error: { label: 'join', code: 'ROOM_FULL', message: 'This room is full.' } });
  expect(button('Join room')).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('This room is full.');
});
