/**
 * Single-file build: the bundled sound sets are inside the page as data URLs, because a page opened
 * from the disk may not fetch other files from the disk.
 */
import { assets } from 'virtual:datenrolle-assets';

export function fetchAsset(path: string): Promise<Response> {
  const key = path.replace(/^\.\//, '');
  return fetch(assets[key] ?? path);
}
