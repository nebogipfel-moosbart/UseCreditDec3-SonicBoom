/**
 * Reads a file the app ships with. A data: URL (the single-file build keeps its sound sets and
 * encoders as data URLs) is decoded here instead of fetched, because some pages may not fetch
 * data: URLs: inside Claude an artifact's security policy allows fetch only for its own files and
 * blob: URLs. Any other URL goes to fetch as before.
 */
export function fetchUrl(url: string): Promise<Response> {
  if (!url.startsWith('data:')) return fetch(url);
  try {
    return Promise.resolve(new Response(decodeDataUrl(url).bytes as Uint8Array<ArrayBuffer>, { status: 200 }));
  } catch (e) {
    return Promise.reject(e);
  }
}

/** Decodes a data: URL with or without base64 into its bytes and media type. */
export function decodeDataUrl(url: string): { mime: string; bytes: Uint8Array } {
  const comma = url.indexOf(',');
  if (!url.startsWith('data:') || comma < 0) throw new Error('not a data URL');
  const head = url.slice(5, comma);
  const body = url.slice(comma + 1);
  const base64 = /;base64$/i.test(head);
  const mime = (base64 ? head.slice(0, -7) : head).split(';')[0] || 'text/plain';
  if (!base64) return { mime, bytes: new TextEncoder().encode(decodeURIComponent(body)) };
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}
