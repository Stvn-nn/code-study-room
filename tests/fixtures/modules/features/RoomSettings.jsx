// Fixture for scoped builds.
export default function RoomSettings({ open, children }) {
  return open ? <div>{children}</div> : null;
}
