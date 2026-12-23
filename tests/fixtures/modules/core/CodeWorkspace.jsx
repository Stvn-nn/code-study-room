// Fixture for scoped builds.
export default function CodeWorkspace({ language, feedback, compare }) {
  return <section aria-label="Workspace fixture"><p>{language}</p>{feedback}{compare}</section>;
}
