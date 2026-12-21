/**
 * Hands a finished file to the user.
 *
 * In a normal browser tab (GitHub Pages, a local server, or datenrolle.html opened from the disk) a
 * hidden download link does this. Inside Claude, Datenrolle runs as an artifact in a sandboxed frame
 * that ignores download links; there the page asks Claude's "downloads" capability to offer the file,
 * and the user confirms. Claude accepts only some file types (MP3 and JSON among them, not WAV, OGG,
 * or MIDI) and some Claude apps cannot save files at all, so the result says what happened.
 */

export type SaveResult =
  /** A normal browser tab: the browser was asked to download the file. */
  | { via: 'browser' }
  /** Inside Claude: the user accepted and Claude handed the file over. */
  | { via: 'claude' }
  /** Inside Claude, but the file was not saved; `reason` says why. */
  | { via: 'claude-failed'; reason: 'type' | 'app' | 'declined' | 'busy' | 'unavailable' };

interface ClaudeDownloads {
  save(request: { filename: string; data: Blob }): Promise<unknown>;
}

interface ClaudeHost {
  use(name: string): Promise<unknown>;
}

function claudeHost(): ClaudeHost | null {
  const c = (globalThis as { claude?: { use?: unknown } }).claude;
  return c && typeof c.use === 'function' ? (c as ClaudeHost) : null;
}

/** True when Datenrolle runs as an artifact inside Claude. */
export function insideClaude(): boolean {
  return claudeHost() !== null;
}

/** File types that Claude's downloads capability accepts, as far as Datenrolle uses them. */
const CLAUDE_TYPES = new Set(['mp3', 'json']);

/** Whether a file with this extension can be saved where Datenrolle runs now. */
export function canSaveType(ext: string): boolean {
  return !insideClaude() || CLAUDE_TYPES.has(ext.toLowerCase());
}

/** How long to wait for Claude to provide the downloads capability before giving up. */
const CAPABILITY_WAIT_MS = 15_000;

export async function saveFile(blob: Blob, filename: string): Promise<SaveResult> {
  const host = claudeHost();
  if (!host) {
    downloadLink(blob, filename);
    return { via: 'browser' };
  }
  const ext = filename.split('.').pop() ?? '';
  if (!CLAUDE_TYPES.has(ext.toLowerCase())) return { via: 'claude-failed', reason: 'type' };
  let downloads: ClaudeDownloads | null = null;
  try {
    downloads = (await Promise.race([
      host.use('downloads'),
      new Promise((resolve) => setTimeout(() => resolve(null), CAPABILITY_WAIT_MS)),
    ])) as ClaudeDownloads | null;
  } catch {
    downloads = null;
  }
  if (!downloads || typeof downloads.save !== 'function') return { via: 'claude-failed', reason: 'unavailable' };
  try {
    await downloads.save({ filename, data: blob });
    return { via: 'claude' };
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    const reason =
      code === 'rejected_extension' || code === 'extension_not_enabled'
        ? 'type'
        : code === 'host_unavailable' || code === 'too_large'
          ? 'app'
          : code === 'declined'
            ? 'declined'
            : code === 'rate_limited'
              ? 'busy'
              : 'unavailable';
    return { via: 'claude-failed', reason };
  }
}

function downloadLink(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The web version, for things an artifact inside Claude cannot do. */
export const WEB_APP_URL = 'https://nebogipfel-moosbart.github.io/UseCreditDec3-SonicBoom/';
