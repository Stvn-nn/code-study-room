import { StrictMode, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import RoomSettings from './RoomSettings.jsx';

const dialog = () => screen.queryByRole('dialog', { name: 'Room settings' });
const press = (name) => userEvent.click(screen.getByRole('button', { name }));

function Harness({ onClosed, mounts, ...props }) {
  const [open, setOpen] = useState(false);
  const Child = () => {
    mounts?.();
    return <button type="button">A setting</button>;
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Difficulty &amp; room settings</button>
      <RoomSettings live {...props} open={open} onClose={() => { setOpen(false); onClosed?.(); }}>
        <Child />
      </RoomSettings>
    </>
  );
}
const openIt = async (props) => {
  render(<Harness {...props} />);
  await press('Difficulty & room settings');
  return dialog();
};

describe('RoomSettings', () => {
  test('renders nothing, and mounts no setting, while closed', () => {
    const mounts = vi.fn();
    render(<Harness mounts={mounts} />);
    expect(dialog()).toBeNull();
    expect(screen.queryByRole('button', { name: 'A setting' })).toBeNull();
    expect(mounts).not.toHaveBeenCalled();
  });

  test('is a named dialog with its settings, a live note, Close and Done', async () => {
    const open = await openIt();
    expect(open).toHaveClass('csr-dialog');
    expect(screen.getByRole('heading', { name: 'Room settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'A setting' }).closest('.csr-dialog-body')).not.toBeNull();
    expect(screen.getByText('Changes sync live').previousElementSibling).toHaveClass('csr-dot-active');
    expect(screen.getByRole('button', { name: 'Done' })).toHaveClass('csr-btn-primary');
    expect(screen.getByRole('button', { name: 'Close' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('says it is waiting while not live', async () => {
    await openIt({ live: false });
    expect(screen.queryByText('Changes sync live')).toBeNull();
    const note = screen.getByText('Waiting for the connection');
    expect(note.previousElementSibling).toHaveClass('csr-dot-stale');
  });

  test('shows a request error inside, outside the scrolling part', async () => {
    const open = await openIt({ error: { message: 'The session changed. Showing the latest question.' } });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The session changed.');
    expect(open).toContainElement(alert);
    expect(alert.closest('.csr-dialog-body')).toBeNull();
  });

  test.each(['Done', 'Close'])('%s closes it and returns focus to the opener', async (name) => {
    const onClosed = vi.fn();
    await openIt({ onClosed });
    await press(name);
    expect(onClosed).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
    expect(screen.getByRole('button', { name: 'Difficulty & room settings' })).toHaveFocus();
  });

  test('Escape closes it, and a click on the backdrop does not', async () => {
    const onClosed = vi.fn();
    const open = await openIt({ onClosed });
    fireEvent.click(open);
    expect(onClosed).not.toHaveBeenCalled();
    expect(open).toHaveAttribute('closedby', 'closerequest');
    act(() => { open.dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(dialog()).toBeNull();
    expect(screen.getByRole('button', { name: 'Difficulty & room settings' })).toHaveFocus();
  });

  test('stays open under strict mode when mounted already open', () => {
    const onClose = vi.fn();
    render(<StrictMode><RoomSettings open live onClose={onClose}>settings</RoomSettings></StrictMode>);
    expect(dialog()).toHaveAttribute('open');
    expect(onClose).not.toHaveBeenCalled();
  });
});
