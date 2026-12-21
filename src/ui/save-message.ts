/** Shows the outcome of saving a file inside Claude, with a link to the web version where that helps. */
import { h, announce } from './dom';
import { t } from '../i18n';
import { WEB_APP_URL, type SaveResult } from '../platform/save-file';

const KEYS = {
  type: 'saveClaudeType',
  app: 'saveClaudeApp',
  declined: 'saveClaudeDeclined',
  busy: 'saveClaudeBusy',
  unavailable: 'saveClaudeUnavailable',
} as const;

/** Writes the message for a failed save inside Claude into `target`; texts with {url} get a link. */
export function showSaveProblem(target: HTMLElement, result: Extract<SaveResult, { via: 'claude-failed' }>): void {
  const [before, after] = t(KEYS[result.reason]).split('{url}');
  target.replaceChildren(
    before,
    ...(after !== undefined ? [h('a', { href: WEB_APP_URL, target: '_blank', rel: 'noopener' }, WEB_APP_URL), after] : []),
  );
  announce(target.textContent ?? '');
}
