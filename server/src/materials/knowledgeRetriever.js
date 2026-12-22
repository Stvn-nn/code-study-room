// Lexical retrieval over approved units and over the pages an item came from. No model is involved,
// so every result can point to the invariant or the page it was found on.

const STOP = new Set(('a an and any are as at be been but by can do does each for from has have her his how if in into is it its '
  + 'may more most must no not of on one only or our out over same she should so some such than that the their them then there these '
  + 'they this to two up use used using was we were what when where which while who will with would write you your read print '
  + 'given return program function value values input output line lines number numbers integer integers').split(' '));

/** Fold simple English endings so "loops" meets "loop" and "sorted" meets "sort". */
function stem(word) {
  if (word.length < 4) return word;
  return word.replace(/(?:ies)$/, 'y').replace(/(?:sses)$/, 'ss').replace(/(?<=[^s])s$/, '')
    .replace(/(?<=\w{3})(?:ing|ed)$/, '').replace(/([bdglmnprt])\1$/, '$1');
}

export function tokenize(text) {
  return (String(text).toLowerCase().match(/[a-z][a-z0-9+#]*/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

const counts = (tokens) => { const map = new Map(); for (const t of tokens) map.set(t, (map.get(t) ?? 0) + 1); return map; };

/** BM25 over a small set of { tokens, ... } documents, best first. Documents that share nothing are left out. */
export function rank(query, documents) {
  const terms = new Set(tokenize(query));
  const total = documents.length;
  if (!terms.size || !total) return [];
  const average = documents.reduce((sum, d) => sum + d.tokens.length, 0) / total || 1;
  const indexed = documents.map((document) => ({ document, counts: counts(document.tokens) }));
  const weight = new Map([...terms].map((term) => {
    const holding = indexed.filter((d) => d.counts.has(term)).length;
    return [term, Math.log(1 + (total - holding + 0.5) / (holding + 0.5))];
  }));
  return indexed.map(({ document, counts: found }) => {
    let score = 0;
    for (const term of terms) {
      const n = found.get(term) ?? 0;
      if (n) score += weight.get(term) * (n * 2.2) / (n + 1.2 * (0.25 + 0.75 * document.tokens.length / average));
    }
    return { document, score };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
}

/** Clearly best, or null. A narrow lead is treated as no answer. */
export function clearWinner(results, lead = 1.2) {
  if (!results.length) return null;
  return results.length === 1 || results[0].score >= results[1].score * lead ? results[0] : null;
}

export function createRetriever(units) {
  const repeat = (text, times) => Array.from({ length: times }, () => text).join(' ');
  const topics = units.map((unit) => ({
    unitId: unit.id,
    tokens: tokenize([
      repeat(`${unit.title} ${unit.keywords.join(' ')}`, 3), unit.concept,
      ...unit.invariants.map((i) => i.statement), ...unit.exercises.map((e) => e.title),
    ].join(' ')),
  }));
  const invariants = units.flatMap((unit) => unit.invariants.map((i) => ({
    unitId: unit.id, invariantId: i.id, statement: i.statement, explanation: i.explanation,
    tokens: tokenize(`${i.statement} ${i.statement} ${i.explanation}`),
  })));

  return {
    /** Units ordered by how well they match a text. */
    topics: (query) => rank(query, topics).map(({ document, score }) => ({ unitId: document.unitId, score })),

    /** Curated invariants, optionally within one unit. */
    invariants(query, { unitId, limit = 3 } = {}) {
      const scope = unitId ? invariants.filter((i) => i.unitId === unitId) : invariants;
      return rank(query, scope).slice(0, limit).map(({ document: { tokens: _tokens, ...rest }, score }) => ({ ...rest, score }));
    },

    /** Passages from an item's own pages. Each keeps its page number. */
    passages(query, pages, { limit = 3 } = {}) {
      const parts = pages.flatMap(({ number, text }) => text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean)
        .map((t) => ({ page: number, text: t, tokens: tokenize(t) })));
      return rank(query, parts).slice(0, limit).map(({ document: { page, text }, score }) => ({ page, text, score }));
    },
  };
}
