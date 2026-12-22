// Environment handling. Every unsafe production setting stops the server before it listens.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { BROWSER_LIMITS } from '@codestudy/shared';
import { LOOPBACK } from './http.js';

export function readServerConfig(env) {
  const production = env.NODE_ENV === 'production';
  let publicOrigin = null;
  let loopbackOnly = true;
  if (env.PUBLIC_ORIGIN) {
    let url;
    try { url = new URL(env.PUBLIC_ORIGIN); } catch { throw new Error('PUBLIC_ORIGIN is not a valid address.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username) {
      throw new Error('PUBLIC_ORIGIN must be only a scheme, host and port, for example https://study.example.');
    }
    loopbackOnly = LOOPBACK.has(url.hostname);
    if (production && url.protocol !== 'https:' && !loopbackOnly) throw new Error('PUBLIC_ORIGIN must use HTTPS in production.');
    publicOrigin = url.origin;
  } else if (production) throw new Error('Set PUBLIC_ORIGIN in production.');
  if (!['', 'on', 'off'].includes(env.BROWSER_RUN ?? '')) throw new Error('BROWSER_RUN must be "on" or "off".');
  const uploadsEnabled = env.UPLOADS_ENABLED ? env.UPLOADS_ENABLED === 'true' : !production;
  return {
    production, publicOrigin, loopbackOnly,
    port: Number(env.PORT || 4180), host: env.HOST || '127.0.0.1',
    browserRun: env.BROWSER_RUN !== 'off',
    // Document reading runs a parser on this computer, so production needs a separate promise of isolation.
    uploadsEnabled: uploadsEnabled && (!production || env.UPLOADS_ISOLATED === 'true'),
  };
}

/** The request's Origin must be the public address. Outside production any loopback address works too. */
export function originAllowed(origin, { production, publicOrigin }) {
  if (typeof origin !== 'string' || !origin) return false;
  if (publicOrigin && origin === publicOrigin) return true;
  if (production) return false;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && LOOPBACK.has(url.hostname) && url.origin === origin;
  } catch { return false; }
}

export function commandOnPath(name, env) {
  const names = process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name];
  return (env.PATH ?? env.Path ?? process.env.PATH ?? '').split(path.delimiter).filter(Boolean).some((dir) => names.some((n) => existsSync(path.join(dir, n))));
}

/** Timings only the server uses. createApp merges `timings` over these as well. */
export const SERVER_TIMINGS = Object.freeze({
  runnerPollMs: 400, runnerPollMaxMs: 1500, runnerRequestMs: 10_000, runnerJobMs: 60_000, browserJobMs: BROWSER_LIMITS.jobMs,
  parserWallMs: 55_000, aiRequestMs: 280_000,
});
