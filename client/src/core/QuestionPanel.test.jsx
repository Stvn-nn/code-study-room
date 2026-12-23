import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { exercise, round, session } from '../../../tests/fixtures/views.js';
import QuestionPanel from './QuestionPanel.jsx';

function setup(overrides = {}) {
  const handlers = { onRequestReview: vi.fn(), onNext: vi.fn() };
  let props = {
    session: session(), language: 'Python', live: true, busy: false, reviewRequested: false, ...handlers, ...overrides,
  };
  const view = render(<QuestionPanel {...props} />);
  const update = (next) => {
    props = { ...props, ...next };
    view.rerender(<QuestionPanel {...props} />);
  };
  return { user: userEvent.setup(), update, ...handlers, ...view };
}
const withRound = (overrides) => session({ round: round(overrides) });
const region = () => screen.getByRole('region', { name: 'Question' });
const button = (name) => screen.getByRole('button', { name });
const heading = (name) => screen.getByRole('heading', { name });

test('says where the set stands, then the title, unit, level and prompt', () => {
  setup();
  expect(within(region()).getByText('Question 1 of 10')).toBeInTheDocument();
  expect(within(region()).getByRole('heading', { name: 'Count up', level: 1 })).toBeInTheDocument();
  expect(within(region()).getByText('Loops · Foundation')).toBeInTheDocument();
  expect(region()).toHaveTextContent('Curated exercise');
  expect(region()).not.toHaveTextContent('No automatic checks');
  expect(region()).toHaveTextContent('Read n and print the integers');
  expect(screen.queryByRole('button', { name: /previous/i })).not.toBeInTheDocument();
});

test('keeps whitespace and code fences, and renders everything as text', () => {
  const prompt = 'Fix this:\n\n```python\nfor i in range(n):\n    print(i)\n```\n<img src=x onerror=alert(1)>';
  setup({ session: withRound({ exercise: exercise({ prompt, provenance: 'generated', checks: 'none' }) }) });
  expect([...region().querySelectorAll('pre code')].some((c) => c.textContent === '```python\nfor i in range(n):\n    print(i)\n```')).toBe(true);
  expect(within(region()).getByText('<img src=x onerror=alert(1)>')).toHaveClass('whitespace-pre-wrap');
  expect(region().querySelector('img')).toBeNull();
  expect(region()).toHaveTextContent('AI-generated variation · No automatic checks');
  expect(region()).toHaveTextContent('Use a loop');
  expect(heading('Example')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Example 1 input' }).textContent).toBe('3\n');
  expect(screen.getByRole('group', { name: 'Example 1 output' }).textContent).toBe('1\n2\n3');
});

test('numbers the examples only when there are several', () => {
  const examples = [{ input: '1', output: '1' }, { input: '2', output: '1\n2', note: 'Two lines.' }];
  setup({ session: withRound({ exercise: exercise({ examples }) }) });
  expect(heading('Example 1')).toBeInTheDocument();
  expect(heading('Example 2')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Example' })).not.toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Example 2 output' }).textContent).toBe('1\n2');
  expect(screen.getByText('Two lines.')).toBeInTheDocument();
});

test('a new round swaps the question at once', () => {
  const { update } = setup();
  const next = round({ id: 'round-2', number: 2, exercise: exercise({ id: 'u4.practice', level: 'Practice', title: 'Sum up' }) });
  update({ session: session({ revision: 2, level: 'Practice', position: 2, round: next }) });
  expect(heading('Sum up')).toBeInTheDocument();
  expect(screen.getByText('Question 2 of 10')).toBeInTheDocument();
});

test('the host moves on, but not while offline, busy or at the end', async () => {
  const { user, onNext, update } = setup();
  await user.click(button('Next question'));
  expect(onNext).toHaveBeenCalledOnce();
  expect(screen.queryByText('This is the last one in the set.')).not.toBeInTheDocument();
  update({ live: false });
  expect(button('Next question')).toBeDisabled();
  update({ live: true, busy: true });
  expect(button('Next question')).toBeDisabled();
  update({ busy: false, session: session({ position: 10 }) });
  expect(button('Next question')).toBeDisabled();
  expect(screen.getByText('Question 10 of 10')).toBeInTheDocument();
  expect(screen.getByText('This is the last one in the set.')).toBeInTheDocument();
});

test('a participant has no way to move on', () => {
  setup({ onNext: null, session: session({ position: 10 }) });
  expect(screen.queryByRole('button', { name: 'Next question' })).not.toBeInTheDocument();
  expect(screen.queryByText('This is the last one in the set.')).not.toBeInTheDocument();
});

test('the review request is a toggle that waits for the connection', async () => {
  const { user, onRequestReview, update } = setup();
  await user.click(button('Review later'));
  expect(onRequestReview).toHaveBeenLastCalledWith(true);
  update({ reviewRequested: true });
  expect(button('Review later')).toHaveAttribute('aria-pressed', 'true');
  await user.click(button('Review later'));
  expect(onRequestReview).toHaveBeenLastCalledWith(false);
  update({ live: false });
  expect(button('Review later')).toBeDisabled();
});

test('shows a language adaptation note for the chosen language', () => {
  const languages = { ...exercise().languages, C: { status: 'adapted', note: 'Use an array instead of a list.' } };
  setup({ language: 'C', session: withRound({ exercise: exercise({ languages }) }) });
  expect(screen.getByText('C: Use an array instead of a list.')).toBeInTheDocument();
});

test('a tracing task shows the code to read and its input', () => {
  const task = { kind: 'trace', instructions: 'What does this print?', snippet: { language: 'Python', source: 'print(2)' }, input: '7' };
  const languages = { ...exercise().languages, Python: { status: 'adapted', note: 'Only for writing code.' } };
  setup({ session: withRound({ task, exercise: exercise({ languages }) }) });
  expect(heading('Code to read (Python)')).toBeInTheDocument();
  expect(screen.getByText('What does this print?')).toBeInTheDocument();
  expect(heading('Input for this task')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Task input' }).textContent).toBe('7');
  expect(screen.queryByText(/Only for writing code/)).not.toBeInTheDocument();
});

test('a debugging task shows the code to fix in its own language, whatever the learner chose', () => {
  const task = { kind: 'debug', instructions: 'Repair the loop.', snippet: { language: 'Python', source: 'print(broken)' }, input: null };
  setup({ language: 'Java', session: withRound({ task }) });
  expect(heading('Code to fix (Python)')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Code for this task' }).textContent).toBe('print(broken)');
  expect(screen.queryByRole('heading', { name: 'Input for this task' })).not.toBeInTheDocument();
});

const styles = () => readFileSync(path.resolve(process.cwd(), 'client/src/core/core.css'), 'utf8').replace(/\r\n/g, '\n');

test('the arrow and Review later are pulled out to the edges of the text', () => {
  setup();
  expect(button('Next question')).toHaveClass('csr-btn-icon', 'csr-work-next');
  expect(button('Review later')).toHaveClass('csr-btn-plain', 'csr-work-review');
  // The 44px button must not make its row tall: that was the empty space over the question number.
  expect(button('Next question').parentElement).not.toHaveClass('min-h-hit');
  const css = styles();
  expect(css).toMatch(/\.csr-btn\.csr-work-next \{[^}]*margin-block: calc\(var\(--s3\) \* -1\);/);
  expect(css).toMatch(/\.csr-btn\.csr-work-next \{[^}]*margin-inline-end: calc\(\(var\(--s4\) \+ var\(--hairline\) \* 2\) \* -1\);/);
  expect(css).toMatch(/\.csr-btn\.csr-work-review \{ margin-inline-start: calc\(\(var\(--s4\) \+ var\(--hairline\)\) \* -1\); \}/);
  // Both now sit near the edge of a scrolling column, so their focus rings are drawn inside.
  expect(css).toMatch(/\.csr-btn\.csr-work-next:focus-visible, \.csr-btn\.csr-work-review:focus-visible \{ outline-offset: calc\(var\(--ring\) \* -1\); \}/);
});
