// Fixture for scoped builds.
export default function CodeWorkspace({ session, feedback }) {
  return <section aria-label="Workspace fixture"><p>{session.round.exercise.prompt}</p>{feedback}</section>;
}
