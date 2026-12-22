// One JSON line per event. Errors are reduced to their type and code locations, because messages can
// quote learner code, private tests or credentials.
const PLAIN = new Set(['string', 'number', 'boolean']);
const safe = (details = {}) => Object.fromEntries(Object.entries(details).filter(([, v]) => PLAIN.has(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) : v]));

export function describeError(error) {
  const frames = String(error?.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 6).map((l) => l.trim());
  return { error: error?.name ?? 'Error', ...(typeof error?.code === 'string' ? { code: error.code } : {}), at: frames };
}

export function createLogger(write = (line) => process.stdout.write(`${line}\n`)) {
  const log = (level, event, details) => write(JSON.stringify({ time: new Date().toISOString(), level, event, ...details }));
  return {
    info: (event, details) => log('info', event, safe(details)),
    warn: (event, details) => log('warn', event, safe(details)),
    error: (event, error, details) => log('error', event, { ...safe(details), ...describeError(error) }),
  };
}
