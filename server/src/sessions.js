// Server-issued browser identity. The cookie holds a random value and only its hash is kept here.
import { createHash, randomBytes } from 'node:crypto';

const COOKIE = 'csr_session';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hash = (token) => createHash('sha256').update(token).digest('base64url');

export function createSessions({ now = Date.now, idleMs = 12 * 60 * 60_000, max = 20_000, inUse = () => false, secure = false } = {}) {
  const known = new Map(); // hash -> last use

  function tokenFrom(cookieHeader) {
    for (const part of String(cookieHeader ?? '').split(';')) {
      const at = part.indexOf('=');
      if (at > 0 && part.slice(0, at).trim() === COOKIE) {
        const value = part.slice(at + 1).trim();
        if (TOKEN.test(value)) return value;
      }
    }
    return null;
  }

  return {
    /** The session hash for a request, or null when the server did not issue its cookie. */
    find(request) {
      const token = tokenFrom(request.headers.cookie);
      const id = token && hash(token);
      if (!id || !known.has(id)) return null;
      // Moving it to the end keeps the oldest first for eviction.
      known.delete(id);
      known.set(id, now());
      return id;
    },
    /** Create a session and return the Set-Cookie value. */
    issue() {
      if (known.size >= max) {
        for (const id of known.keys()) if (!inUse(id)) { known.delete(id); break; }
        if (known.size >= max) return null;
      }
      const token = randomBytes(32).toString('base64url');
      known.set(hash(token), now());
      return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${secure ? '; Secure' : ''}`;
    },
    sweep() {
      const limit = now() - idleMs;
      for (const [id, last] of known) if (last < limit && !inUse(id)) known.delete(id);
    },
    size: () => known.size,
  };
}
