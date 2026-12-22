// The JavaScript worker: one program, then the page ends it. The server serves this folder with a
// policy that allows evaluation and refuses every network request, which is the real boundary.
import { startProgram } from './nodeProgram.js';

const post = self.postMessage.bind(self);

self.addEventListener('message', ({ data }) => {
  if (data?.type !== 'case') return;
  const { source, input, caseMs, printedBytes } = data;
  startProgram(self, { source, input, caseMs, printedBytes, post, evaluate: (code) => (0, eval)(code) });
}, { once: true });

post({ type: 'ready' });
