import { createRef } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LONG_NAME, roster, submissionStatus } from '../../../tests/fixtures/views.js';
import ParticipantRoster from './ParticipantRoster.jsx';

const live = { status: 'live' };
const show = (props) => render(
  <ParticipantRoster roster={roster()} selfId="p2" connection={live} submission={submissionStatus()} {...props} />,
);
const list = () => screen.getByRole('list', { name: 'Participant names' });
const rows = () => within(list()).queryAllByRole('listitem');
const names = () => rows().map((row) => row.textContent.slice(1).replace(/ \(you\)| Host|Reconnecting…/g, ''));
const button = (name) => screen.queryByRole('button', { name });

/** A roster of `count` active people, the first of them the host, with anyone in `away` reconnecting. */
function crowd(count, { away = [], revision = 1 } = {}) {
  const participants = Array.from({ length: count }, (_, index) => ({
    id: `id-${index + 1}`, name: `Person ${index + 1}`, displayName: `Person ${index + 1}`,
    isOwner: index === 0, connection: away.includes(index + 1) ? 'reconnecting' : 'active',
  }));
  return { revision, activeCount: count - away.length, participants };
}
const people = (count, props) => (
  <ParticipantRoster roster={crowd(count)} selfId="id-1" connection={live} submission={null} {...props} />
);
const numbered = (...numbers) => numbers.map((n) => `Person ${n}`);

describe('ParticipantRoster', () => {
  test('puts a green dot directly left of the labeled count', () => {
    show();
    const region = screen.getByRole('region', { name: 'Participants' });
    const count = within(region).getByText('3 active');
    const dot = count.previousElementSibling;
    expect(dot).toHaveClass('csr-dot', 'csr-dot-active');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
  });

  test('lists every name from the same roster with the host and you marked', () => {
    show();
    const [host, me, long, away] = rows();
    expect(host).toHaveTextContent('Sam Host');
    expect(within(host).getByText('Host')).toHaveClass('csr-tag');
    expect(me).toHaveTextContent('Sam (2) (you)');
    expect(within(me).queryByText('Host')).toBeNull();
    expect(long).toHaveTextContent(LONG_NAME);
    expect(away).toHaveTextContent('Rui');
    expect(away).toHaveTextContent('Reconnecting…');
    expect(long).not.toHaveTextContent('Reconnecting');
    expect(rows()).toHaveLength(4);
  });

  test('each row starts with a decorative initial', () => {
    show();
    for (const [row, initial] of rows().map((row, index) => [row, ['S', 'S', 'M', 'R'][index]])) {
      const avatar = row.querySelector('.csr-avatar');
      expect(avatar).toHaveTextContent(initial);
      expect(avatar).toHaveAttribute('aria-hidden', 'true');
    }
  });

  test('long names are allowed to wrap anywhere', () => {
    show();
    expect(screen.getByText(LONG_NAME).closest('p')).toHaveClass('wrap-anywhere');
  });

  test('states each submission in words, without ranking', () => {
    show();
    const [host, me, , away] = rows();
    expect(host).toHaveTextContent('Not submitted yet');
    expect(me).toHaveTextContent('Submitted');
    expect(away).toHaveTextContent('Unavailable');
    expect(screen.getByRole('region', { name: 'Participants' }).textContent).not.toMatch(/score|rank|first|%/i);
  });

  test('omits submission text for someone who joined after it started', () => {
    show({ submission: submissionStatus({ participants: [] }) });
    expect(screen.queryByText(/submitted|unavailable/i)).toBeNull();
  });

  test.each(['reconnecting', 'offline', 'connecting', 'idle'])('marks the list stale while %s', (status) => {
    show({ connection: { status } });
    expect(screen.getByText('Last updated before the connection dropped')).toBeInTheDocument();
    const dot = screen.getByText('3 active').previousElementSibling;
    expect(dot).toHaveClass('csr-dot-stale');
    expect(dot).not.toHaveClass('csr-dot-active');
  });

  test('has an empty state and a waiting state', () => {
    const { rerender } = show({ roster: roster({ participants: [], activeCount: 0 }), submission: null });
    expect(screen.getByText('0 active')).toBeInTheDocument();
    expect(screen.getByText('No one is here yet.')).toBeInTheDocument();
    expect(rows()).toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<ParticipantRoster roster={null} selfId="p2" connection={live} submission={null} onRemove={() => {}} />);
    expect(screen.getByText('Waiting for the participant list…')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('the heading can take focus from the page', () => {
    const headingRef = createRef();
    show({ headingRef });
    expect(headingRef.current).toBe(screen.getByRole('heading', { name: 'Participants' }));
    expect(headingRef.current).toHaveAttribute('tabindex', '-1');
  });
});

describe('More and Show less', () => {
  test.each([1, 2, 3])('with %i people everybody shows and there is no More button', (count) => {
    render(people(count));
    expect(rows()).toHaveLength(count);
    expect(screen.getByText(`${count} active`)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  test.each([[4, 1], [5, 2], [23, 20]])('with %i people three show and More (%i) opens the rest in place', async (count, more) => {
    render(people(count));
    expect(names()).toEqual(numbered(1, 2, 3));
    const toggle = button(`More (${more})`);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', list().id);
    await userEvent.click(toggle);
    expect(rows()).toHaveLength(count);
    expect(toggle).toBe(button('Show less'));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveFocus();
    await userEvent.click(toggle);
    expect(names()).toEqual(numbered(1, 2, 3));
    expect(button(`More (${more})`)).toHaveAttribute('aria-expanded', 'false');
  });

  test('More and Show less start flush with the avatars', async () => {
    render(people(5));
    expect(button('More (2)')).toHaveClass('csr-btn-flush');
    await userEvent.click(button('More (2)'));
    expect(button('Show less')).toHaveClass('csr-btn-flush');
  });

  test('starts short again after five people drop to three and rise to four', async () => {
    const { rerender } = render(people(5));
    await userEvent.click(button('More (2)'));
    expect(rows()).toHaveLength(5);
    rerender(people(3));
    expect(screen.queryByRole('button')).toBeNull();
    expect(rows()).toHaveLength(3);
    rerender(people(4));
    expect(button('More (1)')).toHaveAttribute('aria-expanded', 'false');
    expect(rows()).toHaveLength(3);
  });

  test('stays open while the count moves above three', async () => {
    const { rerender } = render(people(5));
    await userEvent.click(button('More (2)'));
    rerender(people(7));
    expect(button('Show less')).toHaveAttribute('aria-expanded', 'true');
    expect(rows()).toHaveLength(7);
  });

  test('someone reconnecting always shows, marked, and is not counted', async () => {
    render(<ParticipantRoster roster={crowd(7, { away: [2, 6] })} selfId="id-1" connection={live} submission={null} />);
    expect(screen.getByText('5 active')).toBeInTheDocument();
    // The first three active people are 1, 3 and 4. Roster order is kept.
    expect(names()).toEqual(numbered(1, 2, 3, 4, 6));
    expect(rows()[1]).toHaveTextContent('Reconnecting…');
    expect(rows()[4]).toHaveTextContent('Reconnecting…');
    await userEvent.click(button('More (2)'));
    expect(names()).toEqual(numbered(1, 2, 3, 4, 5, 6, 7));
  });

  test('three active with others reconnecting needs no More button', () => {
    render(<ParticipantRoster roster={crowd(5, { away: [4, 5] })} selfId="id-1" connection={live} submission={null} />);
    expect(screen.getByText('3 active')).toBeInTheDocument();
    expect(rows()).toHaveLength(5);
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('duplicate names stay apart by their display names', () => {
    const twins = crowd(3);
    twins.participants[1] = { ...twins.participants[1], name: 'Sam', displayName: 'Sam' };
    twins.participants[2] = { ...twins.participants[2], name: 'Sam', displayName: 'Sam (2)' };
    render(<ParticipantRoster roster={twins} selfId="id-3" connection={live} submission={null} />);
    expect(rows()[1]).not.toHaveTextContent('(you)');
    expect(rows()[2]).toHaveTextContent('Sam (2) (you)');
  });

  describe('a list taller than its box', () => {
    const sizes = (scrollHeight, clientHeight) => {
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(clientHeight);
    };
    afterEach(() => vi.restoreAllMocks());

    test('can be reached with the keyboard', () => {
      sizes(900, 300);
      render(people(20));
      expect(list()).toHaveAttribute('tabindex', '0');
      expect(list()).toHaveClass('csr-names');
    });

    test('adds no tab stop while everything fits', () => {
      sizes(120, 300);
      render(people(3));
      expect(list()).not.toHaveAttribute('tabindex');
    });
  });
});

describe('Remove', () => {
  test('is offered only when the page passes onRemove', () => {
    render(people(5));
    expect(button('Remove')).toBeNull();
  });

  test('is one compact button that opens a dialog, with nothing on the rows', async () => {
    const onRemove = vi.fn();
    render(people(5, { onRemove }));
    const remove = button('Remove');
    expect(remove).toHaveClass('csr-btn-danger-soft');
    expect(remove).toHaveAttribute('aria-haspopup', 'dialog');
    expect(remove.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    for (const row of rows()) expect(within(row).queryByRole('button')).toBeNull();
    // Same line as More.
    expect(remove.parentElement).toBe(button('More (2)').parentElement);
    await userEvent.click(remove);
    expect(onRemove).toHaveBeenCalledOnce();
  });

  test('stays at the right without More', () => {
    render(people(2, { onRemove: () => {} }));
    expect(button('More (1)')).toBeNull();
    expect(button('Remove')).toHaveClass('ml-auto');
    expect(button('Remove')).toBeEnabled();
  });

  test('is disabled with nobody else to remove', () => {
    render(people(1, { onRemove: () => {} }));
    expect(button('Remove')).toBeDisabled();
  });

  test('counts someone reconnecting as removable', () => {
    render(<ParticipantRoster roster={crowd(2, { away: [2] })} selfId="id-1" connection={live} submission={null} onRemove={() => {}} />);
    expect(screen.getByText('1 active')).toBeInTheDocument();
    expect(button('Remove')).toBeEnabled();
  });
});
