import { expect, test, vi } from 'vitest';
import { loadMonaco } from './monacoLoader.js';

const gate = vi.hoisted(() => {
  let open;
  const ready = new Promise((resolve) => { open = resolve; });
  return { ready, open: () => open() };
});
vi.mock('./monacoSetup.js', () => ({ ready: gate.ready, monaco: {} }));

test('the editor is not ready until what it needs later has already arrived', async () => {
  const done = vi.fn();
  const loading = loadMonaco().then(done);
  await import('./monacoSetup.js');
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  expect(done).not.toHaveBeenCalled();
  gate.open();
  await loading;
  expect(done).toHaveBeenCalled();
});
