// Monaco fetches its worker and icon font the first time it needs them. Both are fetched before the
// editor is declared ready, so a connection that drops during a lesson cannot fail them later.
export const WORKER_LOADED = 'csr:worker-loaded';

/** Resolves when `promise` settles, or after `ms` if it never does. */
export function atMost(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = () => { clearTimeout(timer); resolve(); };
    promise.then(done, done);
  });
}

export function loadIconFont(fonts) {
  const icons = [...(fonts ?? [])].filter((face) => face.family.includes('codicon'));
  return Promise.allSettled(icons.map((face) => face.load()));
}

/** Starts one worker now and hands it to Monaco when asked. */
export function prepareWorker(create) {
  let spare = null;
  let loaded = false;
  const ready = new Promise((resolve) => {
    let first;
    try {
      first = create();
    } catch {
      resolve();
      return;
    }
    spare = first;
    first.addEventListener('message', ({ data }) => {
      if (data !== WORKER_LOADED) return;
      loaded = true;
      resolve();
    });
    first.addEventListener('error', (event) => {
      if (loaded) return; // a fault in a running worker is Monaco's to report
      event.preventDefault();
      first.terminate();
      spare = null;
      resolve();
    });
  });
  return {
    ready,
    getWorker() {
      // Monaco answers a throw by doing the same work on the page, which needs nothing more.
      if (!loaded) throw new Error('The editor worker did not load.');
      // A later worker comes from the browser cache: built assets are served as immutable.
      const worker = spare ?? create();
      spare = null;
      return worker;
    },
  };
}
