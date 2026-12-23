// HTTP endpoints for the host's private sources, under /api/rooms/:roomId.
import {
  ConsentSchema, ItemPatchSchema, MaterialUploadSchema, PackPatchSchema, PackVariantSchema, PreparePackSchema, RereadSchema, RoomError,
} from '@codestudy/shared';
import { createRateLimiter } from '../rateLimiter.js';
import { discardBody, readJsonBody, sendJson } from '../requests.js';

const RegenerateSchema = ConsentSchema.extend({ level: PackVariantSchema.shape.level });
const REQUESTS_PER_MINUTE = 300;
// Bodies are held in memory while they arrive, so only a few may arrive at once.
const UPLOADS_AT_ONCE = 12;
const UPLOADS_AT_ONCE_PER_ROOM = 4;

export function createMaterialRoutes({ store, gateway, limits, now = Date.now }) {
  const rate = createRateLimiter({ perMinute: REQUESTS_PER_MINUTE, now });
  const arriving = new Map(); // roomId -> uploads whose body is still arriving
  const allArriving = () => [...arriving.values()].reduce((sum, n) => sum + n, 0);

  function requireOwner(session, roomId) {
    if (!session) throw new RoomError('UNAUTHENTICATED');
    // Unknown rooms, other people's rooms and rooms the host left all look the same.
    if (!gateway.member(session, roomId)?.participant.isOwner) throw new RoomError('FORBIDDEN_ROLE');
  }

  /** Hold a place while the body arrives. */
  async function receive(request, roomId) {
    store.checkUpload(roomId);
    const own = arriving.get(roomId) ?? 0;
    if (own >= UPLOADS_AT_ONCE_PER_ROOM || allArriving() >= UPLOADS_AT_ONCE) throw new RoomError('RATE_LIMITED');
    arriving.set(roomId, own + 1);
    try { return await readJsonBody(request, MaterialUploadSchema, limits.materialBytes); } finally {
      const left = arriving.get(roomId) - 1;
      if (left) arriving.set(roomId, left); else arriving.delete(roomId);
    }
  }
  async function upload(request, response, { session, roomId }) {
    let value;
    try { value = await receive(request, roomId); } catch (error) {
      await discardBody(request, limits.materialBytes * 2);
      throw error;
    }
    // The room may have ended while the pages were arriving.
    requireOwner(session, roomId);
    sendJson(response, store.upload(roomId, value), 201);
  }

  /** Handles a request under /api/rooms/. Every path needs the room's owner. */
  return async function handle(request, response, url, session) {
    let parts;
    try { parts = url.pathname.split('/').slice(3).map(decodeURIComponent); } catch { throw new RoomError('PAYLOAD_INVALID'); }
    const [roomId, group, id, action, extra] = parts;
    requireOwner(session, roomId);
    if (!rate.take(session)) throw new RoomError('RATE_LIMITED');
    const body = async (schema, maxBytes = limits.messageBytes) => {
      const value = await readJsonBody(request, schema, maxBytes);
      requireOwner(session, roomId);
      return value;
    };
    const route = `${request.method} ${group}${id ? '/:id' : ''}${action ? `/${action}` : ''}`;
    if (parts.length <= 4) {
      switch (route) {
        case 'GET materials': return sendJson(response, store.view(roomId));
        case 'POST materials': return upload(request, response, { session, roomId });
        case 'DELETE materials': store.clear(roomId); return sendJson(response, { ok: true });
        case 'DELETE materials/:id': store.remove(roomId, id); return sendJson(response, { ok: true });
        case 'PATCH items/:id': return sendJson(response, store.patchItem(roomId, id, await body(ItemPatchSchema)));
        case 'POST items/:id/reparse': return sendJson(response, store.reparseItem(roomId, id, await body(RereadSchema, limits.materialBytes)));
        case 'POST items/:id/review': return sendJson(response, await store.reviewItem(roomId, id, await body(ConsentSchema)));
        case 'POST items/:id/packs': return sendJson(response, await store.preparePack(roomId, id, await body(PreparePackSchema)));
        case 'PATCH packs/:id': return sendJson(response, store.patchPack(roomId, id, await body(PackPatchSchema)));
        case 'POST packs/:id/regenerate': return sendJson(response, await store.regenerate(roomId, id, await body(RegenerateSchema)));
        default:
      }
    }
    if (route === 'GET materials/:id/pages' && parts.length === 5 && /^\d{1,3}$/.test(extra)) {
      const image = store.image(roomId, id, Number(extra));
      response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': image.length, 'Cache-Control': 'no-store' });
      return response.end(image);
    }
    throw new RoomError('NOT_FOUND');
  };
}
