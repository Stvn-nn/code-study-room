// Fixture for scoped builds.
export default function QuestionPanel({ session }) {
  return <section aria-label="Question fixture"><p>{session.round.exercise.prompt}</p></section>;
}
