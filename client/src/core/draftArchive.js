// Private drafts. They stay in this browser: nothing here ever talks to the server.
import { TIMINGS } from '@codestudy/shared';

const DRAFT = 'csr:draft:';
const UNREADABLE = 'csr:unreadable:';
export const STORAGE_FULL = 'This browser’s storage is full or blocked, so your latest changes are not saved. Copy your code before closing this tab.';
export const DRAFT_UNREADABLE = 'A saved draft for this question could not be read. The starter code is shown, and the unreadable copy is kept in this browser.';

// Values that could not be written are held here, per storage, so switching questions loses nothing.
const held = new WeakMap();
const heldWithoutStorage = new Map();

export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const join = (parts) => parts.map(encodeURIComponent).join(':');
const keyOf = ({ roomId, participantId, roundId, exerciseId, language }) => (
  DRAFT + join([roomId, participantId, roundId, exerciseId, language])
);
const partsOf = (key) => {
  try {
    const [roomId, participantId, roundId, exerciseId, language] = key.slice(DRAFT.length).split(':').map(decodeURIComponent);
    return { roomId, participantId, roundId, exerciseId, language };
  } catch {
    return {};
  }
};

function decode(raw) {
  try {
    const value = JSON.parse(raw);
    return value && typeof value.source === 'string' && typeof value.updatedAt === 'number' ? value : null;
  } catch {
    return null;
  }
}

export function createDraftArchive({ storage = browserStorage(), now = () => Date.now() } = {}) {
  let memory = heldWithoutStorage;
  if (storage) {
    if (!held.has(storage)) held.set(storage, new Map());
    memory = held.get(storage);
  }

  function storedKeys(prefix) {
    const keys = [];
    try {
      for (let i = 0; i < (storage?.length ?? 0); i += 1) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) keys.push(key);
      }
    } catch {
      return keys;
    }
    return keys;
  }

  function write(key, record) {
    try {
      if (!storage) throw new Error('no storage');
      storage.setItem(key, JSON.stringify(record));
      memory.delete(key);
      return { ok: true, message: null };
    } catch {
      memory.set(key, record);
      return { ok: false, message: STORAGE_FULL };
    }
  }

  // Returns { record, unreadable }. Reading never changes storage: only `setAside` does.
  function load(key) {
    if (memory.has(key)) return { record: memory.get(key), unreadable: false };
    let raw;
    try {
      raw = storage?.getItem(key) ?? null;
    } catch {
      return { record: null, unreadable: false };
    }
    if (raw === null) return { record: null, unreadable: false };
    const record = decode(raw);
    return { record, unreadable: !record };
  }

  // Copy an unreadable entry aside before anything replaces it. False when there is no room for a copy.
  function setAside(key) {
    try {
      storage.setItem(UNREADABLE + key.slice(DRAFT.length), storage.getItem(key));
      storage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  let last = 0;
  const stamp = () => { last = Math.max(now(), last + 1); return last; };

  const allKeys = () => [...new Set([...storedKeys(DRAFT), ...memory.keys()])];

  function entries(match) {
    return allKeys()
      .map((key) => ({ key, ...partsOf(key) }))
      .filter(match)
      .map((entry) => ({ ...load(entry.key).record, ...entry }))
      .filter((entry) => typeof entry.source === 'string');
  }

  function remove(key) {
    memory.delete(key);
    try {
      storage?.removeItem(key);
    } catch {
      // Nothing else to do: the entry expires with its room.
    }
  }

  return {
    read: (id) => load(keyOf(id)).record,

    /**
     * Start showing a draft. Returns the source to display. A first visit stores the starter, so a
     * later collection can answer for this question. `readOnly` tabs never write.
     */
    open(id, { starter, title, level, unitTitle }, { readOnly = false } = {}) {
      const key = keyOf(id);
      const { record, unreadable } = load(key);
      const next = record
        ? { ...record, shownAt: stamp() }
        : { source: starter, untouched: true, title, level, unitTitle, updatedAt: stamp(), shownAt: stamp() };
      let written = { ok: true, message: null };
      if (!readOnly) {
        // Without a copy the original stays untouched, and this tab keeps its own version in memory.
        if (unreadable && !setAside(key)) memory.set(key, next);
        else written = write(key, next);
      }
      return { source: next.source, message: unreadable ? DRAFT_UNREADABLE : written.message };
    },

    save(id, { source, starter, title, level, unitTitle }) {
      const at = stamp();
      return write(keyOf(id), { source, untouched: source === starter, title, level, unitTitle, updatedAt: at, shownAt: at });
    },

    /** The draft the learner last had on screen for one question. */
    latestForRound({ roomId, participantId, roundId }) {
      const found = entries((e) => e.roomId === roomId && e.participantId === participantId && e.roundId === roundId)
        .sort((a, b) => (b.shownAt ?? b.updatedAt) - (a.shownAt ?? a.updatedAt));
      return found[0] ?? null;
    },

    /** Earlier drafts the learner actually changed, newest first. */
    list({ roomId, participantId }) {
      const seen = new Map();
      return entries((e) => e.roomId === roomId && e.participantId === participantId)
        .filter((e) => !e.untouched)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((e) => {
          const base = [e.unitTitle, e.level, e.language].filter(Boolean).join(' · ');
          const count = (seen.get(base) ?? 0) + 1;
          seen.set(base, count);
          return {
            key: e.key, label: count > 1 ? `${base} (${count})` : base, roundId: e.roundId,
            exerciseId: e.exerciseId, language: e.language, source: e.source, updatedAt: e.updatedAt,
          };
        });
    },

    /**
     * Hand the drafts of an earlier membership to a new one. Each keeps the question it was written
     * for, marked with the earlier membership, so it is listed as an earlier draft and never takes the
     * place of the starter the new membership begins with. Untouched starters are dropped.
     */
    moveDrafts(roomId, from, to) {
      for (const key of allKeys()) {
        const parts = partsOf(key);
        if (parts.roomId !== roomId || parts.participantId !== from) continue;
        const { record } = load(key);
        if (!record) continue; // an unreadable entry stays where it is
        if (record.untouched) {
          remove(key);
          continue;
        }
        const roundId = parts.roundId.includes('#') ? parts.roundId : `${parts.roundId}#${from}`;
        // Without room for the copy, this tab holds it and the stored original stays.
        if (write(keyOf({ ...parts, participantId: to, roundId }), record).ok) remove(key);
        else memory.delete(key);
      }
    },

    clearRoom(roomId) {
      const own = `${encodeURIComponent(roomId)}:`;
      for (const key of allKeys()) if (key.startsWith(DRAFT + own)) remove(key);
      for (const key of storedKeys(UNREADABLE + own)) remove(key);
    },

    /** Drop drafts older than any room can live. */
    cleanup() {
      const limit = now() - TIMINGS.roomLifetimeMs;
      for (const key of allKeys()) {
        const { record } = load(key);
        if (record && Math.max(record.updatedAt, record.shownAt ?? 0) < limit) remove(key);
      }
    },
  };
}
