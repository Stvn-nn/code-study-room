import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { SettingsSchema } from '@codestudy/shared';
import { hostSession } from '../../../tests/fixtures/views.js';
import SessionBuilder from './SessionBuilder.jsx';

const field = (name) => screen.getByRole('spinbutton', { name });
const box = (name) => screen.getByRole('checkbox', { name });
const combo = (name) => screen.getByRole('combobox', { name });
const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const retype = async (name, value) => {
  await userEvent.clear(field(name));
  if (value) await userEvent.type(field(name), value);
};

function show(props) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <SessionBuilder open session={hostSession()} onApply={onApply} onClose={onClose} {...props} />,
  );
  return { ...view, onApply, onClose };
}

describe('SessionBuilder', () => {
  test('is a named dialog filled from the session', () => {
    show();
    expect(screen.getByRole('dialog', { name: 'Session options' })).toBeInTheDocument();
    expect(combo('Mode')).toHaveValue('Practice');
    expect(combo('Activity')).toHaveValue('Implementation');
    expect(combo('Question pool')).toHaveValue('Mixed');
    expect(field('Questions')).toHaveValue(10);
    expect(field('Minutes')).toHaveValue(0);
    expect(box('Random order')).not.toBeChecked();
    expect(box('Allow hints')).toBeChecked();
    expect(screen.getByRole('dialog')).toHaveTextContent('starts the question count and timer again');
  });

  test('applies settings that match the protocol', async () => {
    const { onApply } = show();
    await userEvent.selectOptions(combo('Activity'), 'Debugging');
    await userEvent.selectOptions(combo('Question pool'), 'Curriculum');
    await retype('Questions', '5');
    await retype('Minutes', '30');
    await userEvent.click(box('Random order'));
    await press('Apply');
    const [settings] = onApply.mock.calls[0];
    expect(SettingsSchema.parse(settings)).toEqual({
      mode: 'Practice', activity: 'Debugging', source: 'Curriculum', count: 5, minutes: 30, shuffle: true, hints: true,
    });
  });

  test('exam simulation turns hints off with a reason, and leaving restores them', async () => {
    const { onApply } = show();
    await userEvent.selectOptions(combo('Mode'), 'Exam simulation');
    expect(box('Allow hints')).not.toBeChecked();
    expect(screen.getByText(/starts with hints off/)).toBeInTheDocument();
    await userEvent.selectOptions(combo('Mode'), 'Targeted review');
    expect(box('Allow hints')).toBeChecked();
    await userEvent.selectOptions(combo('Mode'), 'Exam simulation');
    await userEvent.click(box('Allow hints'));
    await press('Apply');
    expect(onApply.mock.calls[0][0]).toMatchObject({ mode: 'Exam simulation', hints: true });
  });

  test.each([
    ['Questions', '0', 'from 1 to 100'],
    ['Questions', '101', 'from 1 to 100'],
    ['Questions', '2.5', 'from 1 to 100'],
    ['Minutes', '241', 'from 0 to 240'],
    ['Questions', '', 'from 1 to 100'],
  ])('%s of "%s" is explained inline and not applied', async (name, value, message) => {
    const { onApply } = show();
    await retype(name, value);
    await press('Apply');
    expect(onApply).not.toHaveBeenCalled();
    expect(field(name)).toHaveAttribute('aria-invalid', 'true');
    expect(field(name)).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(field(name)).toHaveFocus();
  });

  test('notes a custom pool with nothing in it', async () => {
    show({ session: hostSession({ host: { sets: [], reviewSuggested: false } }) });
    await userEvent.selectOptions(combo('Question pool'), 'Custom');
    expect(screen.getByText(/have not shared a custom set/)).toBeInTheDocument();
  });

  test('keeps what was typed when the session updates, and reads it again when reopened', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      const [count, setCount] = useState(10);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Session options</button>
          <SessionBuilder
            open={open} session={hostSession({ count })} onApply={() => {}}
            onClose={() => setOpen(false)}
          />
          <button type="button" onClick={() => setCount(20)}>Server update</button>
        </>
      );
    }
    render(<Harness />);
    const opener = () => screen.getByRole('button', { name: 'Session options' });
    await userEvent.click(opener());
    await retype('Questions', '7');
    await press('Server update');
    expect(field('Questions')).toHaveValue(7);
    await press('Cancel');
    expect(opener()).toHaveFocus();
    await userEvent.click(opener());
    expect(field('Questions')).toHaveValue(20);
  });

  test('shows a request error and a busy state', async () => {
    const { onApply } = show({ busy: true, error: { message: 'The session changed. Showing the latest question.' } });
    expect(screen.getByRole('alert')).toHaveTextContent('The session changed.');
    expect(screen.getByRole('button', { name: 'Apply' })).toHaveAttribute('aria-busy', 'true');
    await press('Apply');
    expect(onApply).not.toHaveBeenCalled();
  });

  test('Cancel closes without applying', async () => {
    const { onApply, onClose } = show();
    await press('Cancel');
    expect(onClose).toHaveBeenCalledOnce();
    expect(onApply).not.toHaveBeenCalled();
  });
});
