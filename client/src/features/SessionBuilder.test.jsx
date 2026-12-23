import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { SettingsSchema } from '@codestudy/shared';
import { hostSession } from '../../../tests/fixtures/views.js';
import RoomSettings from './RoomSettings.jsx';
import SessionBuilder from './SessionBuilder.jsx';

const field = (name) => screen.getByRole('spinbutton', { name });
const box = (name) => screen.getByRole('checkbox', { name });
const combo = (name) => screen.getByRole('combobox', { name });
const hints = () => screen.getByRole('switch', { name: 'Allow hints' });
const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const expand = () => userEvent.click(screen.getByText('More session options'));
const custom = () => userEvent.selectOptions(combo('Timer'), 'custom');
const retype = async (name, value) => {
  await userEvent.clear(field(name));
  if (value) await userEvent.type(field(name), value);
};

function show({ session = hostSession(), ...props } = {}) {
  const onAdjust = vi.fn().mockResolvedValue({});
  const onApply = vi.fn().mockResolvedValue({ revision: 2 });
  const element = (next) => (
    <SessionBuilder session={next} live onAdjust={onAdjust} onApply={onApply} {...props} />
  );
  const view = render(element(session));
  return { ...view, onAdjust, onApply, update: (next) => view.rerender(element(next)) };
}

describe('SessionBuilder', () => {
  test('is filled from the session, with the set options behind a disclosure', async () => {
    show();
    expect(combo('Timer')).toHaveValue('0');
    expect(hints()).toBeChecked();
    expect(screen.getByText('More session options').closest('details')).not.toHaveAttribute('open');
    await expand();
    expect(screen.getByText('More session options').closest('details')).toHaveAttribute('open');
    expect(combo('Mode')).toHaveValue('Practice');
    expect(combo('Activity')).toHaveValue('Implementation');
    expect(combo('Question pool')).toHaveValue('Mixed');
    expect(field('Questions')).toHaveValue(10);
    expect(box('Random order')).not.toBeChecked();
    expect(screen.getByText(/starts the question count and timer again/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('offers the usual timers, shows them on the row and adjusts at once', async () => {
    const { onAdjust, onApply } = show();
    const options = [...combo('Timer').options].map((option) => option.textContent);
    expect(options).toEqual(['Off', ...[5, 10, 15, 20, 25, 30, 45, 60, 90, 120].map((n) => `${n} minutes`), 'Custom…']);
    await userEvent.selectOptions(combo('Timer'), '15');
    expect(onAdjust).toHaveBeenCalledExactlyOnceWith({ minutes: 15 });
    // The row keeps showing the server's value until the server says otherwise.
    expect(combo('Timer')).toHaveValue('0');
    expect(onApply).not.toHaveBeenCalled();
  });

  test('follows the server, also for a value that is not in the list', () => {
    const { update } = show();
    update(hostSession({ minutes: 45 }));
    expect(combo('Timer')).toHaveValue('45');
    update(hostSession({ minutes: 7, hintsAllowed: false }));
    expect(combo('Timer')).toHaveValue('7');
    expect([...combo('Timer').options].map((o) => o.value)).toEqual(['0', '5', '7', '10', '15', '20', '25', '30', '45', '60', '90', '120', 'custom']);
    expect(hints()).not.toBeChecked();
  });

  test('takes a custom number of minutes', async () => {
    const { onAdjust } = show();
    expect(screen.queryByRole('spinbutton', { name: 'Minutes' })).toBeNull();
    await custom();
    expect(field('Minutes')).toHaveFocus();
    expect(onAdjust).not.toHaveBeenCalled();
    await userEvent.type(field('Minutes'), '37');
    await press('Set timer');
    expect(onAdjust).toHaveBeenCalledExactlyOnceWith({ minutes: 37 });
    expect(screen.queryByRole('spinbutton', { name: 'Minutes' })).toBeNull();
    expect(combo('Timer')).toHaveFocus();
  });

  test('puts the custom box away when a listed timer is chosen instead', async () => {
    const { onAdjust } = show();
    await custom();
    await userEvent.selectOptions(combo('Timer'), '10');
    expect(screen.queryByRole('spinbutton', { name: 'Minutes' })).toBeNull();
    expect(onAdjust).toHaveBeenCalledExactlyOnceWith({ minutes: 10 });
  });

  test('turns hints off and on at once, showing the server value', async () => {
    const { onAdjust, update } = show();
    await userEvent.click(hints());
    expect(onAdjust).toHaveBeenLastCalledWith({ hints: false });
    expect(hints()).toBeChecked();
    update(hostSession({ hintsAllowed: false }));
    expect(hints()).not.toBeChecked();
    await userEvent.click(screen.getByText('Allow hints'));
    expect(onAdjust).toHaveBeenLastCalledWith({ hints: true });
  });

  test('keeps hints off, disabled and explained during an exam simulation', async () => {
    const { onAdjust } = show({ session: hostSession({ mode: 'Exam simulation', hintsAllowed: true }) });
    expect(hints()).not.toBeChecked();
    expect(hints()).toBeDisabled();
    expect(hints()).toHaveAccessibleDescription('Hints are off during an exam simulation.');
    await userEvent.click(hints());
    expect(onAdjust).not.toHaveBeenCalled();
  });

  test('applies settings that match the protocol', async () => {
    const { onApply, onAdjust } = show({ session: hostSession({ minutes: 30 }) });
    await expand();
    await userEvent.selectOptions(combo('Activity'), 'Debugging');
    await userEvent.selectOptions(combo('Question pool'), 'Curriculum');
    await retype('Questions', '5');
    await userEvent.click(box('Random order'));
    await press('Apply');
    const [settings] = onApply.mock.calls[0];
    expect(SettingsSchema.parse(settings)).toEqual({
      mode: 'Practice', activity: 'Debugging', source: 'Curriculum', count: 5, minutes: 30, shuffle: true, hints: true,
    });
    expect(onAdjust).not.toHaveBeenCalled();
    expect(screen.getByRole('status', { name: 'Session options status' })).toHaveTextContent('Options applied.');
  });

  test('says nothing was applied when the request fails, and clears the message on the next change', async () => {
    const onApply = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({});
    show({ onApply });
    await expand();
    await press('Apply');
    const status = screen.getByRole('status', { name: 'Session options status' });
    expect(status).toBeEmptyDOMElement();
    await press('Apply');
    expect(status).toHaveTextContent('Options applied.');
    await userEvent.click(box('Random order'));
    expect(status).toBeEmptyDOMElement();
  });

  test('exam simulation turns hints off with a reason, and picking another mode first keeps them', async () => {
    const { onApply } = show();
    await expand();
    await userEvent.selectOptions(combo('Mode'), 'Exam simulation');
    expect(screen.getByText(/turns hints off/)).toBeInTheDocument();
    await press('Apply');
    expect(onApply.mock.calls[0][0]).toMatchObject({ mode: 'Exam simulation', hints: false });
    await userEvent.selectOptions(combo('Mode'), 'Targeted review');
    expect(screen.queryByText(/turns hints off/)).toBeNull();
    await press('Apply');
    expect(onApply.mock.calls[1][0]).toMatchObject({ mode: 'Targeted review', hints: true });
  });

  test.each([
    ['leaving an exam turns hints on again', { mode: 'Exam simulation', hintsAllowed: false }, 'Practice', true],
    ['staying in an exam keeps them off', { mode: 'Exam simulation', hintsAllowed: false }, 'Exam simulation', false],
    ['entering an exam turns them off', { mode: 'Practice', hintsAllowed: true }, 'Exam simulation', false],
    ['otherwise they stay off', { mode: 'Practice', hintsAllowed: false }, 'Targeted review', false],
    ['otherwise they stay on', { mode: 'Practice', hintsAllowed: true }, 'Targeted review', true],
  ])('Apply: %s', async (_, current, mode, expected) => {
    const { onApply } = show({ session: hostSession(current) });
    await expand();
    await userEvent.selectOptions(combo('Mode'), mode);
    await press('Apply');
    expect(onApply.mock.calls[0][0]).toMatchObject({ mode, hints: expected });
  });

  test.each([
    ['0', 'from 1 to 100'],
    ['101', 'from 1 to 100'],
    ['2.5', 'from 1 to 100'],
    ['', 'from 1 to 100'],
  ])('Questions of "%s" is explained inline and not applied', async (value, message) => {
    const { onApply } = show();
    await expand();
    await retype('Questions', value);
    await press('Apply');
    expect(onApply).not.toHaveBeenCalled();
    expect(field('Questions')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Questions')).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(field('Questions')).toHaveFocus();
  });

  test.each(['241', '-1', '2.5', ''])('Minutes of "%s" is explained inline and not set', async (value) => {
    const { onAdjust } = show();
    await custom();
    if (value) await userEvent.type(field('Minutes'), value);
    await press('Set timer');
    expect(onAdjust).not.toHaveBeenCalled();
    expect(field('Minutes')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Minutes')).toHaveAccessibleDescription(expect.stringContaining('from 0 to 240'));
    expect(field('Minutes')).toHaveFocus();
  });

  test('notes a custom pool with nothing in it', async () => {
    show({ session: hostSession({ host: { sets: [], reviewSuggested: false } }) });
    await expand();
    await userEvent.selectOptions(combo('Question pool'), 'Custom');
    expect(screen.getByText(/have not shared a custom set/)).toBeInTheDocument();
  });

  test('keeps what was typed when the session updates, and reads it again when reopened', async () => {
    const onAdjust = vi.fn();
    const onApply = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(false);
      const [count, setCount] = useState(10);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Settings</button>
          <RoomSettings open={open} live onClose={() => setOpen(false)}>
            <SessionBuilder session={hostSession({ count })} onAdjust={onAdjust} onApply={onApply} />
          </RoomSettings>
          <button type="button" onClick={() => setCount(20)}>Server update</button>
        </>
      );
    }
    render(<Harness />);
    const opener = () => screen.getByRole('button', { name: 'Settings' });
    await userEvent.click(opener());
    await expand();
    await retype('Questions', '7');
    await press('Server update');
    expect(field('Questions')).toHaveValue(7);
    // Closing without Apply changes nothing.
    await press('Done');
    expect(opener()).toHaveFocus();
    expect(onApply).not.toHaveBeenCalled();
    expect(onAdjust).not.toHaveBeenCalled();
    await userEvent.click(opener());
    await expand();
    expect(field('Questions')).toHaveValue(20);
  });

  test('shows a busy state and does not apply the set options again while busy', async () => {
    const { onApply } = show({ busy: true });
    expect(combo('Timer').closest('.csr-rows')).toHaveAttribute('aria-busy', 'true');
    await expand();
    expect(screen.getByRole('button', { name: 'Apply' })).toHaveAttribute('aria-busy', 'true');
    await press('Apply');
    expect(onApply).not.toHaveBeenCalled();
  });

  test('sends a timer or hint change made while another is still being saved', async () => {
    const { onAdjust } = show({ busy: true });
    await userEvent.selectOptions(combo('Timer'), '10');
    await userEvent.click(hints());
    await custom();
    await userEvent.type(field('Minutes'), '12');
    await press('Set timer');
    expect(onAdjust.mock.calls).toEqual([[{ minutes: 10 }], [{ hints: false }], [{ minutes: 12 }]]);
  });

  test('cannot be changed while the connection is down', async () => {
    const { onApply } = show({ live: false });
    expect(combo('Timer')).toBeDisabled();
    expect(hints()).toBeDisabled();
    await expand();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    await act(async () => {});
    expect(onApply).not.toHaveBeenCalled();
  });
});
