import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const node = (name, include) => ({ test: { name, include, environment: 'node', testTimeout: 15_000 } });
const dom = (name, include) => ({
  plugins: [react()],
  test: { name, include, environment: 'jsdom', setupFiles: ['tests/setup-dom.js'], testTimeout: 15_000 },
});

export default defineConfig({
  test: {
    // Three worktrees may verify at once, so each run stays small.
    maxWorkers: 4,
    allowOnly: false, passWithNoTests: false,
    projects: [
      node('shared', ['shared/test/**/*.test.js']),
      node('contract', ['tests/contract/**/*.test.js']),
      node('backend', ['server/src/**/*.test.js']),
      dom('core', ['client/src/core/*.test.{js,jsx}']),
      // The study file reader runs its real engines, which need no page.
      node('reader', ['client/src/core/reader/**/*.test.js']),
      dom('features', ['client/src/features/**/*.test.{js,jsx}', 'client/src/styles/**/*.test.js']),
      dom('app', ['tests/app/**/*.test.jsx']),
    ],
  },
});
