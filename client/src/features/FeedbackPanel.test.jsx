import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import {
  compileErrorRun, differentRun, feedback, passedRun, providerErrorRun,
} from '../../../tests/fixtures/views.js';
import FeedbackPanel from './FeedbackPanel.jsx';

const done = (result, stale = false) => ({ status: 'done', result, stale });
const panel = () => screen.getByRole('region', { name: 'Feedback' });
const show = (props) => render(
  <FeedbackPanel run={done(differentRun())} revealed={[]} busy={false} hintsAllowed error={null} onReveal={() => {}} {...props} />,
);
const bare = (status, extra = {}) => passedRun({ status, message: '', nextFeedback: 'hint', evidence: { cases: [] }, ...extra });
const PUNITIVE = /\bwrong\b|\bscore\b|\bfail(ed)?\b|%|\d+ of \d+|\d+\/\d+/i;

function Progression({ onReveal, confident = true }) {
  const [revealed, setRevealed] = useState([]);
  return (
    <FeedbackPanel
      run={done(differentRun())} revealed={revealed} busy={false} hintsAllowed error={null}
      onReveal={(level) => { onReveal(level); setRevealed((r) => [...r, feedback(level, { confident })]); }}
    />
  );
}

describe('FeedbackPanel states', () => {
  test('idle invites a run', () => {
    show({ run: { status: 'idle', result: null, stale: false } });
    expect(panel()).toHaveTextContent('Run your code to see what happens.');
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  test('running says so and offers nothing to press', () => {
    show({ run: { status: 'running', result: null, stale: false } });
    expect(panel()).toHaveTextContent('Running your code…');
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  test('passed shows the match without any grade', () => {
    show({ run: done(passedRun()) });
    expect(panel()).toHaveTextContent('Every checked case matched');
    expect(panel()).toHaveTextContent('Private check: one value ✓ Matched');
    expect(panel().textContent).not.toMatch(PUNITIVE);
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  test('different shows example input, expected and observed, and private labels only', () => {
    const run = differentRun();
    // Even if a private value reached the client, it must not be shown.
    run.evidence.cases[1] = { ...run.evidence.cases[1], input: 'SECRET-IN', expected: 'SECRET-OUT', observed: 'SECRET-SEEN' };
    show({ run: done(run) });
    const [example, hidden] = within(screen.getByRole('list', { name: 'Checked cases' })).getAllByRole('listitem');
    expect(within(example).getByRole('group', { name: 'Input' })).toHaveTextContent('3');
    expect(within(example).getByRole('group', { name: 'Expected output' }).textContent).toBe('1\n2\n3');
    expect(within(example).getByRole('group', { name: 'Your output' }).textContent).toBe('1\n2');
    expect(example).toHaveTextContent('Came out differently');
    const outputs = within(example).getByTestId('outputs');
    expect(within(outputs).getAllByRole('group')).toHaveLength(2);
    expect(outputs).toHaveClass('csr-compare');
    expect(hidden).toHaveTextContent('Private check: one value');
    expect(within(hidden).queryByRole('group')).toBeNull();
    expect(panel()).not.toHaveTextContent('SECRET');
    expect(panel().textContent).not.toMatch(PUNITIVE);
  });

  test('an empty output is named rather than left blank', () => {
    const run = differentRun();
    run.evidence.cases[0].observed = '';
    show({ run: done(run) });
    expect(screen.getByRole('group', { name: 'Your output' })).toHaveTextContent('(nothing printed)');
  });

  test('compile errors show the compiler text and line as plain text', () => {
    show({ run: done(compileErrorRun()) });
    expect(panel()).toHaveTextContent('The code did not compile');
    expect(panel()).toHaveTextContent('Look around line 3.');
    expect(screen.getByRole('group', { name: 'Compiler message' })).toHaveTextContent("expected ';' before 'return'");
    expect(screen.getByRole('button', { name: 'Show a hint' })).toBeInTheDocument();
  });

  test.each([
    ['runtime_error', 'The program stopped with an error'],
    ['timeout', 'The program ran out of time'],
    ['output_limit', 'The program printed more than the limit'],
  ])('%s has its own heading and offers a hint', (status, heading) => {
    show({ run: done(bare(status, { evidence: { cases: [], stderr: 'trace <b>not markup</b>' } })) });
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Error output' })).toHaveTextContent('trace <b>not markup</b>');
    expect(screen.getByRole('button', { name: 'Show a hint' })).toBeInTheDocument();
    expect(panel().textContent).not.toMatch(PUNITIVE);
  });

  test('a provider error is clearly a service problem', () => {
    show({ run: done(providerErrorRun()) });
    expect(panel()).toHaveTextContent('Running code is unavailable');
    expect(panel()).toHaveTextContent('not with your code');
    expect(panel()).toHaveTextContent('Your code is safe.');
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  test.each([
    ['custom', 'This run used your own input'],
    ['unchecked', 'This question has no automatic checks'],
  ])('a %s run is shown as not checked', (kind, note) => {
    show({ run: done(bare('completed', { kind, attemptId: null, nextFeedback: null, evidence: { cases: [], stdout: 'hello' } })) });
    expect(panel()).toHaveTextContent('Your program ran');
    expect(panel()).toHaveTextContent(note);
    expect(screen.getByRole('group', { name: 'Printed output' })).toHaveTextContent('hello');
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  test('a run that printed nothing says so', () => {
    show({ run: done(bare('completed', { kind: 'custom', attemptId: null, nextFeedback: null })) });
    expect(screen.getByRole('group', { name: 'Printed output' })).toHaveTextContent('(nothing printed)');
  });

  test('a stale result is marked', () => {
    show({ run: done(differentRun(), true) });
    expect(panel()).toHaveTextContent('You have edited your code since this run.');
  });

  test('hints turned off are explained and no button is offered', () => {
    show({ hintsAllowed: false });
    expect(panel()).toHaveTextContent('Hints are off for this session.');
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  test('a request error is announced', () => {
    show({ error: { code: 'RATE_LIMITED', message: 'Give it a moment, then try again.' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Give it a moment');
  });
});

describe('FeedbackPanel progression', () => {
  test('opens one level at a time, keeps earlier text and moves focus to the new one', async () => {
    const onReveal = vi.fn();
    render(<Progression onReveal={onReveal} />);
    const only = (name) => expect(within(panel()).getAllByRole('button').map((b) => b.textContent)).toEqual([name]);

    only('Show a hint');
    expect(panel()).not.toHaveTextContent('What is the counter');
    await userEvent.click(screen.getByRole('button', { name: 'Show a hint' }));
    expect(screen.getByRole('heading', { name: 'Hint' }).closest('li')).toHaveFocus();

    only('Explain the concept');
    await userEvent.click(screen.getByRole('button', { name: 'Explain the concept' }));
    const concept = screen.getByRole('heading', { name: 'Concept' }).closest('li');
    expect(concept).toHaveFocus();
    expect(concept).toHaveTextContent('Rule to keep in mind: The loop body runs once for each included value.');

    only('Show a targeted repair');
    await userEvent.click(screen.getByRole('button', { name: 'Show a targeted repair' }));
    expect(screen.getByRole('heading', { name: 'Targeted repair' }).closest('li')).toHaveFocus();

    expect(within(panel()).queryByRole('button')).toBeNull();
    expect(panel()).toHaveTextContent('What is the counter before the first iteration?');
    expect(panel()).toHaveTextContent('A range can leave out its end value.');
    expect(onReveal.mock.calls).toEqual([['hint'], ['concept'], ['repair']]);
  });

  test('text that arrives without being asked for does not take focus', () => {
    const { rerender } = show();
    rerender(
      <FeedbackPanel run={done(differentRun())} revealed={[feedback('hint')]} busy={false} hintsAllowed error={null} onReveal={() => {}} />,
    );
    expect(document.body).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Explain the concept' })).toBeInTheDocument();
  });

  test('uncertain evidence is put as a question', async () => {
    render(<Progression onReveal={() => {}} confident={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show a hint' }));
    expect(screen.getByRole('heading', { name: 'Hint: a question to consider' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('could have more than one cause');
  });

  test('shows the source of retrieved material', () => {
    show({ revealed: [feedback('hint', { source: { label: 'notes.pdf', page: 4 } })] });
    expect(panel()).toHaveTextContent('From notes.pdf, page 4');
  });

  test('a busy button stays focusable and does not send again', async () => {
    const onReveal = vi.fn();
    show({ busy: true, onReveal });
    const button = screen.getByRole('button', { name: 'Show a hint' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(button).toHaveFocus();
    expect(onReveal).not.toHaveBeenCalled();
  });
});
