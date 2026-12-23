// Fixture for scoped builds.
export default function RemoveParticipants({ open, roster }) {
  return open ? <p>{roster.participants.length}</p> : null;
}
