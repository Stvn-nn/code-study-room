// Fixture for scoped builds.
export default function QrJoinModal({ open, code }) {
  return open ? <p>{code}</p> : null;
}
