// Serves the built client. Only files found under the client folder can be requested, so no request
// path is ever turned into a file path.
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.wasm': 'application/wasm', '.zip': 'application/zip', '.gz': 'application/gzip',
  // Character tables and fonts for reading PDFs.
  '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.ttf', '.wasm']);

// The build puts the workers that run a learner's program or read a host's file in this folder. Programs may run there, and
// every request is refused, so a program copied from a classmate can reach neither this server nor any other.
const RUNNER_FOLDER = '/assets/runner/';
const RUNNER_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'", "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'", "connect-src 'none'", "worker-src 'none'",
    "base-uri 'none'", "frame-ancestors 'none'",
  ].join('; '),
};

/** The compressed file. It is read in pieces, so a large one is never in memory twice. */
async function compress(file) {
  const pieces = [];
  await pipeline(createReadStream(file), createGzip(), async (output) => { for await (const piece of output) pieces.push(piece); });
  return Buffer.concat(pieces);
}
/** Everyone who asks shares one compression, also while it is still running. */
function zipped(entry) {
  entry.zipped ??= compress(entry.file).catch((error) => { entry.zipped = null; throw error; });
  return entry.zipped;
}

function scan(root) {
  const files = new Map();
  if (!existsSync(root)) return files;
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const extension = path.extname(entry.name).toLowerCase();
    if (!entry.isFile() || entry.name.startsWith('.') || !Object.hasOwn(TYPES, extension)) continue;
    const file = path.join(entry.parentPath, entry.name);
    const url = `/${path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/')}`;
    files.set(url, { file, extension, size: statSync(file).size, zipped: null });
  }
  return files;
}

export function createStaticFiles(root) {
  let files = scan(root);

  /** Answers GET and HEAD for a known file. Returns false when there is no such file. */
  return async function serve(request, response, pathname) {
    // A build that finishes after the server started is picked up on the next visit.
    if (pathname === '/' && !files.has('/index.html')) files = scan(root);
    // Only the exact address of a file is known here. Any other spelling of it is not found.
    const entry = files.get(pathname === '/' ? '/index.html' : pathname);
    if (!entry) return false;
    const headers = {
      ...(pathname.startsWith(RUNNER_FOLDER) ? RUNNER_HEADERS : {}),
      'Content-Type': TYPES[entry.extension],
      // Names under /assets/ contain a hash of their content.
      'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      Vary: 'Accept-Encoding',
    };
    if (COMPRESSIBLE.has(entry.extension) && entry.size > 1024 && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')) {
      const body = await zipped(entry);
      response.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': body.length });
      response.end(request.method === 'HEAD' ? undefined : body);
      return true;
    }
    response.writeHead(200, { ...headers, 'Content-Length': entry.size });
    if (request.method === 'HEAD') { response.end(); return true; }
    createReadStream(entry.file).on('error', () => response.destroy()).pipe(response);
    return true;
  };
}
