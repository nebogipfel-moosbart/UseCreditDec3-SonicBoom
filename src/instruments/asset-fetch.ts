/** Fetches files that ship with the app (the bundled sound sets). The single-file build swaps in asset-fetch-inline.ts. */
export function fetchAsset(path: string): Promise<Response> {
  return fetch(path);
}
