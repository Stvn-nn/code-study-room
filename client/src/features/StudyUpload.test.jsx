import { useRef, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { material, materialItem } from '../../../tests/fixtures/views.js';
import StudyUpload from './StudyUpload.jsx';

const empty = { status: 'ready', uploads: [], materials: [], packs: [], error: null };
const file = (name, size) => {
  const made = new File(['x'], name, { type: 'text/plain' });
  if (size) Object.defineProperty(made, 'size', { value: size });
  return made;
};

function show({ state = {}, uploads = { enabled: true, ocr: false }, ...handlers } = {}) {
  const calls = {
    onAddFiles: vi.fn(), onPaste: vi.fn().mockResolvedValue(), onRetry: vi.fn(), onDelete: vi.fn(),
    onClear: vi.fn(), onClose: vi.fn(), ...handlers,
  };
  const view = render(
    <StudyUpload open uploads={uploads} state={{ ...empty, ...state }} {...calls}><p>review area</p></StudyUpload>,
  );
  return { ...view, ...calls };
}
const sources = () => within(screen.getByRole('list', { name: 'Sources' })).queryAllByRole('listitem');
const input = () => screen.getByLabelText('Add files');

describe('StudyUpload', () => {
  test('is a named dialog with a privacy line, an OCR notice and its review area', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Custom study' });
    expect(dialog).toHaveTextContent('Only you see your sources.');
    expect(dialog).toHaveTextContent('cannot read text in photos or scanned pages');
    expect(dialog).toHaveTextContent('Nothing added yet.');
    expect(dialog).toHaveTextContent('review area');
  });

  test('leaves out the OCR notice when the server can read images', () => {
    show({ uploads: { enabled: true, ocr: true } });
    expect(screen.queryByText(/cannot read text in photos/)).toBeNull();
  });

  test('says when uploads are turned off', () => {
    show({ uploads: { enabled: false, ocr: false } });
    expect(screen.getByText('Uploads are turned off on this server.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Add files')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Paste text or code' })).toBeNull();
    expect(screen.queryByText('review area')).toBeNull();
  });

  test('takes several files from the picker, which the keyboard can reach', async () => {
    const { onAddFiles } = show();
    expect(input()).toHaveAttribute('multiple');
    input().focus();
    expect(input()).toHaveFocus();
    await userEvent.upload(input(), [file('a.txt'), file('b.py')]);
    expect(onAddFiles.mock.calls[0][0].map((f) => f.name)).toEqual(['a.txt', 'b.py']);
  });

  test('takes dropped files', async () => {
    const { onAddFiles } = show();
    const target = screen.getByTestId('drop-target');
    fireEvent.dragOver(target);
    expect(target).toHaveAttribute('data-over', 'true');
    await act(async () => fireEvent.drop(target, { dataTransfer: { files: [file('drop.md')] } }));
    expect(target).toHaveAttribute('data-over', 'false');
    expect(onAddFiles).toHaveBeenCalledOnce();
    expect(onAddFiles.mock.calls[0][0][0].name).toBe('drop.md');
  });

  test('a file dropped beside the target stays out of the browser, and dragged text is left alone', () => {
    const { onAddFiles } = show();
    const dialog = screen.getByRole('dialog');
    expect(fireEvent.drop(dialog, { dataTransfer: { types: ['Files'], files: [file('stray.txt')] } })).toBe(false);
    expect(fireEvent.drop(dialog, { dataTransfer: { types: ['text/plain'] } })).toBe(true);
    expect(onAddFiles).not.toHaveBeenCalled();
  });

  test('refuses more than eight files at once', async () => {
    const { onAddFiles } = show();
    await userEvent.upload(input(), Array.from({ length: 9 }, (_, i) => file(`${i}.txt`)));
    expect(onAddFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose up to 8 files at a time.');
  });

  test('skips an oversized file and sends the rest', async () => {
    const { onAddFiles } = show();
    await userEvent.upload(input(), [file('big.pdf', 9 * 1024 * 1024), file('ok.txt')]);
    expect(onAddFiles.mock.calls[0][0].map((f) => f.name)).toEqual(['ok.txt']);
    expect(await screen.findByRole('alert')).toHaveTextContent('big.pdf is over 8 MB and was not added.');
  });

  test('adds pasted text and then empties the box', async () => {
    const { onPaste } = show();
    const box = screen.getByRole('textbox', { name: 'Paste text or code' });
    await userEvent.type(box, 'def total(values):');
    await userEvent.click(screen.getByRole('button', { name: 'Add text' }));
    expect(onPaste).toHaveBeenCalledWith('def total(values):');
    expect(box).toHaveValue('');
  });

  test('keeps the pasted text when sending fails', async () => {
    show({ onPaste: vi.fn().mockRejectedValue({ message: 'This file could not be read.' }) });
    const box = screen.getByRole('textbox', { name: 'Paste text or code' });
    await userEvent.type(box, 'notes');
    await userEvent.click(screen.getByRole('button', { name: 'Add text' }));
    expect(box).toHaveValue('notes');
    expect(screen.getByRole('alert')).toHaveTextContent('This file could not be read.');
  });

  test('does not send an empty paste', async () => {
    const { onPaste } = show();
    await userEvent.click(screen.getByRole('button', { name: 'Add text' }));
    expect(onPaste).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('paste something first');
  });

  test('shows progress and errors per file, with retry and delete', async () => {
    const { onRetry, onDelete } = show({
      state: {
        uploads: [
          { id: 'u1', name: 'one.txt', status: 'waiting', error: null },
          { id: 'u2', name: 'two.txt', status: 'sending', error: null },
          { id: 'u3', name: 'three.txt', status: 'failed', error: 'That is larger than this room accepts.' },
        ],
        materials: [
          material({ id: 'm1', name: 'queued.pdf', status: 'queued', items: [] }),
          material({ id: 'm2', name: 'reading.pdf', status: 'reading', items: [] }),
          material({ id: 'm3', name: 'broken.pdf', status: 'failed', error: 'This file could not be read.', items: [] }),
          material({ id: 'm4', name: 'done.txt', pages: [{ number: 2, hasImage: true, warning: 'Text may be incomplete.' }] }),
        ],
      },
    });
    const [waiting, sending, failed, queued, reading, broken, done] = sources();
    expect(waiting).toHaveTextContent('Waiting to send');
    expect(sending).toHaveTextContent('Sending…');
    expect(failed).toHaveTextContent('That is larger than this room accepts.');
    expect(queued).toHaveTextContent('Waiting to be read');
    expect(reading).toHaveTextContent('Reading…');
    expect(broken).toHaveTextContent('This file could not be read.');
    expect(done).toHaveTextContent('1 question found');
    expect(done).toHaveTextContent('Page 2: Text may be incomplete.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry three.txt' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retry broken.pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete done.txt' }));
    expect(onRetry.mock.calls).toEqual([['u3'], ['m3']]);
    expect(onDelete).toHaveBeenCalledWith('m4');
    expect(within(waiting).queryByRole('button')).toBeNull();
  });

  test('counts questions by status', () => {
    const items = [
      materialItem({ id: 'a', status: 'ready' }), materialItem({ id: 'b', status: 'ready' }),
      materialItem({ id: 'c' }), materialItem({ id: 'd', status: 'unavailable' }),
      materialItem({ id: 'e', excluded: true }),
    ];
    show({ state: { materials: [material({ items })] } });
    expect(screen.getByRole('status', { name: 'Question counts' }))
      .toHaveTextContent('Ready: 2 · Needs review: 1 · Unavailable: 1 · Excluded: 1');
  });

  test('clears every private source', async () => {
    const { onClear } = show({ state: { materials: [material()] } });
    await userEvent.click(screen.getByRole('button', { name: 'Clear private sources' }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  test('shows loading and store errors', () => {
    show({ state: { status: 'loading', error: { message: 'Something went wrong on our side. Try again.' } } });
    expect(screen.getByText('Loading your sources…')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on our side.');
  });

  test('returns focus to the fallback when its opener is gone', async () => {
    function Harness() {
      const [view, setView] = useState('closed');
      const settings = useRef(null);
      return (
        <>
          <button ref={settings} type="button" onClick={() => setView('menu')}>Room settings</button>
          {view === 'menu' && <button type="button" onClick={() => setView('upload')}>Custom study</button>}
          <StudyUpload
            open={view === 'upload'} uploads={{ enabled: true, ocr: false }} state={empty} fallbackRef={settings}
            onClose={() => setView('closed')}
            onAddFiles={() => {}} onPaste={() => {}} onRetry={() => {}} onDelete={() => {}} onClear={() => {}}
          />
        </>
      );
    }
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Room settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Custom study' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Room settings' })).toHaveFocus();
  });

  test('keeps its title and Close outside the scrolling part, and offers to clear only when there is something', () => {
    const { unmount } = show();
    expect(screen.getByRole('button', { name: 'Close' }).closest('.csr-dialog-head')).not.toBeNull();
    expect(screen.getByRole('textbox', { name: 'Paste text or code' }).closest('.csr-dialog-body')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear private sources' })).toBeNull();
    unmount();
    show({ state: { materials: [material()] } });
    expect(screen.getByRole('button', { name: 'Clear private sources' }).closest('.csr-dialog-foot')).not.toBeNull();
  });

  test('Close returns focus to the opener', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Custom study</button>
          <StudyUpload
            open={open} uploads={{ enabled: true, ocr: false }} state={empty} onClose={() => setOpen(false)}
            onAddFiles={() => {}} onPaste={() => {}} onRetry={() => {}} onDelete={() => {}} onClear={() => {}}
          />
        </>
      );
    }
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Custom study' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Custom study' })).toHaveFocus();
  });
});
