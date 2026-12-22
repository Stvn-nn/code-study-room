import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { LONG_NAME, roster, submissionStatus } from '../../../tests/fixtures/views.js';
import ParticipantRoster from './ParticipantRoster.jsx';

const live = { status: 'live' };
const show = (props) => render(
  <ParticipantRoster roster={roster()} selfId="p2" connection={live} submission={submissionStatus()} {...props} />,
);
const rows = () => within(screen.getByRole('list', { name: 'Participant names' })).getAllByRole('listitem');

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
    expect(host).toHaveTextContent('Sam · Host');
    expect(me).toHaveTextContent('Sam (2) · You');
    expect(long).toHaveTextContent(LONG_NAME);
    expect(away).toHaveTextContent('Rui');
    expect(away).toHaveTextContent('Reconnecting…');
    expect(long).not.toHaveTextContent('Reconnecting');
    expect(rows()).toHaveLength(4);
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
    rerender(<ParticipantRoster roster={null} selfId="p2" connection={live} submission={null} />);
    expect(screen.getByText('Waiting for the participant list…')).toBeInTheDocument();
  });
});
