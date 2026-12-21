/**
 * Single-file build: the bundled sound sets are inside the page as data URLs, because a page opened
 * from the disk may not fetch other files from the disk. fetchUrl decodes them without a fetch, so they
 * also load where a page may not fetch data: URLs (an artifact inside Claude).
 */
import { assets } from 'virtual:datenrolle-assets';
import { fetchUrl } from '../platform/data-url';

export function fetchAsset(path: string): Promise<Response> {
  const key = path.replace(/^\.\//, '');
  return fetchUrl(assets[key] ?? path);
}
