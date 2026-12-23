import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { LANGUAGES, TRACE_LANGUAGE } from '@codestudy/shared';
import {
  differentRun, exercise, passedRun, round, session, submissionMeta, submissionStatus,
} from '../../../tests/fixtures/views.js';
import CodeWorkspace from './CodeWorkspace.jsx';
import * as kit from './monacoSetup.js';
import { createDraftArchive } from './draftArchive.js';

vi.mock('./monacoSetup.js', async () => {
  const { createFakeKit } = await import('./testing/fakeMonaco.js');
  return createFakeKit();
});

const PYTHON_STARTER = exercise().starters.Python;
const idle = { status: 'idle', result: null, stale: false };
const second = () => round({
  id: 'round-2', number: 2,
  exercise: exercise({ id: 'u4.practice', level: 'Practice', title: 'Sum up', prompt: 'Read n and print the total.' }),
});

beforeEach(() => {
  localStorage.clear();
  kit.reset();
});

async function setup(overrides = {}, { strict = false, ready = true } = {}) {
  const handlers = {
    onLanguageChange: vi.fn(), onClaimEditor: vi.fn(), onRun: vi.fn(), onEdit: vi.fn(), onSubmit: vi.fn(),
    onExpandedChange: vi.fn(),
  };
  const buffers = { current: null, unregistered: 0 };
  const registerBufferProvider = vi.fn((fn) => {
    buffers.current = fn;
    return () => {
      buffers.unregistered += 1;
      if (buffers.current === fn) buffers.current = null;
    };
  });
  let props = {
    roomId: 'room-1', participantId: 'p1', session: session(), language: 'Python', connection: { status: 'live' },
    holdsEditor: true, run: idle, submission: submissionStatus(), runnerConfigured: true, expanded: false,
    compareCount: 0, registerBufferProvider, feedback: <p>feedback slot</p>,
    compare: <button type="button">compare slot</button>, ...handlers, ...overrides,
  };
  const element = () => (strict ? <StrictMode><CodeWorkspace {...props} /></StrictMode> : <CodeWorkspace {...props} />);
  const view = render(element());
  if (ready) await waitFor(() => expect(kit.record.editors.some((e) => !e.disposed && e.model)).toBe(true));
  const update = (next) => {
    props = { ...props, ...next };
    view.rerender(element());
  };
  return { user: userEvent.setup(), update, buffers, ...handlers, ...view };
}

const editor = () => kit.record.editors.filter((e) => !e.disposed).at(-1);
const model = () => editor().getModel();
const type = (text) => act(() => model().setValue(text));
const button = (name) => screen.getByRole('button', { name });
const runStatus = () => screen.getByRole('status', { name: 'Run status' });
const submissionLine = () => screen.getByRole('status', { name: 'Submission status' });
const liveModels = () => kit.record.models.filter((m) => !m.disposed);
const openDrafts = (user) => user.click(button('Drafts and keys'));
const tabNamed = (name) => screen.getByRole('tab', { name });
const drawer = () => screen.queryByRole('region', { name: 'Output and feedback' });

describe('the editor', () => {
  test('shows a labeled loading state, then an editor named Code with the starter', async () => {
    await setup({}, { ready: false });
    expect(screen.getByText('Loading the code editor…')).toHaveAttribute('role', 'status');
    await waitFor(() => expect(editor()?.getModel()).toBeTruthy());
    expect(screen.queryByText('Loading the code editor…')).not.toBeInTheDocument();
    expect(editor().options).toMatchObject({ ariaLabel: 'Code', readOnly: false, theme: 'csr' });
    expect(model()).toMatchObject({ language: 'python', value: PYTHON_STARTER });
    expect(kit.record.themes.at(-1).name).toBe('csr');
    expect(screen.getByRole('region', { name: 'Code editor' })).toBeInTheDocument();
    expect(screen.getByText('feedback slot')).toBeInTheDocument();
  });

  test('typing saves a private draft and reports the edit; run and submit send the current text', async () => {
    const { user, onEdit, onRun, onSubmit } = await setup();
    await type('print(1)');
    expect(onEdit).toHaveBeenCalled();
    expect(Object.values(localStorage).some((v) => v.includes('print(1)'))).toBe(true);
    await user.click(button('Run'));
    expect(onRun).toHaveBeenCalledWith({ language: 'Python', source: 'print(1)' });
    await user.click(button('Submit'));
    expect(onSubmit).toHaveBeenCalledWith({ language: 'Python', source: 'print(1)' });
  });

  test('each language keeps its own text, with one model per draft', async () => {
    const { user, update, onLanguageChange, onEdit } = await setup();
    await type('python work');
    const python = model();
    const picker = screen.getByRole('combobox', { name: 'Language' });
    expect(within(picker).getAllByRole('option').map((o) => o.value)).toEqual(LANGUAGES);
    onEdit.mockClear();
    await user.selectOptions(picker, 'Java');
    expect(onLanguageChange).toHaveBeenCalledWith('Java');
    expect(onEdit).toHaveBeenCalled();
    update({ language: 'Java' });
    expect(model()).toMatchObject({ language: 'java' });
    expect(model().value).toContain('public class Main');
    await type('java work');
    update({ language: 'Python' });
    expect(model()).toBe(python);
    expect(model().value).toBe('python work');
    expect(liveModels()).toHaveLength(2);
  });

  test('a new round swaps the draft at once and releases the old models', async () => {
    const { update } = await setup();
    await type('first answer');
    const old = model();
    update({ session: session({ revision: 2, level: 'Practice', round: second() }) });
    expect(model().value).toBe(PYTHON_STARTER);
    expect(old.disposed).toBe(true);
    expect(old.listeners.size).toBe(0);
    expect(liveModels()).toHaveLength(1);
    expect(editor().focusCalls).toBe(0);
  });

  test('focus stays in the editor only when it was already there', async () => {
    const { update } = await setup();
    act(() => editor().focus());
    update({ session: session({ revision: 2, round: second() }) });
    expect(editor().hasTextFocus()).toBe(true);
    expect(editor().focusCalls).toBe(2);
  });

  test('a reload brings the draft back', async () => {
    const first = await setup();
    await type('kept after reload');
    first.unmount();
    await setup();
    expect(model().value).toBe('kept after reload');
  });

  test('unmounting disposes the editor, models, listeners and the buffer provider', async () => {
    const view = await setup();
    const current = editor();
    const created = liveModels();
    view.unmount();
    expect(current.disposed).toBe(true);
    for (const each of created) {
      expect(each.disposed).toBe(true);
      expect(each.listeners.size).toBe(0);
    }
    expect(view.buffers.current).toBeNull();
    expect(kit.focusListenerCount()).toBe(0);
  });

  test('StrictMode leaves one live editor, model and provider', async () => {
    const { buffers } = await setup({}, { strict: true });
    expect(kit.record.editors.filter((e) => !e.disposed)).toHaveLength(1);
    expect(liveModels()).toHaveLength(1);
    expect(kit.focusListenerCount()).toBe(1);
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: PYTHON_STARTER });
  });

  test('Tab can be made to move focus, and the choice is explained', async () => {
    const { user } = await setup();
    await openDrafts(user);
    expect(screen.getByText(/Tab indents your code/)).toBeInTheDocument();
    const toggle = button('Tab key moves focus');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(kit.tabMovesFocus()).toBe(true);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    // The same setting changed from the keyboard is reflected too.
    act(() => kit.setTabMovesFocus(false));
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  test('if the editor cannot start, a labeled text box takes over', async () => {
    kit.record.failCreate = true;
    const { user, onSubmit, buffers } = await setup({}, { ready: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('The code editor did not load');
    const box = screen.getByRole('textbox', { name: 'Code' });
    expect(box).toHaveValue(PYTHON_STARTER);
    await user.clear(box);
    await user.type(box, 'print(2)');
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: 'print(2)' });
    await user.click(button('Submit'));
    expect(onSubmit).toHaveBeenCalledWith({ language: 'Python', source: 'print(2)' });
    await openDrafts(user);
    expect(screen.getByText('No earlier drafts yet.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Tab key moves focus' })).not.toBeInTheDocument();
  });

  test('code past the room limit cannot be run or submitted', async () => {
    await setup();
    await type('x'.repeat(20_001));
    expect(button('Run')).toBeDisabled();
    expect(button('Submit')).toBeDisabled();
    expect(button('Submit')).toHaveAccessibleDescription(/longer than 20,000 characters/);
  });
});

describe('collecting the buffer', () => {
  test('returns the current text at once, including keystrokes not yet run', async () => {
    const { buffers } = await setup();
    await type('half-typed');
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: 'half-typed' });
  });

  test('returns the saved draft of an earlier question, or nothing for an unknown one', async () => {
    const { buffers, update } = await setup();
    await type('answer one');
    update({ session: session({ revision: 2, round: second() }) });
    await type('answer two');
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: 'answer one' });
    expect(buffers.current('round-2')).toEqual({ language: 'Python', source: 'answer two' });
    expect(buffers.current('round-9')).toBeNull();
  });

  test('an untouched starter counts as a buffer, also for an earlier question', async () => {
    const { buffers, update } = await setup();
    update({ session: session({ revision: 2, round: second() }) });
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: PYTHON_STARTER });
  });

  test('works before the editor has loaded', async () => {
    createDraftArchive().save(
      { roomId: 'room-1', participantId: 'p1', roundId: 'round-1', exerciseId: 'u4.foundation', language: 'Python' },
      { source: 'saved earlier', starter: PYTHON_STARTER, title: 'Count up', level: 'Foundation', unitTitle: 'Loops' },
    );
    kit.record.failCreate = true;
    const { buffers } = await setup({}, { ready: false });
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: 'saved earlier' });
  });
});

describe('earlier drafts', () => {
  async function withEarlier() {
    const view = await setup();
    await type('from the first question');
    view.update({ session: session({ revision: 2, round: second() }) });
    return view;
  }

  test('lists changed drafts only, and copies straight into an untouched starter', async () => {
    const { user } = await withEarlier();
    await openDrafts(user);
    const list = screen.getByRole('combobox', { name: 'Earlier drafts' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Loops · Foundation · Python']);
    await user.click(button('Copy into editor'));
    expect(model().value).toBe('from the first question');
    expect(screen.queryByRole('group', { name: 'Replace your code' })).not.toBeInTheDocument();
  });

  test('asks before replacing code the learner wrote', async () => {
    const { user } = await withEarlier();
    await type('my newer work');
    await openDrafts(user);
    await user.click(button('Copy into editor'));
    expect(model().value).toBe('my newer work');
    expect(button('Keep my code')).toHaveFocus();
    await user.click(button('Keep my code'));
    expect(model().value).toBe('my newer work');
    expect(button('Copy into editor')).toHaveFocus();
    await user.click(button('Copy into editor'));
    await user.click(button('Replace code'));
    expect(model().value).toBe('from the first question');
  });

  test('there is no list when nothing was changed', async () => {
    const { user, update } = await setup();
    update({ session: session({ revision: 2, round: second() }) });
    await openDrafts(user);
    expect(screen.queryByRole('combobox', { name: 'Earlier drafts' })).not.toBeInTheDocument();
    expect(button('Drafts and keys').textContent).toBe('Drafts and keys');
  });

  test('their number is shown on the button without changing its name', async () => {
    const { user } = await withEarlier();
    const opener = button('Drafts and keys');
    expect(opener.textContent).toBe('Drafts and keys · 1');
    expect(opener).toHaveAccessibleName('Drafts and keys');
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox', { name: 'Earlier drafts' })).not.toBeInTheDocument();
    await openDrafts(user);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    screen.getByRole('combobox', { name: 'Earlier drafts' }).focus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('combobox', { name: 'Earlier drafts' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe('editor lease', () => {
  test('a tab without the editor is read-only and can ask for it', async () => {
    const { user, onClaimEditor, update } = await setup({ holdsEditor: false });
    expect(editor().options.readOnly).toBe(true);
    expect(button('Submit')).toBeDisabled();
    expect(button('Run')).toBeDisabled();
    expect(localStorage).toHaveLength(0);
    await user.click(button('Edit in this tab'));
    expect(onClaimEditor).toHaveBeenCalled();
    update({ holdsEditor: true });
    expect(editor().options.readOnly).toBe(false);
    expect(button('Submit')).toBeEnabled();
  });

  test('shows what the other tab saves, without reporting it as an edit here', async () => {
    const { onEdit } = await setup({ holdsEditor: false });
    createDraftArchive().save(
      { roomId: 'room-1', participantId: 'p1', roundId: 'round-1', exerciseId: 'u4.foundation', language: 'Python' },
      { source: 'typed in the other tab', starter: PYTHON_STARTER, title: 'Count up', level: 'Foundation', unitTitle: 'Loops' },
    );
    act(() => { window.dispatchEvent(new StorageEvent('storage')); });
    expect(model().value).toBe('typed in the other tab');
    expect(onEdit).not.toHaveBeenCalled();
  });

  test('losing and regaining the editor keeps the latest saved text', async () => {
    const { update } = await setup();
    await type('before handoff');
    update({ holdsEditor: false });
    createDraftArchive().save(
      { roomId: 'room-1', participantId: 'p1', roundId: 'round-1', exerciseId: 'u4.foundation', language: 'Python' },
      { source: 'after handoff', starter: PYTHON_STARTER, title: 'Count up', level: 'Foundation', unitTitle: 'Loops' },
    );
    update({ holdsEditor: true });
    expect(model().value).toBe('after handoff');
  });
});

describe('storage trouble', () => {
  test('an unreadable draft stays announced while the learner types', async () => {
    const first = await setup();
    await type('work');
    first.unmount();
    localStorage.setItem(localStorage.key(0), '{broken');
    await setup({}, { strict: true });
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read');
    expect(model().value).toBe(PYTHON_STARTER);
    await type('fresh start');
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read');
  });

  test('a full storage says the changes are not saved, and keeps them for this tab', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const { buffers, update } = await setup();
    await type('unsaved');
    expect(screen.getByRole('alert')).toHaveTextContent('Copy your code before closing this tab');
    update({ session: session({ revision: 2, round: second() }) });
    expect(buffers.current('round-1')).toEqual({ language: 'Python', source: 'unsaved' });
    full.mockRestore();
  });
});

describe('running', () => {
  test('without a sandbox, Run explains itself and Submit still works', async () => {
    await setup({ runnerConfigured: false });
    expect(button('Run')).toBeDisabled();
    expect(button('Run')).toHaveAccessibleDescription(/Running code is not set up/);
    expect(button('Submit')).toBeEnabled();
  });

  test('a language the sandbox lacks explains itself', async () => {
    const languages = { ...exercise().languages, Python: { status: 'unavailable', note: 'This server cannot run this language yet.' } };
    await setup({ session: session({ round: round({ exercise: exercise({ languages }) }) }) });
    expect(button('Run')).toHaveAccessibleDescription('This server cannot run this language yet.');
    expect(screen.getByRole('option', { name: 'Python (cannot run here)' })).toBeInTheDocument();
  });

  test('waiting for the connection stops run and submit', async () => {
    await setup({ connection: { status: 'reconnecting' } });
    expect(button('Run')).toBeDisabled();
    expect(button('Submit')).toHaveAccessibleDescription(/saved in this browser/);
  });

  test('the status line follows the run, and checked evidence is left to the feedback panel', async () => {
    const { update } = await setup();
    expect(runStatus()).toHaveTextContent('Not run yet.');
    update({ run: { status: 'running', result: null, stale: false } });
    expect(runStatus()).toHaveTextContent('Running your code…');
    expect(button('Run')).toBeDisabled();
    update({ run: { status: 'done', result: differentRun(), stale: false } });
    expect(runStatus()).toHaveTextContent('One case produced a different result.');
    expect(screen.queryByText('Errors')).not.toBeInTheDocument();
    update({ run: { status: 'done', result: passedRun(), stale: true } });
    expect(runStatus()).toHaveTextContent('Your code has changed since this run.');
  });

  test('custom input opens and runs with that input', async () => {
    const { user, onRun } = await setup();
    expect(screen.queryByRole('textbox', { name: 'Input for your program' })).not.toBeInTheDocument();
    await user.click(button('Custom input'));
    expect(button('Custom input')).toHaveAttribute('aria-expanded', 'true');
    await user.type(screen.getByRole('textbox', { name: 'Input for your program' }), '5');
    await user.click(button('Run with this input'));
    expect(onRun).toHaveBeenCalledWith({ language: 'Python', source: PYTHON_STARTER, stdin: '5' });
  });

  test('says which language is loading, even if the learner switches meanwhile', async () => {
    const { user, update } = await setup();
    await user.click(button('Run'));
    update({ run: { status: 'running', result: null, stale: false, preparing: true } });
    expect(runStatus()).toHaveTextContent('Getting Python ready. The first time can take a moment.');
    expect(button('Run')).toBeDisabled();
    update({ language: 'JavaScript' });
    expect(runStatus()).toHaveTextContent('Getting Python ready.');
    update({ run: { status: 'running', result: null, stale: false } });
    expect(runStatus()).toHaveTextContent('Running your code…');
  });

  // FeedbackPanel shows the evidence, so showing it here too would print everything twice.
  test.each(['custom', 'unchecked'])('a %s run shows only its status line, never the evidence', async (kind) => {
    const { update } = await setup();
    const result = passedRun({
      kind, status: 'completed', attemptId: null, message: 'Your program finished.',
      evidence: { cases: [], stdout: 'printed text', stderr: 'error text', compilerOutput: 'compiler text' },
    });
    update({ run: { status: 'done', result, stale: false } });
    expect(runStatus()).toHaveTextContent('Your program finished.');
    expect(document.body).not.toHaveTextContent(/printed text|error text|compiler text/);
    update({ run: { status: 'done', result: { ...result, evidence: { cases: [] } }, stale: false } });
    expect(screen.queryByText('Your program printed nothing.')).not.toBeInTheDocument();
  });
});

describe('task kinds', () => {
  test('a tracing task takes a plain-text answer and needs no sandbox', async () => {
    const task = { kind: 'trace', instructions: 'What does this print?', snippet: { language: 'Python', source: 'print(2)' }, input: '7' };
    const { user, onRun } = await setup({ runnerConfigured: false, session: session({ round: round({ task }) }) });
    expect(tabNamed('answer.txt')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Language' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Custom input' })).not.toBeInTheDocument();
    expect(screen.getByText('Plain text. Write what the program prints.')).toBeInTheDocument();
    expect(model()).toMatchObject({ language: 'plaintext', value: '' });
    await type('2');
    await user.click(button('Run'));
    expect(onRun).toHaveBeenCalledWith({ language: TRACE_LANGUAGE, source: '2' });
  });

  test('a debugging task preloads the Python code, and other languages keep their starter', async () => {
    const task = { kind: 'debug', instructions: 'Repair the loop.', snippet: { language: 'Python', source: 'print(broken)' }, input: null };
    const { update } = await setup({ session: session({ round: round({ task }) }) });
    expect(model().value).toBe('print(broken)');
    update({ language: 'Java' });
    expect(model().value).toContain('public class Main');
  });
});

describe('workspace views', () => {
  test.each([
    ['Python', 'main.py'], ['JavaScript', 'main.js'], ['Java', 'Main.java'], ['C++', 'main.cpp'], ['C', 'main.c'], ['C#', 'Program.cs'],
  ])('names the file tab after %s', async (language, file) => {
    await setup({ language });
    const list = screen.getByRole('tablist', { name: 'Workspace views' });
    expect(within(list).getAllByRole('tab').map((t) => t.textContent.trim())).toEqual([file, 'Compare']);
    expect(tabNamed(file)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: file })).toBeVisible();
  });

  test('the compare tab counts classmates, and both panels stay mounted', async () => {
    const { user, update } = await setup({ compareCount: 2 });
    expect(screen.queryByRole('button', { name: 'compare slot' })).not.toBeInTheDocument();
    expect(screen.getByText('compare slot')).toBeInTheDocument();
    await user.click(tabNamed('Compare (2)'));
    expect(screen.getByRole('tabpanel', { name: 'Compare (2)' })).toBeVisible();
    expect(button('compare slot')).toBeInTheDocument();
    expect(screen.getByTestId('editor-host')).not.toBeVisible();
    update({ compareCount: 0 });
    expect(tabNamed('Compare')).toHaveAttribute('aria-selected', 'true');
  });

  test('the tabs follow the keyboard pattern', async () => {
    const { user } = await setup();
    const code = tabNamed('main.py');
    const compare = tabNamed('Compare');
    expect(code).toHaveAttribute('tabindex', '0');
    expect(compare).toHaveAttribute('tabindex', '-1');
    code.focus();
    for (const [key, chosen] of [
      ['{ArrowRight}', compare], ['{ArrowRight}', code], ['{ArrowLeft}', compare], ['{Home}', code], ['{End}', compare],
    ]) {
      await user.keyboard(key);
      expect(chosen).toHaveFocus();
      expect(chosen).toHaveAttribute('aria-selected', 'true');
      expect(chosen).toHaveAttribute('tabindex', '0');
      expect(document.getElementById(chosen.getAttribute('aria-controls'))).toBeVisible();
    }
    await user.tab();
    expect(compare).not.toHaveFocus();
  });

  test('a new question returns to the file tab and closes what was open, without losing focus', async () => {
    const { user, update } = await setup();
    await user.click(tabNamed('Compare'));
    await user.click(button('compare slot'));
    update({ session: session({ revision: 2, round: second() }) });
    expect(tabNamed('main.py')).toHaveAttribute('aria-selected', 'true');
    expect(tabNamed('main.py')).toHaveFocus();
    await user.click(button('Custom input'));
    screen.getByRole('textbox', { name: 'Input for your program' }).focus();
    update({ session: session({ revision: 3, round: round({ id: 'round-3', number: 3 }) }) });
    expect(drawer()).not.toBeInTheDocument();
    expect(button('Output')).toHaveFocus();
  });

  test('switching tabs, opening the drawer and widening never recreate the editor or its model', async () => {
    const { user, update, onExpandedChange } = await setup();
    await type('work in progress');
    const first = editor();
    const kept = model();
    const host = screen.getByTestId('editor-host');
    await user.click(tabNamed('Compare'));
    await user.click(tabNamed('main.py'));
    await user.click(button('Output'));
    await user.click(button('Custom input'));
    await openDrafts(user);
    await user.click(button('Wide editor'));
    expect(onExpandedChange).toHaveBeenLastCalledWith(true);
    update({ expanded: true });
    expect(button('Wide editor')).toHaveAttribute('aria-pressed', 'true');
    await user.click(button('Wide editor'));
    expect(onExpandedChange).toHaveBeenLastCalledWith(false);
    update({ expanded: false });
    expect(button('Wide editor')).toHaveAttribute('aria-pressed', 'false');
    expect(kit.record.editors).toHaveLength(1);
    expect(editor()).toBe(first);
    expect(editor().disposed).toBe(false);
    expect(model()).toBe(kept);
    expect(kept).toMatchObject({ value: 'work in progress', disposed: false });
    expect(kit.record.models).toHaveLength(1);
    expect(screen.getByTestId('editor-host')).toBe(host);
  });
});

describe('output and feedback', () => {
  test('nothing is open until asked for, and Output opens and closes it', async () => {
    const { user } = await setup();
    expect(drawer()).not.toBeInTheDocument();
    expect(screen.getByText('feedback slot')).not.toBeVisible();
    await user.click(button('Output'));
    expect(button('Output')).toHaveAttribute('aria-expanded', 'true');
    expect(within(drawer()).getByText('feedback slot')).toBeVisible();
    expect(within(drawer()).queryByRole('textbox', { name: 'Input for your program' })).not.toBeInTheDocument();
    await user.click(button('Output'));
    expect(drawer()).not.toBeInTheDocument();
    expect(button('Output')).toHaveAttribute('aria-expanded', 'false');
  });

  test('running opens it, the message is not repeated inside, and Escape returns to Output', async () => {
    const { user, update } = await setup();
    await user.click(button('Run'));
    expect(drawer()).toBeInTheDocument();
    update({ run: { status: 'done', result: differentRun(), stale: false } });
    expect(drawer()).not.toHaveTextContent('One case produced a different result.');
    await user.click(button('Custom input'));
    screen.getByRole('textbox', { name: 'Input for your program' }).focus();
    await user.keyboard('{Escape}');
    expect(drawer()).not.toBeInTheDocument();
    expect(button('Output')).toHaveFocus();
  });

  test('Custom input toggles its block, opening the drawer when needed', async () => {
    const { user } = await setup();
    await user.click(button('Custom input'));
    expect(within(drawer()).getByRole('textbox', { name: 'Input for your program' })).toBeInTheDocument();
    await user.click(button('Custom input'));
    expect(drawer()).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Input for your program' })).not.toBeInTheDocument();
    await user.click(button('Custom input'));
    await user.click(button('Output'));
    // Closed with the drawer, so the next press shows it again instead of hiding it.
    expect(button('Custom input')).toHaveAttribute('aria-expanded', 'false');
    await user.click(button('Custom input'));
    expect(within(drawer()).getByRole('textbox', { name: 'Input for your program' })).toBeInTheDocument();
  });

  test('the check mark is only for a passing run of the current code', async () => {
    const { update } = await setup();
    const mark = () => button('Output').getAttribute('data-outcome');
    const show = (run) => update({ run });
    expect(mark()).toBe('idle');
    show({ status: 'done', result: passedRun(), stale: false });
    expect(mark()).toBe('passed');
    expect(button('Output').querySelector('svg')).toHaveClass('text-success');
    show({ status: 'done', result: passedRun(), stale: true });
    expect(mark()).toBe('idle');
    show({ status: 'running', result: passedRun(), stale: false });
    expect(mark()).toBe('idle');
    for (const status of ['different', 'compile_error', 'runtime_error', 'timeout', 'output_limit', 'provider_error']) {
      show({ status: 'done', result: differentRun({ status }), stale: false });
      expect(mark()).toBe('attention');
    }
    show({ status: 'done', result: passedRun({ status: 'completed', kind: 'custom' }), stale: false });
    expect(mark()).toBe('idle');
    expect(button('Output').querySelector('svg')).not.toHaveClass('text-success');
  });

  test('the reason Run is blocked stays visible and described', async () => {
    const { user } = await setup({ runnerConfigured: false });
    expect(screen.getByText(/Running code is not set up/)).toBeVisible();
    await user.click(button('Custom input'));
    expect(button('Run with this input')).toBeDisabled();
    expect(button('Run with this input')).toHaveAccessibleDescription(/Running code is not set up/);
  });
});

test.each([
  [submissionStatus(), 'Not submitted yet.'],
  [submissionStatus({ mine: submissionMeta({ participantId: 'p1' }) }), 'Submitted in Python.'],
  [submissionStatus({ mine: submissionMeta({ participantId: 'p1', origin: 'collected' }) }), 'when the host collected'],
  [submissionStatus({ mine: submissionMeta({ participantId: 'p1', origin: 'late' }) }), 'Submitted late in Python.'],
  [submissionStatus({ participants: [{ participantId: 'p1', displayName: 'Sam', state: 'unavailable' }] }), 'was not received'],
  [submissionStatus({ collection: { id: 'c', roundId: 'round-1', startedAt: 1, deadlineAt: 2, status: 'collecting' } }), 'host is collecting'],
  [submissionStatus({ roundId: 'round-0', mine: submissionMeta() }), 'Not submitted yet.'],
  [null, 'Not submitted yet.'],
])('submission status %#', async (submission, text) => {
  await setup({ submission });
  expect(submissionLine()).toHaveTextContent(text);
  expect(submissionLine().textContent).not.toMatch(/score|rank|point/i);
  expect(button('Submit').disabled).toBe(Boolean(submission?.mine && submission.roundId === 'round-1'));
});
