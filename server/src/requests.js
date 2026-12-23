// Reading request bodies and writing JSON replies.
import { RoomError } from '@codestudy/shared';

const STATUS = {
  PAYLOAD_INVALID: 400, MATERIAL_REJECTED: 400, UNAUTHENTICATED: 401, FORBIDDEN_ROLE: 403, UPLOADS_DISABLED: 403,
  ROOM_NOT_FOUND: 404, ROOM_EXPIRED: 404, NOT_FOUND: 404, STALE_REVISION: 409, STALE_ROUND: 409, REVIEW_REQUIRED: 409,
  CONSENT_REQUIRED: 409, PAYLOAD_TOO_LARGE: 413, RATE_LIMITED: 429, AI_UNAVAILABLE: 503, RUNNER_UNAVAILABLE: 503, INTERNAL: 503,
};

export function sendJson(response, value, status = 200, headers = {}) {
  const body = Buffer.from(JSON.stringify(value));
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': body.length, ...headers });
  response.end(body);
}

export function sendError(request, response, error) {
  if (response.headersSent) { response.destroy(); return; }
  const status = STATUS[error.code] ?? 400;
  // An unread body would otherwise be mistaken for the next request on this connection.
  const unread = !request.complete && request.method !== 'GET';
  sendJson(response, { error: error.toJSON() }, status, unread ? { Connection: 'close' } : {});
  if (unread) {
    request.resume();
    setTimeout(() => request.destroy(), 1000).unref();
  }
}

export async function readBody(request, maxBytes) {
  if (Number(request.headers['content-length']) > maxBytes) throw new RoomError('PAYLOAD_TOO_LARGE');
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) throw new RoomError('PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Take in and forget what is still arriving, up to a limit. A browser that is still sending when the
 * connection closes shows a network error instead of the reply, so do this before refusing a large body.
 */
export async function discardBody(request, maxBytes) {
  if (request.complete || Number(request.headers['content-length']) > maxBytes) return;
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) return;
  }
}

/** A JSON object body checked against a schema from the shared contract. */
export async function readJsonBody(request, schema, maxBytes) {
  const body = await readBody(request, maxBytes);
  let value;
  try { value = JSON.parse(body.length ? body.toString('utf8') : '{}'); } catch { throw new RoomError('PAYLOAD_INVALID'); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new RoomError('PAYLOAD_INVALID');
  return parsed.data;
}
