// One-time, read-only server information. Room state never comes through here.
import { useEffect, useState } from 'react';
import { CatalogSchema, ConfigSchema } from '@codestudy/shared';

async function getJson(url, schema, signal) {
  const response = await fetch(url, { signal, credentials: 'same-origin' });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return schema.parse(await response.json());
}

export function useServerInfo() {
  const [info, setInfo] = useState({ status: 'loading', catalog: null, config: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getJson('/api/catalog', CatalogSchema, controller.signal),
      getJson('/api/config', ConfigSchema, controller.signal),
    ]).then(
      ([catalog, config]) => setInfo({ status: 'ready', catalog, config }),
      () => { if (!controller.signal.aborted) setInfo({ status: 'error', catalog: null, config: null }); },
    );
    return () => controller.abort();
  }, [attempt]);
  return { ...info, retry: () => { setInfo({ status: 'loading', catalog: null, config: null }); setAttempt((n) => n + 1); } };
}
