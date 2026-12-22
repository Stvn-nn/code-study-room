/** Small text helpers for reviewing extracted questions. */

const ANSWER_LINE = /^\s*(?:solution|answer key|sample solution|answers?)\s*[:-]/im;

export const containsAnswer = (text) => ANSWER_LINE.test(text ?? '');
const ANSWER_REASON = /\banswer key\b|\b(?:possible|contains?|includes?)\b(?: an?| the)? (?:solution|answer)/i;
export const mentionsAnswer = (reasons) => reasons.some((reason) => ANSWER_REASON.test(reason));

/** Line by line difference, longest common subsequence. Items are { type, text }. */
export function lineDiff(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  // Far past any real question. Show both versions whole instead of building a huge table.
  if (a.length * b.length > 1_000_000) {
    return [...a.map((text) => ({ type: 'remove', text })), ...b.map((text) => ({ type: 'add', text }))];
  }
  const length = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      length[i][j] = a[i] === b[j] ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
    }
  }
  const lines = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ type: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (i < a.length && (j >= b.length || length[i + 1][j] >= length[i][j + 1])) {
      lines.push({ type: 'remove', text: a[i] });
      i += 1;
    } else {
      lines.push({ type: 'add', text: b[j] });
      j += 1;
    }
  }
  return lines;
}
