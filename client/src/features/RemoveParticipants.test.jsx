import { StrictMode, useRef, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { LONG_NAME } from '../../../tests/fixtures/views.js';
import ParticipantRoster from './ParticipantRoster.jsx';
import RemoveParticipants from './RemoveParticipants.jsx';

const person = (id, displayName = id, extra = {}) => ({
  id, name: displayName, displayName, isOwner: false, connection: 'active', ...extra,
});
const HOST = person('host', 'Stephen', { isOwner: true });
const GUESTS = [person('maya', 'Maya'), person('jordan', 'Jordan'), person('alex', 'Alex'), person('taylor', 'Taylor')];
const rosterOf = (guests, revision = 1) => ({
  revision, participants: [HOST, ...guests],
  activeCount: [HOST, ...guests].filter((p) => p.connection === 'active').length,
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/**
 * A page around the dialog, holding the roster and the pending request as the client store does.
 * `controls` lets a test change the room from outside, the way server messages do.
 */
function Page({ guests = GUESTS, server, controls, onClosed, openerLabel }) {
  const [people, setPeople] = useState(guests);
  const [connection, setConnection] = useState({ status: 'live' });
  const [pending, setPending] = useState(null);
  const [open, setOpen] = useState(false);
  const heading = useRef(null);
  Object.assign(controls, {
    set: setPeople, connection: (status) => setConnection({ status }), pending: setPending,
    drop: (...ids) => setPeople((now) => now.filter((p) => !ids.includes(p.id))),
  });

  // Applies the answer before it resolves, as the client does with a newer roster.
  const remove = async (participantIds) => {
    setPending({ participantIds });
    try {
      const result = await server(participantIds);
      setPeople((now) => now.filter((p) => !result.removed.includes(p.id) && !result.unavailable.includes(p.id)));
      return result;
    } finally {
      setPending(null);
    }
  };

  return (
    <main id="main" tabIndex={-1}>
      <ParticipantRoster
        roster={rosterOf(people)} selfId="host" connection={connection} submission={null}
        headingRef={heading} onRemove={() => setOpen(true)}
      />
      <button type="button" onClick={() => setOpen(true)}>{openerLabel ?? 'Open elsewhere'}</button>
      <RemoveParticipants
        open={open} roster={rosterOf(people)} selfId="host" connection={connection} pending={pending}
        onRemove={remove} onClose={() => { setOpen(false); onClosed?.(); }} fallbackRef={heading}
      />
    </main>
  );
}

const accept = async (ids) => ({ removed: ids, unavailable: [], roster: null });

function setup({ server = vi.fn(accept), strict = false, ...props } = {}) {
  const controls = {};
  const onClosed = vi.fn();
  const page = <Page {...props} server={server} controls={controls} onClosed={onClosed} />;
  const view = render(strict ? <StrictMode>{page}</StrictMode> : page);
  return { ...view, controls, server, onClosed, user: userEvent.setup() };
}

const dialog = () => screen.queryByRole('dialog', { name: 'Remove participants' });
const inside = () => within(dialog());
const list = () => inside().queryByRole('list', { name: 'People you can remove' });
const boxes = () => inside().queryAllByRole('checkbox');
const box = (name) => inside().getByRole('checkbox', { name });
const status = () => inside().getByRole('status', { name: 'Removal status' });
const removeButton = () => inside().getByRole('button', { name: /^(Remove \(\d+\)|Removing…)$/ });
const done = () => inside().getByRole('button', { name: 'Done' });
const opener = () => screen.getByRole('button', { name: 'Remove' });
const openFromRoster = async (user) => { await user.click(opener()); };

describe('RemoveParticipants', () => {
  test('renders nothing while closed', () => {
    setup();
    expect(dialog()).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  test('is a named and described dialog with its title, instructions and footer', async () => {
    const { user } = setup();
    await openFromRoster(user);
    expect(dialog()).toHaveAccessibleDescription('Select people to remove from this room.');
    expect(inside().getByRole('heading', { name: 'Remove participants' })).toBeInTheDocument();
    expect(inside().getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(done()).toBeInTheDocument();
    expect(removeButton()).toHaveAccessibleName('Remove (0)');
    expect(removeButton()).toBeDisabled();
    expect(removeButton()).toHaveClass('csr-btn-danger');
    expect(status()).toBeEmptyDOMElement();
  });

  test('lists every guest in roster order, never the host or the viewer, past the three the panel shows', async () => {
    const { user } = setup();
    await openFromRoster(user);
    expect(boxes().map((input) => input.closest('label').textContent)).toEqual(['MMaya', 'JJordan', 'AAlex', 'TTaylor']);
    expect(box('Taylor')).not.toBeChecked();
    expect(inside().queryByText('Stephen')).toBeNull();
  });

  test('leaves out a viewer who is not the host of the roster', () => {
    render(
      <RemoveParticipants
        open roster={rosterOf(GUESTS)} selfId="maya" connection={{ status: 'live' }} pending={null}
        onRemove={accept} onClose={() => {}}
      />,
    );
    expect(boxes().map((input) => input.closest('label').textContent)).toEqual(['JJordan', 'AAlex', 'TTaylor']);
  });

  test('names duplicates and long names by their display names, and marks the reconnecting', async () => {
    const { user } = setup({
      guests: [
        person('a', 'Sam'), person('b', 'Sam (2)'), person('c', LONG_NAME),
        person('d', 'Rui', { connection: 'reconnecting' }),
      ],
    });
    await openFromRoster(user);
    expect(box('Sam')).not.toBe(box('Sam (2)'));
    expect(box(LONG_NAME).closest('label').querySelector('.wrap-anywhere')).toHaveTextContent(LONG_NAME);
    expect(box('Rui')).toHaveAccessibleDescription('Reconnecting…');
    expect(box('Sam')).not.toHaveAccessibleDescription();
    for (const input of boxes()) {
      expect(input.closest('label')).toHaveClass('csr-pick');
      expect(input.closest('label').querySelector('.csr-avatar')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  test('draws its own check box, so a pointer on the row does not change its blue', async () => {
    const { user } = setup();
    await openFromRoster(user);
    for (const input of boxes()) {
      expect(input.parentElement).toHaveClass('csr-tick');
      expect(input.nextElementSibling).toHaveAttribute('aria-hidden', 'true');
    }
  });

  test('the whole row ticks the box, and ticking alone removes nobody', async () => {
    const { user, server } = setup();
    await openFromRoster(user);
    await user.click(inside().getByText('Jordan'));
    expect(box('Jordan')).toBeChecked();
    expect(removeButton()).toHaveAccessibleName('Remove (1)');
    await user.click(box('Alex'));
    expect(removeButton()).toHaveAccessibleName('Remove (2)');
    await user.click(box('Alex'));
    expect(removeButton()).toHaveAccessibleName('Remove (1)');
    expect(server).not.toHaveBeenCalled();
  });

  test('removes several rounds in one open dialog, down to the last person, and admits a new one', async () => {
    const { user, server, controls, onClosed } = setup();
    await openFromRoster(user);

    // Someone past the first three.
    await user.click(box('Taylor'));
    await user.click(removeButton());
    expect(server).toHaveBeenLastCalledWith(['taylor']);
    expect(status()).toHaveTextContent('Taylor was removed.');
    expect(boxes()).toHaveLength(3);
    expect(box('Alex')).toHaveFocus();

    // Two more, without reopening, although fewer than four are active now.
    await user.click(box('Alex'));
    await user.click(box('Maya'));
    await user.click(removeButton());
    expect(server).toHaveBeenLastCalledWith(['maya', 'alex']);
    expect(status()).toHaveTextContent('2 people were removed.');
    expect(box('Jordan')).toHaveFocus();
    expect(box('Jordan')).not.toBeChecked();
    expect(removeButton()).toHaveAccessibleName('Remove (0)');

    // The last one.
    await user.click(box('Jordan'));
    await user.click(removeButton());
    expect(status()).toHaveTextContent('Jordan was removed.');
    expect(inside().getByText('No other participants in this room')).toBeInTheDocument();
    expect(list()).toBeNull();
    expect(done()).toHaveFocus();
    expect(removeButton()).toBeDisabled();

    // Another guest joins while it is still open.
    act(() => controls.set([person('noor', 'Noor')]));
    expect(box('Noor')).not.toBeChecked();
    expect(done()).toHaveFocus();
    await user.click(box('Noor'));
    await user.click(removeButton());
    expect(status()).toHaveTextContent('Noor was removed.');
    expect(inside().getByText('No other participants in this room')).toBeInTheDocument();
    expect(onClosed).not.toHaveBeenCalled();
    expect(dialog()).toBeInTheDocument();
  });

  test('moves focus to the closest earlier person when the last row is removed', async () => {
    const { user } = setup();
    await openFromRoster(user);
    await user.click(box('Jordan'));
    await user.click(box('Taylor'));
    await user.click(removeButton());
    expect(box('Alex')).toHaveFocus();
  });

  test('works the same under strict mode', async () => {
    const { user } = setup({ strict: true });
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.click(removeButton());
    expect(status()).toHaveTextContent('Maya was removed.');
    expect(box('Jordan')).toHaveFocus();
  });

  test('shows pending, locks the rows, keeps focus, and sends one request for a double click', async () => {
    const answer = deferred();
    const server = vi.fn(() => answer.promise);
    const { user } = setup({ server });
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.dblClick(removeButton());
    expect(server).toHaveBeenCalledOnce();
    expect(removeButton()).toHaveAccessibleName('Removing…');
    expect(removeButton()).toHaveAttribute('aria-busy', 'true');
    expect(removeButton()).toHaveAttribute('aria-disabled', 'true');
    expect(removeButton()).toHaveFocus();
    expect(box('Maya')).toBeChecked();
    for (const input of boxes()) expect(input).toBeDisabled();
    await user.click(box('Jordan'));
    expect(box('Jordan')).not.toBeChecked();
    await user.click(removeButton());
    expect(server).toHaveBeenCalledOnce();
    await act(async () => answer.resolve({ removed: ['maya'], unavailable: [], roster: null }));
    expect(status()).toHaveTextContent('Maya was removed.');
    for (const input of boxes()) expect(input).toBeEnabled();
  });

  test('reports a partial result and keeps the dialog open', async () => {
    const server = vi.fn(async () => ({ removed: ['maya'], unavailable: ['jordan'], roster: null }));
    const { user, onClosed } = setup({ server });
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.click(box('Jordan'));
    await user.click(removeButton());
    expect(status()).toHaveTextContent('Maya was removed. Jordan had already left.');
    expect(boxes()).toHaveLength(2);
    expect(removeButton()).toHaveAccessibleName('Remove (0)');
    expect(onClosed).not.toHaveBeenCalled();
  });

  test.each([
    [['jordan'], 'Jordan had already left.'],
    [['jordan', 'alex'], '2 people had already left.'],
  ])('says when the chosen people %j were gone already', async (ids, sentence) => {
    const server = vi.fn(async () => ({ removed: [], unavailable: ids, roster: null }));
    const { user } = setup({ server });
    await openFromRoster(user);
    for (const id of ids) await user.click(box(GUESTS.find((p) => p.id === id).displayName));
    await user.click(removeButton());
    expect(status()).toHaveTextContent(sentence);
    expect(dialog()).toBeInTheDocument();
  });

  test('keeps a failed selection for another try after a rejection', async () => {
    const server = vi.fn()
      .mockRejectedValueOnce({ code: 'TIMEOUT', message: 'The server did not answer in time.' })
      .mockImplementation(accept);
    const { user, onClosed } = setup({ server });
    await openFromRoster(user);
    await user.click(box('Jordan'));
    await user.click(removeButton());
    expect(status()).toHaveTextContent('The server did not answer in time. The list shows who is still here.');
    expect(box('Jordan')).toBeChecked();
    expect(removeButton()).toHaveAccessibleName('Remove (1)');
    expect(removeButton()).toBeEnabled();
    expect(removeButton()).toHaveFocus();
    await user.click(removeButton());
    expect(status()).toHaveTextContent('Jordan was removed.');
    expect(onClosed).not.toHaveBeenCalled();
  });

  test('drops a selected person who leaves, and leaves a new arrival unselected', async () => {
    const { user, controls, server } = setup();
    await openFromRoster(user);
    await user.click(box('Jordan'));
    await user.click(box('Alex'));
    act(() => controls.set([GUESTS[0], GUESTS[2], GUESTS[3], person('noor', 'Jordan')]));
    expect(box('Jordan')).not.toBeChecked();
    expect(box('Alex')).toBeChecked();
    expect(removeButton()).toHaveAccessibleName('Remove (1)');
    await user.click(removeButton());
    expect(server).toHaveBeenCalledWith(['alex']);
  });

  test('never takes focus on an ordinary roster update', async () => {
    const { user, controls } = setup();
    await openFromRoster(user);
    await user.click(box('Alex'));
    act(() => controls.set([...GUESTS, person('noor', 'Noor')]));
    expect(box('Alex')).toHaveFocus();
    act(() => controls.drop('maya'));
    expect(box('Alex')).toHaveFocus();
    act(() => done().focus());
    act(() => controls.drop('jordan'));
    expect(done()).toHaveFocus();
  });

  test('moves to the nearest row, then to Done, when the focused person leaves', async () => {
    const { user, controls } = setup();
    await openFromRoster(user);
    act(() => box('Jordan').focus());
    act(() => controls.drop('jordan'));
    expect(box('Alex')).toHaveFocus();
    act(() => box('Taylor').focus());
    act(() => controls.drop('taylor'));
    expect(box('Alex')).toHaveFocus();
    act(() => controls.drop('maya', 'alex'));
    expect(done()).toHaveFocus();
  });

  test('cannot submit without a live connection, and says why in words', async () => {
    const { user, controls, server } = setup();
    await openFromRoster(user);
    await user.click(box('Maya'));
    act(() => removeButton().focus());
    act(() => controls.connection('reconnecting'));
    expect(removeButton()).toBeDisabled();
    expect(removeButton()).toHaveAccessibleDescription(expect.stringContaining('needs a live connection'));
    expect(done()).toHaveFocus();
    act(() => controls.connection('offline'));
    expect(inside().getByText(/You are offline/)).toBeInTheDocument();
    await user.click(removeButton());
    expect(server).not.toHaveBeenCalled();
    act(() => controls.connection('live'));
    expect(removeButton()).toBeEnabled();
    expect(box('Maya')).toBeChecked();
    expect(inside().queryByText(/You are offline/)).toBeNull();
  });

  test('a click on the backdrop never closes it', async () => {
    const { user, onClosed } = setup();
    await openFromRoster(user);
    fireEvent.click(dialog());
    expect(dialog()).toHaveAttribute('closedby', 'closerequest');
    expect(dialog()).toHaveAttribute('open');
    expect(onClosed).not.toHaveBeenCalled();
  });

  test.each(['Done', 'Close'])('%s closes it, forgets the choice and returns focus to the opener', async (name) => {
    const { user, onClosed } = setup();
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.click(inside().getByRole('button', { name }));
    expect(onClosed).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
    expect(opener()).toHaveFocus();
    await openFromRoster(user);
    expect(box('Maya')).not.toBeChecked();
    expect(status()).toBeEmptyDOMElement();
  });

  test('Escape closes it and returns focus', async () => {
    const { user } = setup();
    await openFromRoster(user);
    act(() => { dialog().dispatchEvent(new Event('cancel', { cancelable: true })); });
    expect(dialog()).toBeNull();
    expect(opener()).toHaveFocus();
  });

  test('returns focus to the participants heading when the opener is disabled by then', async () => {
    const { user } = setup({ guests: [GUESTS[0]] });
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.click(removeButton());
    await user.click(done());
    expect(opener()).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Participants' })).toHaveFocus();
  });

  test('returns focus to the main content when neither the opener nor the fallback can take it', async () => {
    function Vanishing() {
      const [open, setOpen] = useState(false);
      return (
        <main id="main" tabIndex={-1}>
          {!open && <button type="button" onClick={() => setOpen(true)}>Start</button>}
          <RemoveParticipants
            open={open} roster={rosterOf(GUESTS)} selfId="host" connection={{ status: 'live' }} pending={null}
            onRemove={accept} onClose={() => setOpen(false)}
          />
        </main>
      );
    }
    render(<Vanishing />);
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    await userEvent.click(done());
    expect(screen.getByRole('main')).toHaveFocus();
  });

  test('reopened while a request is out it shows pending, and the late answer selects nothing', async () => {
    const answer = deferred();
    const server = vi.fn(() => answer.promise);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { user } = setup({ server });
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.click(removeButton());
    await user.click(done());
    expect(dialog()).toBeNull();
    await openFromRoster(user);
    expect(removeButton()).toHaveAccessibleName('Removing…');
    expect(box('Maya')).toBeChecked();
    for (const input of boxes()) expect(input).toBeDisabled();
    await user.click(removeButton());
    expect(server).toHaveBeenCalledOnce();
    await act(async () => answer.resolve({ removed: ['maya'], unavailable: [], roster: null }));
    expect(removeButton()).toHaveAccessibleName('Remove (0)');
    for (const input of boxes()) expect(input).not.toBeChecked();
    expect(boxes()).toHaveLength(3);
    expect(status()).toBeEmptyDOMElement();
    // The button under the focus has nothing left to do, so focus stays in the dialog on Done.
    expect(done()).toHaveFocus();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  test('a rejection that arrives after closing is swallowed', async () => {
    const answer = deferred();
    const { user } = setup({ server: vi.fn(() => answer.promise) });
    await openFromRoster(user);
    await user.click(box('Maya'));
    await user.click(removeButton());
    await user.click(done());
    await act(async () => answer.reject({ code: 'TIMEOUT', message: 'Too late.' }));
    expect(dialog()).toBeNull();
    await openFromRoster(user);
    expect(status()).toBeEmptyDOMElement();
    expect(removeButton()).toHaveAccessibleName('Remove (0)');
  });

  test('handles a large room', async () => {
    const many = Array.from({ length: 24 }, (_, i) => person(`g${i}`, `Guest ${i + 1}`));
    const { user, server } = setup({ guests: many });
    await openFromRoster(user);
    expect(boxes()).toHaveLength(24);
    await user.click(box('Guest 24'));
    await user.click(box('Guest 12'));
    await user.click(removeButton());
    expect(server).toHaveBeenCalledWith(['g11', 'g23']);
    expect(boxes()).toHaveLength(22);
    expect(box('Guest 13')).toHaveFocus();
  });
});
