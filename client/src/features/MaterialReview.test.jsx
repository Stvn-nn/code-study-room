import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { catalog, material, materialItem, pack } from '../../../tests/fixtures/views.js';
import MaterialReview from './MaterialReview.jsx';

const ai = { review: true, generate: true };
const noAi = { review: false, generate: false };

/** A stand-in for the materials store: applies patches the way the server replies would. */
function Harness({ items = [materialItem()], packs = [], handlers = {}, pages, show = true, ...props }) {
  const [state, setState] = useState(() => ({
    status: 'ready', uploads: [], packs, error: null,
    materials: [material({ items, ...(pages ? { pages } : {}) })],
  }));
  const patchItem = (id, patch) => setState((s) => ({
    ...s,
    materials: s.materials.map((m) => ({
      ...m,
      items: m.items.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, ...patch };
        if (patch.decision === 'accepted') next.working = item.suggestion.text;
        if (patch.restore) return { ...item, working: item.original, decision: 'pending' };
        return next;
      }),
    })),
  }));
  const patchPack = (id, patch) => setState((s) => ({
    ...s,
    packs: s.packs.map((p) => (p.id !== id ? p : {
      ...p, title: patch.title ?? p.title,
      variants: p.variants.map((v) => {
        const change = patch.variants?.find((c) => c.level === v.level);
        return change ? { ...v, ...change, checks: 'none', provenance: 'host-reviewed' } : v;
      }),
    })),
  }));
  const call = (name, apply) => async (...args) => {
    handlers[name]?.(...args);
    apply?.(...args);
    return {};
  };
  return show && (
    <MaterialReview
      state={state} catalog={catalog()} ai={noAi} busy={false} error={null}
      pageImageUrl={(materialId, page) => `/api/pages/${materialId}/${page}`}
      onPatchItem={call('patchItem', patchItem)} onReparseItem={call('reparseItem')} onReviewItem={call('reviewItem')}
      onPrepare={call('prepare')} onPatchPack={call('patchPack', patchPack)} onRegenerate={call('regenerate')}
      onPublish={call('publish')} {...props}
    />
  );
}

const spy = () => ({
  patchItem: vi.fn(), reparseItem: vi.fn(), reviewItem: vi.fn(), prepare: vi.fn(), patchPack: vi.fn(),
  regenerate: vi.fn(), publish: vi.fn(),
});
const button = (name) => screen.getByRole('button', { name });
const press = async (name) => act(async () => { await userEvent.click(button(name)); });
const questionText = () => screen.getByRole('textbox', { name: 'Question text' });
const review = () => screen.getByRole('region', { name: 'Review question' });

afterEach(() => vi.useRealTimers());

describe('MaterialReview list and source', () => {
  test('has an empty state', () => {
    render(<MaterialReview state={{ materials: [], packs: [] }} catalog={catalog()} ai={noAi} />);
    expect(screen.getByText('Add a file or paste text to see its questions here.')).toBeInTheDocument();
  });

  test('lists extracted questions with status in words and switches between them', async () => {
    render(<Harness items={[materialItem(), materialItem({ id: 'item-2', status: 'ready', working: '2. Reverse a list.', original: '2. Reverse a list.', reasons: [], suggestion: null })]} />);
    const rows = within(screen.getByRole('list', { name: 'Extracted questions' })).getAllByRole('button');
    expect(rows[0]).toHaveTextContent('Needs review');
    expect(rows[0]).toHaveAttribute('aria-pressed', 'true');
    expect(rows[1]).toHaveTextContent('Ready');
    await userEvent.click(rows[1]);
    expect(rows[1]).toHaveAttribute('aria-pressed', 'true');
    expect(questionText()).toHaveValue('2. Reverse a list.');
  });

  test('shows reasons, the page image beside the original text, and keeps indentation', () => {
    render(<Harness pages={[{ number: 1, hasImage: true, warning: '' }]} />);
    expect(within(screen.getByRole('list', { name: 'Reasons' })).getByText('A Python line may be missing a colon.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Page 1 of notes.txt' })).toHaveAttribute('src', '/api/pages/mat-1/1');
    expect(screen.getByRole('group', { name: 'Original text' }).textContent).toContain('\n    return 0');
    expect(questionText().value).toContain('\n    return 0');
  });

  test('marks what a suggestion changes with words and symbols, not color alone', () => {
    render(<Harness />);
    const diff = screen.getByRole('group', { name: 'Suggested change' });
    const added = diff.querySelector('.csr-diff-add');
    const removed = diff.querySelector('.csr-diff-remove');
    expect(added).toHaveTextContent('+Added: def total(values):');
    expect(removed).toHaveTextContent('−Removed: def total(values)');
    expect(diff.querySelectorAll('.csr-diff-add')).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Review question' })).toHaveTextContent('Adds the missing colon.');
  });

  test('never offers a likely answer key as a question to share', async () => {
    const text = '1. Sum a list.\nSolution: return sum(values)';
    render(<Harness items={[materialItem({ working: text, original: text, suggestion: null, reasons: ['Possible solution. Remove it before sharing.'] })]} />);
    expect(screen.getByRole('list', { name: 'Extracted questions' })).not.toHaveTextContent('sum(values)');
    expect(screen.getByRole('list', { name: 'Extracted questions' })).toHaveTextContent('Possible answer key');
    expect(review()).toHaveTextContent('This text may contain a solution');
    expect(screen.getByRole('group', { name: 'Original text', hidden: true }).closest('details')).not.toHaveAttribute('open');
    expect(button('Prepare four levels')).toBeDisabled();
    expect(button('Prepare four levels')).toHaveAccessibleDescription('Remove the answer from the question text first.');
    await userEvent.clear(questionText());
    await userEvent.type(questionText(), '1. Sum a list.');
    expect(button('Prepare four levels')).toBeEnabled();
  });
});

describe('MaterialReview editing', () => {
  test('saves typed text after a short pause and keeps it across re-renders', async () => {
    vi.useFakeTimers();
    const patchItem = vi.fn();
    const view = render(<Harness handlers={{ patchItem }} />);
    fireEvent.change(questionText(), { target: { value: 'def f():\n    pass' } });
    view.rerender(<Harness handlers={{ patchItem }} busy />);
    expect(questionText()).toHaveValue('def f():\n    pass');
    expect(patchItem).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(patchItem).toHaveBeenCalledExactlyOnceWith('item-1', { working: 'def f():\n    pass' });
    expect(questionText()).toHaveValue('def f():\n    pass');
  });

  test('saves on blur', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} />);
    const box = screen.getByRole('textbox', { name: 'Restrictions' });
    await userEvent.clear(box);
    await userEvent.type(box, 'No built-ins.');
    expect(handlers.patchItem).not.toHaveBeenCalled();
    await act(async () => { await userEvent.tab(); });
    expect(handlers.patchItem).toHaveBeenCalledExactlyOnceWith('item-1', { restrictions: 'No built-ins.' });
  });

  test('keeps the text when saving fails', async () => {
    render(<Harness onPatchItem={async () => null} />);
    await userEvent.type(questionText(), ' more');
    await act(async () => { await userEvent.tab(); });
    expect(questionText().value).toMatch(/ more$/);
  });

  test('flushes what was typed when the dialog closes', async () => {
    const patchItem = vi.fn();
    const view = render(<Harness handlers={{ patchItem }} />);
    await userEvent.type(questionText(), '!');
    view.rerender(<Harness handlers={{ patchItem }} show={false} />);
    expect(patchItem).toHaveBeenCalledOnce();
    expect(patchItem.mock.calls[0][1].working).toMatch(/!$/);
  });

  test('accept, restore and reject send their own patches and show the server text', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} />);
    await press('Accept suggestion');
    expect(handlers.patchItem).toHaveBeenLastCalledWith('item-1', { decision: 'accepted' });
    expect(questionText().value).toContain('def total(values):');
    expect(review()).toHaveTextContent('You accepted the suggested change.');
    await press('Restore original');
    expect(handlers.patchItem).toHaveBeenLastCalledWith('item-1', { restore: true });
    expect(questionText().value).toContain('def total(values)\n');
    await press('Reject suggestion');
    expect(handlers.patchItem).toHaveBeenLastCalledWith('item-1', { decision: 'rejected' });
    expect(review()).toHaveTextContent('You rejected the suggested change.');
  });

  test('exclude blocks preparing and can be undone', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} />);
    await press('Exclude');
    expect(handlers.patchItem).toHaveBeenLastCalledWith('item-1', { excluded: true });
    expect(button('Prepare four levels')).toBeDisabled();
    await press('Include again');
    expect(button('Prepare four levels')).toBeEnabled();
  });

  test('restoring waits for a save that is still on its way', async () => {
    const calls = [];
    let finish;
    const onPatchItem = (id, patch) => {
      calls.push(Object.keys(patch)[0]);
      return patch.working === undefined ? Promise.resolve({}) : new Promise((resolve) => { finish = resolve; });
    };
    render(<Harness onPatchItem={onPatchItem} />);
    await userEvent.type(questionText(), ' more');
    await press('Restore original');
    expect(calls).toEqual(['working']);
    await act(async () => { finish({}); });
    expect(calls).toEqual(['working', 'restore']);
  });

  test('reads a question again from its pages', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} />);
    await press('Read again');
    expect(handlers.reparseItem).toHaveBeenCalledWith('item-1');
  });

  test('changes concept, source level and language at once', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Concept' }), 'u17');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Source level' }), 'Application');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Source language' }), '');
    expect(handlers.patchItem.mock.calls).toEqual([
      ['item-1', { unitId: 'u17' }], ['item-1', { level: 'Application' }], ['item-1', { language: null }],
    ]);
  });
});

describe('MaterialReview consent and preparation', () => {
  test('AI review needs explicit consent that names what is sent', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} ai={ai} pages={[{ number: 1, hasImage: true, warning: '' }]} />);
    expect(button('Check with AI')).toBeDisabled();
    const consent = screen.getByRole('checkbox', { name: /text and page image to the external AI service/ });
    await userEvent.click(consent);
    await press('Check with AI');
    expect(handlers.reviewItem).toHaveBeenCalledWith('item-1', { consent: true, language: 'Python' });
    expect(consent).not.toBeChecked();
    expect(button('Check with AI')).toBeDisabled();
  });

  test('offers no AI controls when the server has none', () => {
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Check with AI' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Use AI to write variations' })).toBeNull();
  });

  test('explains the three practice types and prepares without AI by default', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} />);
    for (const name of ['Hybrid:', 'Preserve:', 'Recreate:']) expect(review()).toHaveTextContent(name);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Practice type' }), 'Recreate');
    await press('Prepare four levels');
    expect(handlers.prepare).toHaveBeenCalledWith('item-1', { kind: 'Recreate', useAi: false, consent: false, language: 'Python' });
  });

  test('AI variations wait for consent', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} ai={ai} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Use AI to write variations' }));
    expect(button('Prepare four levels')).toBeDisabled();
    expect(button('Prepare four levels')).toHaveAccessibleDescription('Confirm what is sent to the AI service first.');
    await userEvent.click(screen.getByRole('checkbox', { name: /question’s text, restrictions/ }));
    await press('Prepare four levels');
    expect(handlers.prepare).toHaveBeenCalledWith('item-1', { kind: 'Hybrid', useAi: true, consent: true, language: 'Python' });
  });

  test('a reason that only mentions checking a solution is not treated as an answer key', () => {
    render(<Harness items={[materialItem({ reasons: ['No solution could be checked automatically.'] })]} />);
    expect(review()).not.toHaveTextContent('Possible answer key');
    expect(button('Prepare four levels')).toBeEnabled();
  });

  test.each([
    [{ status: 'unavailable' }, 'This question cannot be used. See the reasons above.'],
    [{ unitId: null }, 'Choose a concept first.'],
  ])('cannot prepare %o', (override, reason) => {
    render(<Harness items={[materialItem(override)]} />);
    expect(button('Prepare four levels')).toBeDisabled();
    expect(button('Prepare four levels')).toHaveAccessibleDescription(reason);
  });

  test('places a request error where the action was', () => {
    render(<Harness error={{ label: 'material', message: 'Give it a moment, then try again.' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Give it a moment');
  });
});

describe('MaterialReview four levels', () => {
  const reviewBox = () => screen.getByRole('checkbox', { name: 'I reviewed all four questions' });

  test('shows each variant with provenance and check labels', () => {
    render(<Harness packs={[pack()]} />);
    for (const level of ['Foundation', 'Practice', 'Application', 'Challenge']) {
      expect(screen.getByRole('textbox', { name: `Question for ${level}` })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: `Hint for ${level}` })).toBeInTheDocument();
    }
    expect(review()).toHaveTextContent('Your question, corrected · Practice only');
    expect(review()).toHaveTextContent('From the course · Checked automatically');
  });

  test('sharing needs the review tick, and says why until then', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} packs={[pack()]} />);
    expect(button('Share with room')).toBeDisabled();
    expect(button('Share with room')).toHaveAccessibleDescription(/Tick .I reviewed all four questions/);
    await userEvent.click(reviewBox());
    await press('Share with room');
    expect(handlers.publish).toHaveBeenCalledWith('pack-1');
  });

  test('any edit clears the review tick and is saved', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} packs={[pack()]} />);
    await userEvent.click(reviewBox());
    await userEvent.type(screen.getByRole('textbox', { name: 'Question for Practice' }), ' edited');
    expect(reviewBox()).not.toBeChecked();
    expect(button('Share with room')).toBeDisabled();
    await act(async () => { await userEvent.tab(); });
    expect(handlers.patchPack).toHaveBeenCalledWith('pack-1', { variants: [{ level: 'Practice', prompt: 'Prompt 2 edited', hint: '' }] });
    expect(review()).toHaveTextContent('Edited by you · Practice only');
    await userEvent.click(reviewBox());
    await userEvent.type(screen.getByRole('textbox', { name: 'Set title' }), '!');
    expect(reviewBox()).not.toBeChecked();
    await userEvent.click(reviewBox());
    await userEvent.type(screen.getByRole('textbox', { name: 'Hint for Challenge' }), 'Think small.');
    expect(reviewBox()).not.toBeChecked();
  });

  test('a set that is not publishable stays blocked with its reason', async () => {
    const blocked = pack({ publishable: false });
    blocked.variants[3] = { ...blocked.variants[3], status: 'unavailable', note: 'No reliable Challenge version.' };
    render(<Harness packs={[blocked]} />);
    await userEvent.click(reviewBox());
    expect(button('Share with room')).toBeDisabled();
    expect(button('Share with room')).toHaveAccessibleDescription(/Not ready yet: Challenge/);
    expect(review()).toHaveTextContent('No reliable Challenge version.');
  });

  test('an answer in a prompt blocks sharing', async () => {
    const leaked = pack();
    leaked.variants[0] = { ...leaked.variants[0], prompt: 'Sum it.\nAnswer: 6' };
    render(<Harness packs={[leaked]} />);
    await userEvent.click(reviewBox());
    expect(button('Share with room')).toHaveAccessibleDescription(/Remove the answer from: Foundation/);
  });

  test('regenerating one level needs consent and clears the review tick', async () => {
    const handlers = spy();
    render(<Harness handlers={handlers} ai={ai} packs={[pack()]} />);
    expect(button('Write a new Application question')).toBeDisabled();
    await userEvent.click(reviewBox());
    await userEvent.click(screen.getByRole('checkbox', { name: /when I ask for a new question/ }));
    await press('Write a new Application question');
    expect(handlers.regenerate).toHaveBeenCalledWith('pack-1', { level: 'Application', consent: true, language: 'Python' });
    expect(reviewBox()).not.toBeChecked();
  });

  test('shows a publish error beside the share button', () => {
    render(<Harness packs={[pack()]} error={{ label: 'publish', message: 'Review every question before sharing the set.' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Review every question');
  });
});
