import { useCallback, useEffect, useRef, useState } from 'react';

const PAUSE = 800;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dirty = (draft) => Boolean(draft) && !same(draft.value, draft.sent);

/**
 * Local edits over server values. An edit is saved after a short pause, on flush and on unmount,
 * and stays on screen until the server value moves past it, so a re-render never loses typing.
 * `save(key, value)` resolves to null or false when it did not work.
 */
export function useDrafts(server, save) {
  const store = useRef({});
  const [drafts, setDrafts] = useState({});
  const timers = useRef({});
  const sending = useRef({});
  const saver = useRef(save);
  useEffect(() => { saver.current = save; }, [save]);

  const put = useCallback((key, draft) => {
    const next = { ...store.current };
    if (draft) next[key] = draft;
    else delete next[key];
    store.current = next;
    setDrafts(next);
  }, []);

  const flush = useCallback(async (key) => {
    clearTimeout(timers.current[key]);
    // One save per field at a time, in order.
    while (sending.current[key]) await sending.current[key];
    const draft = store.current[key];
    if (!dirty(draft)) return true;
    const { value } = draft;
    const attempt = async () => {
      try {
        const result = await saver.current(key, value);
        return result !== null && result !== false;
      } catch {
        return false;
      }
    };
    const run = attempt().then((ok) => {
      if (ok && store.current[key]) put(key, { ...store.current[key], sent: value });
      return ok;
    });
    sending.current[key] = run;
    try {
      return await run;
    } finally {
      delete sending.current[key];
    }
  }, [put]);

  // Includes discarded fields that are still being sent, so a later request cannot overtake them.
  const flushAll = useCallback(async () => {
    const keys = new Set([...Object.keys(store.current), ...Object.keys(sending.current)]);
    return (await Promise.all([...keys].map(flush))).every(Boolean);
  }, [flush]);

  const discard = useCallback((key) => {
    clearTimeout(timers.current[key]);
    put(key, null);
  }, [put]);

  useEffect(() => () => {
    // Closing the dialog or switching questions must not drop the last words typed.
    Object.values(timers.current).forEach(clearTimeout);
    for (const [key, draft] of Object.entries(store.current)) {
      if (dirty(draft)) Promise.resolve(saver.current(key, draft.value)).catch(() => {});
    }
    store.current = {};
  }, []);

  const value = (key) => {
    const draft = drafts[key];
    if (!draft || (!dirty(draft) && !same(server[key], draft.base))) return server[key];
    return draft.value;
  };

  const change = (key, next) => {
    const draft = store.current[key];
    const fresh = !draft || (!dirty(draft) && !same(server[key], draft.base));
    put(key, fresh ? { value: next, sent: server[key], base: server[key] } : { ...draft, value: next });
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => flush(key), PAUSE);
  };

  return { value, change, flush, flushAll, discard };
}
