// Monaco with only what the six practice languages and plain text need, bundled by Vite.
// Loaded on demand through monacoLoader.js so the lobby stays light. No CDN.
import * as monaco from 'monaco-editor/editor/editor.api.js';
import EditorWorker from './monacoWorker.js?worker';
import { TabFocus } from 'monaco-editor/editor/browser/config/tabFocus.js';

import 'monaco-editor/features/bracketMatching/register.js';
import 'monaco-editor/features/caretOperations/register.js';
import 'monaco-editor/features/clipboard/register.js';
import 'monaco-editor/features/codeEditor/register.js';
import 'monaco-editor/features/codicon/register.js';
import 'monaco-editor/features/comment/register.js';
import 'monaco-editor/features/contextmenu/register.js';
import 'monaco-editor/features/cursorUndo/register.js';
import 'monaco-editor/features/diffEditor/register.js';
import 'monaco-editor/features/find/register.js';
import 'monaco-editor/features/folding/register.js';
import 'monaco-editor/features/indentation/register.js';
import 'monaco-editor/features/lineSelection/register.js';
import 'monaco-editor/features/linesOperations/register.js';
import 'monaco-editor/features/multicursor/register.js';
import 'monaco-editor/features/readOnlyMessage/register.js';
import 'monaco-editor/features/smartSelect/register.js';
import 'monaco-editor/features/toggleTabFocusMode/register.js';
import 'monaco-editor/features/tokenization/register.js';
import 'monaco-editor/features/wordOperations/register.js';

import { atMost, loadIconFont, prepareWorker } from './monacoAssets.js';
import { registerLanguages } from './monacoLanguages.js';

registerLanguages(monaco.languages);

const PATIENCE_MS = 10_000; // a request that never ends must not keep the editor closed

const worker = prepareWorker(() => new EditorWorker());
self.MonacoEnvironment = { getWorker: worker.getWorker };

/** Settles once nothing more is left to fetch. It never rejects. */
export const ready = atMost(Promise.all([worker.ready, loadIconFont(document.fonts)]), PATIENCE_MS);

// Whether Tab moves focus instead of indenting. Monaco keeps one setting for every editor.
export const tabMovesFocus = () => TabFocus.getTabFocusMode();
export const setTabMovesFocus = (on) => TabFocus.setTabFocusMode(on);
export const onTabMovesFocus = (listener) => TabFocus.onDidChangeTabFocus(listener);
export { monaco };
