import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';

const NO_FOCUS = ['test', 'it', 'describe'].flatMap((object) => ['only', 'skip', 'todo', 'fixme'].map((property) => ({
  object, property, message: 'Every test must run.',
})));

export default [
  { ignores: ['**/node_modules/', '**/dist/', '.venv/', '.verify/', 'study-kit/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,jsx}'],
    languageOptions: { ecmaVersion: 2025, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: globals.node },
    rules: {
      'no-restricted-properties': ['error', ...NO_FOCUS],
      'no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_' }],
      'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error', eqeqeq: ['error', 'always'],
    },
  },
  {
    files: ['client/src/**/*.{js,jsx}', 'tests/fixtures/modules/**/*.{js,jsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error',
      'no-restricted-imports': ['error', { patterns: [
        { group: ['**/docs/units/**', '**/server/**', '**/study-kit/**'], message: 'Private or server-only content cannot reach the browser.' },
      ] }],
      'no-restricted-syntax': ['error', { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: 'Treat code and output as untrusted text.' }],
    },
  },
  {
    // Exactly one module may open a socket.
    files: ['client/src/**/*.{js,jsx}'], ignores: ['client/src/core/wsClient.js', '**/*.test.{js,jsx}'],
    rules: { 'no-restricted-globals': ['error', { name: 'WebSocket', message: 'Use core/wsClient.js.' }] },
  },
  {
    // The one place that evaluates a learner's program: a worker in that learner's own browser, without network access.
    files: ['client/src/core/javascriptRunner.js'],
    languageOptions: { globals: globals.worker },
    rules: { 'no-eval': 'off' },
  },
  { files: ['client/src/core/pythonRunner.js'], languageOptions: { globals: globals.worker } },
  {
    files: ['server/src/**/*.js'], ignores: ['**/*.test.js'],
    rules: { 'no-console': 'error' },
  },
  { files: ['**/*.test.{js,jsx}', 'tests/**'], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
];
