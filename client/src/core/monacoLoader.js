import { useEffect, useState } from 'react';

let loading = null;

export function loadMonaco() {
  loading ??= import('./monacoSetup.js').catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** { status: 'loading' | 'ready' | 'error', kit }. Loads only once `wanted` is true. */
export function useMonaco(wanted = true) {
  const [result, setResult] = useState({ status: 'loading', kit: null });
  useEffect(() => {
    if (!wanted) return undefined;
    let current = true;
    loadMonaco().then(
      (kit) => { if (current) setResult({ status: 'ready', kit }); },
      () => { if (current) setResult({ status: 'error', kit: null }); },
    );
    return () => { current = false; };
  }, [wanted]);
  return result;
}
