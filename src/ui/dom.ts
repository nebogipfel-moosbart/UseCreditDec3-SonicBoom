/** Minimal DOM helpers; no framework needed for an interface this size. */

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') {
      el.className = String(v);
    } else if (k === 'text') {
      el.textContent = String(v);
    } else if (v === true) {
      el.setAttribute(k, '');
    } else {
      el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: Element, children: (Child | Child[])[]): void {
  for (const c of children) {
    if (Array.isArray(c)) append(el, c);
    else if (c === null || c === undefined || c === false) continue;
    else el.append(c instanceof Node ? c : String(c));
  }
}

let uid = 0;
export function newId(prefix: string): string {
  return `${prefix}-${++uid}`;
}

/** A labelled select box. Options are [value, label] pairs. */
export function selectField(
  label: string,
  options: [string, string][],
  value: string,
  onChange: (v: string) => void,
  hint?: string,
): { wrap: HTMLElement; select: HTMLSelectElement } {
  const id = newId('sel');
  const hintId = hint ? id + '-hint' : undefined;
  const select = h(
    'select',
    { id, 'aria-describedby': hintId, onchange: () => onChange(select.value) },
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)),
  );
  const wrap = h('div', { class: 'field' }, h('label', { for: id }, label), select, hint ? h('span', { class: 'hint', id: hintId }, hint) : null);
  return { wrap, select };
}

/** Polite announcement for screen readers. */
let liveRegion: HTMLElement | null = null;
export function announce(text: string): void {
  if (!liveRegion) {
    liveRegion = h('div', { class: 'sr-only', 'aria-live': 'polite', role: 'status' });
    document.body.append(liveRegion);
  }
  liveRegion.textContent = '';
  // A short delay makes screen readers notice repeated messages.
  setTimeout(() => {
    if (liveRegion) liveRegion.textContent = text;
  }, 50);
}
