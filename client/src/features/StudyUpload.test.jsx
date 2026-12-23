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

function show({ state = {}, uploads = { enabled: true }, ...handlers } = {}) {
  const calls = {
    onAddFiles: vi.fn(), onPaste: vi.fn().mockResolvedValue(), onRetry: vi.fn(), onDelete: vi.fn(),
    onClear: vi.fn(), onClose: vi.fn(), ...handlers,
  };
  const view = render(
    <StudyUpload open uploads={uploads} language="Java" state={{ ...empty, ...state }} {...calls}><p>review area</p></StudyUpload>,
  );
  return { ...view, ...calls };
}
const sources = () => within(screen.getByRole('list', { name: 'Sources' })).queryAllByRole('listitem');
const input = () => screen.getByLabelText('Add files');

describe('StudyUpload', () => {
  test('is a named dialog with a privacy line, the kinds of files and its review area', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Custom study' });
    expect(dialog).toHaveTextContent('Only you see your sources.');
    expect(dialog).toHaveTextContent('Files are read in this browser.');
    expect(input()).toHaveAccessibleDescription(/PDF, photo, Word, PowerPoint, text or almost any code file/);
    for (const type of ['.pdf', '.docx', '.pptx', '.jpg', '.txt', '.md', '.py', '.java', '.lua']) expect(input().accept.split(',')).toContain(type);
    expect(dialog).toHaveTextContent('Nothing added yet.');
    expect(dialog).toHaveTextContent('review area');
  });

  test('says when uploads are turned off', () => {
    show({ uploads: { enabled: false } });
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

  test('code that nobody can type here asks for a language first, and the other files wait with it', async () => {
    const { onAddFiles } = show();
    await userEvent.upload(input(), [file('a.txt'), file('sort.lua')]);
    expect(onAddFiles).not.toHaveBeenCalled();
    const question = within(screen.getByRole('dialog', { name: 'Choose a language' }));
    expect(question.getByText(/sort\.lua is written in Lua/)).toBeInTheDocument();
    expect(question.getByRole('radio', { name: 'Java' })).toBeChecked();
    await userEvent.click(question.getByRole('radio', { name: 'Go' }));
    await userEvent.click(question.getByRole('button', { name: 'Use Go' }));
    expect(onAddFiles).toHaveBeenCalledOnce();
    expect(onAddFiles.mock.calls[0][0].map((f) => f.name)).toEqual(['a.txt', 'sort.lua']);
    expect(onAddFiles.mock.calls[0][1]).toEqual({ language: 'Go' });
    expect(screen.queryByRole('dialog', { name: 'Choose a language' })).toBeNull();
  });

  test.each(['Leave it out', 'Close'])('"%s" keeps that code out, says so, and still adds the rest', async (name) => {
    const { onAddFiles, onClose } = show();
    await userEvent.upload(input(), [file('sort.lua'), file('a.txt'), file('big.pdf', 9 * 1024 * 1024)]);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Choose a language' })).getByRole('button', { name }));
    expect(onAddFiles.mock.calls[0][0].map((f) => f.name)).toEqual(['a.txt']);
    expect(await screen.findByRole('alert')).toHaveTextContent('big.pdf is over 8 MB and was not added. sort.lua was not added.');
    expect(onClose).not.toHaveBeenCalled();
  });

  test('code in a language of the app is added without a question', async () => {
    const { onAddFiles } = show();
    await userEvent.upload(input(), [file('a.py'), file('Main.java'), file('main.rs')]);
    expect(onAddFiles).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Choose a language' })).toBeNull();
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
          { id: 'u4', name: 'four.pdf', status: 'reading', error: null },
        ],
        materials: [
          material({ id: 'm1', name: 'blank.txt', items: [] }),
          material({ id: 'm4', name: 'done.txt', pages: [{ number: 2, hasImage: true, warning: 'Text may be incomplete.' }] }),
        ],
      },
    });
    const [waiting, sending, failed, reading, blank, done] = sources();
    expect(waiting).toHaveTextContent('Waiting to be read');
    expect(sending).toHaveTextContent('Adding…');
    expect(failed).toHaveTextContent('That is larger than this room accepts.');
    expect(reading).toHaveTextContent('Reading…');
    expect(blank).toHaveTextContent('No questions found');
    expect(done).toHaveTextContent('1 question found');
    expect(done).toHaveTextContent('Page 2: Text may be incomplete.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry three.txt' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete four.pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete done.txt' }));
    expect(onRetry.mock.calls).toEqual([['u3']]);
    expect(onDelete.mock.calls).toEqual([['u4'], ['m4']]);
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
            open={view === 'upload'} uploads={{ enabled: true }} state={empty} fallbackRef={settings}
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
            open={open} uploads={{ enabled: true }} state={empty} onClose={() => setOpen(false)}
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
