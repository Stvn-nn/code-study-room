import { StrictMode, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import jsQR from 'jsqr';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { snapshot } from '../../../tests/fixtures/views.js';
import QrJoinModal from './QrJoinModal.jsx';

const room = snapshot().room;
const URL_ = room.joinUrl;

/** Paint the SVG's modules into pixels, so a real decoder reads what was drawn. */
function decode(svg, scale = 6) {
  const [, , side] = svg.getAttribute('viewBox').split(' ').map(Number);
  const width = side * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  const path = svg.querySelector('path').getAttribute('d');
  for (const [, x, y, run] of path.matchAll(/M(\d+) (\d+)h(\d+)v1H\d+z/g)) {
    for (let row = y * scale; row < (Number(y) + 1) * scale; row += 1) {
      for (let column = x * scale; column < (Number(x) + Number(run)) * scale; column += 1) {
        pixels.set([0, 0, 0], (row * width + column) * 4);
      }
    }
  }
  return jsQR(pixels, width, width)?.data;
}

const props = {
  joinUrl: URL_, code: room.code, codeExpiresAt: room.codeExpiresAt, loopbackOnly: false, onRotate: null,
};

function Harness(extra) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Invite</button>
      <QrJoinModal {...props} {...extra} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
const openModal = async (extra, options) => {
  render(<Harness {...extra} />, options);
  await userEvent.click(screen.getByRole('button', { name: 'Invite' }));
  return screen.getByRole('dialog', { name: 'Join this room' });
};

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const setClipboard = (value) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete navigator.clipboard;
});

describe('QrJoinModal', () => {
  test('renders nothing while closed', () => {
    render(<QrJoinModal {...props} open={false} onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  test('draws a QR code that decodes to the join URL', async () => {
    await openModal();
    const image = screen.getByRole('img', { name: `QR code for ${URL_}` });
    expect(decode(image)).toBe(URL_);
    expect(image.querySelector('path')).toHaveAttribute('fill', 'currentColor');
  });

  test('keeps a four module quiet zone in an integer view box', async () => {
    await openModal();
    const image = screen.getByRole('img');
    const [x, y, width, height] = image.getAttribute('viewBox').split(' ').map(Number);
    expect([x, y]).toEqual([0, 0]);
    expect(width).toBe(height);
    expect(Number.isInteger(width)).toBe(true);
    const starts = [...image.querySelector('path').getAttribute('d').matchAll(/M(\d+) (\d+)/g)];
    expect(Math.min(...starts.map((m) => Number(m[1])))).toBe(4);
    expect(Math.min(...starts.map((m) => Number(m[2])))).toBe(4);
    expect(Math.max(...starts.map((m) => Number(m[2])))).toBe(width - 5);
  });

  test('a long public address still decodes', async () => {
    const joinUrl = `https://study.department-of-computing.example.edu/classrooms/?join=${room.code}`;
    await openModal({ joinUrl });
    expect(decode(screen.getByRole('img'))).toBe(joinUrl);
  });

  test('shows the link, the code and the expiry time', async () => {
    await openModal();
    expect(screen.getByRole('textbox', { name: 'Join link' })).toHaveValue(URL_);
    expect(screen.getByRole('textbox', { name: 'Join link' })).toHaveAttribute('readonly');
    expect(screen.getByText(room.code)).toBeInTheDocument();
    expect(screen.getByText(/^Works until/)).toBeInTheDocument();
  });

  test('copies the link and says so', async () => {
    await openModal();
    const writeText = vi.fn().mockResolvedValue();
    setClipboard({ writeText });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })));
    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(screen.getByRole('status')).toHaveTextContent('Link copied.');
  });

  test.each([
    ['missing', undefined],
    ['refused', { writeText: () => Promise.reject(new Error('denied')) }],
  ])('selects the link for manual copying when the clipboard is %s', async (_, clipboard) => {
    await openModal();
    setClipboard(clipboard);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })));
    const field = screen.getByRole('textbox', { name: 'Join link' });
    expect(field).toHaveFocus();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, URL_.length]);
    expect(screen.getByRole('status')).toHaveTextContent('did not allow copying');
  });

  test('warns when the address only works on this computer', async () => {
    await openModal({ loopbackOnly: true });
    expect(screen.getByText(/only works on this computer/)).toBeInTheDocument();
  });

  test('offers a new code only to someone who can rotate it', async () => {
    const onRotate = vi.fn();
    await openModal({ onRotate });
    await userEvent.click(screen.getByRole('button', { name: 'New code' }));
    expect(onRotate).toHaveBeenCalledOnce();
  });

  test('has no new code button for participants', async () => {
    await openModal();
    expect(screen.queryByRole('button', { name: 'New code' })).toBeNull();
  });

  test('Close returns focus to the opener', async () => {
    await openModal();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Invite' })).toHaveFocus();
  });

  test('Escape closes and returns focus', async () => {
    const dialog = await openModal();
    act(() => { dialog.dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Invite' })).toHaveFocus();
  });

  test('follows a close made by the browser', async () => {
    const dialog = await openModal();
    act(() => { dialog.close(); });
    expect(screen.queryByRole('img')).toBeNull();
  });

  test('stays open under strict mode when mounted already open', () => {
    const onClose = vi.fn();
    render(<StrictMode><QrJoinModal {...props} open onClose={onClose} /></StrictMode>);
    expect(screen.getByRole('dialog', { name: 'Join this room' })).toHaveAttribute('open');
    expect(onClose).not.toHaveBeenCalled();
  });
});
