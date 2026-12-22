// Monaco's editor worker, plus a note to the page that the script arrived and ran.
import 'monaco-editor/editor/editor.worker.js';
import { WORKER_LOADED } from './monacoAssets.js';

self.postMessage(WORKER_LOADED);
