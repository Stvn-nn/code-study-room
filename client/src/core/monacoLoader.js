import { useEffect, useState } from 'react';
import { TRACE_LANGUAGE } from '@codestudy/shared';

export const MONACO_LANGUAGE = {
  Python: 'python', Java: 'java', 'C++': 'cpp', C: 'c', JavaScript: 'javascript', 'C#': 'csharp',
  TypeScript: 'typescript', Go: 'go', Ruby: 'ruby', PHP: 'php', Kotlin: 'kotlin', Swift: 'swift', Rust: 'rust',
  [TRACE_LANGUAGE]: 'plaintext',
};

let loading = null;

export function loadMonaco() {
  loading ??= import('./monacoSetup.js').then(async (kit) => {
    await kit.ready;
    return kit;
  }).catch((error) => {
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
