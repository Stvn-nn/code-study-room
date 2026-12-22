// Small bounded-HTTP helpers for calls to outside services.
export const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** HTTPS is required for every remote service. Plain HTTP is allowed on this computer only. */
export function serviceUrl(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${name} is not a valid URL.`); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) {
    throw new Error(`${name} must use HTTPS.`);
  }
  if (url.username || url.password) throw new Error(`${name} must not contain credentials.`);
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** Read a JSON body without buffering more than `maxBytes`. */
export async function readJson(response, maxBytes) {
  if (!response.body) return JSON.parse(await response.text());
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error('The reply was too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
