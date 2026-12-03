/**
 * The playback panel: transport controls, the reading-order and look switches, and the roll.
 *
 *   const panel = mountPlayback(element, { table, settings, lang: 'de' });
 *   panel.setTable(newTable);          // after an import
 *   panel.getSettings();               // JSON-safe settings to save
 *
 * Keyboard: Space plays or pauses (anywhere in the panel except text fields), Escape stops,
 * the position slider moves by one row with the arrow keys. Every control has a visible label,
 * and a polite live region announces play, pause, stop, loop, and the end.
 */
import type { DataTable } from '../model/table';
import { defaultSettings, settingsForTable, type PlaybackSettings } from '../model/settings';
import { compileRoll, type CompiledRoll } from './compile';
import { Player } from './player';
import { RollView } from './roll-view';
import { PANEL_CSS } from './panel-styles';
import { STRINGS, formatNumber, type Lang, type Strings } from './strings';

/** Tempo choices on the slider, in rows per second. Finer steps where small changes are audible. */
export const TEMPO_STEPS = [
  0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40,
];

export function nearestTempoIndex(tempo: number): number {
  let best = 0;
  for (let i = 1; i < TEMPO_STEPS.length; i++) {
    if (Math.abs(TEMPO_STEPS[i] - tempo) < Math.abs(TEMPO_STEPS[best] - tempo)) best = i;
  }
  return best;
}

export interface PlaybackPanelOptions {
  table?: DataTable | null;
  settings?: PlaybackSettings;
  lang?: Lang;
  /** Called whenever the user changes a setting in the panel. */
  onSettingsChange?: (settings: PlaybackSettings) => void;
}

export interface PlaybackPanel {
  readonly element: HTMLElement;
  readonly player: Player;
  readonly view: RollView;
  setTable(table: DataTable | null, settings?: PlaybackSettings): void;
  getSettings(): PlaybackSettings;
  /** Apply settings from outside (a loaded JSON file, Milestone 3 controls). */
  setSettings(settings: PlaybackSettings): void;
  setLanguage(lang: Lang): void;
  destroy(): void;
}

let instances = 0;

function injectStyles(doc: Document): void {
  if (doc.getElementById('dr-playback-styles')) return;
  const style = doc.createElement('style');
  style.id = 'dr-playback-styles';
  style.textContent = PANEL_CSS;
  doc.head.appendChild(style);
}

export function mountPlayback(container: HTMLElement, options: PlaybackPanelOptions = {}): PlaybackPanel {
  const doc = container.ownerDocument;
  injectStyles(doc);
  const id = `dr${++instances}`;
  let lang: Lang = options.lang ?? 'en';
  let t: Strings = STRINGS[lang];
  let table: DataTable | null = options.table ?? null;
  let settings: PlaybackSettings = table
    ? settingsForTable(table, options.settings ?? defaultSettings())
    : (options.settings ?? defaultSettings());
  let roll: CompiledRoll | null = null;

  const root = doc.createElement('section');
  root.className = 'dr-playback';
  root.setAttribute('aria-labelledby', `${id}-title`);
  root.innerHTML = `
    <h2 class="dr-visually-hidden" id="${id}-title"></h2>
    <div class="dr-row">
      <button type="button" class="dr-play"><span class="dr-icon" aria-hidden="true">▶</span><span class="dr-play-label"></span></button>
      <button type="button" class="dr-stop"><span aria-hidden="true">■</span><span class="dr-stop-label"></span></button>
      <label class="dr-field"><span class="dr-pos-label"></span>
        <input type="range" class="dr-pos" min="1" max="1" step="1" value="1">
        <output class="dr-pos-out" aria-hidden="true"></output></label>
      <label class="dr-field"><span class="dr-tempo-label"></span>
        <input type="range" class="dr-tempo" min="0" max="${TEMPO_STEPS.length - 1}" step="1">
        <output class="dr-tempo-out" aria-hidden="true"></output></label>
    </div>
    <div class="dr-row">
      <fieldset class="dr-seg"><legend class="dr-mode-legend"></legend>
        <label><input type="radio" name="${id}-mode" value="roll"><span class="dr-mode-roll"></span></label>
        <label><input type="radio" name="${id}-mode" value="voice"><span class="dr-mode-voice"></span></label>
      </fieldset>
      <fieldset class="dr-seg"><legend class="dr-order-legend"></legend>
        <label><input type="radio" name="${id}-order" value="top-first"><span class="dr-order-top"></span></label>
        <label><input type="radio" name="${id}-order" value="bottom-first"><span class="dr-order-bottom"></span></label>
      </fieldset>
      <fieldset class="dr-seg"><legend class="dr-look-legend"></legend>
        <label><input type="radio" name="${id}-look" value="sheet"><span class="dr-look-sheet"></span></label>
        <label><input type="radio" name="${id}-look" value="classic"><span class="dr-look-classic"></span></label>
      </fieldset>
      <div class="dr-loop">
        <label><input type="checkbox" class="dr-loop-on"> <span class="dr-loop-label"></span></label>
        <label><span class="dr-loop-from-label"></span> <input type="number" class="dr-loop-from" min="1" step="1"></label>
        <label><span class="dr-loop-to-label"></span> <input type="number" class="dr-loop-to" min="1" step="1"></label>
      </div>
    </div>
    <p class="dr-hint" id="${id}-hint"></p>
    <canvas class="dr-roll" role="img"></canvas>
    <p class="dr-status" role="status" aria-live="polite"></p>
    <p class="dr-keys"></p>`;
  container.appendChild(root);

  const $ = <T extends Element>(sel: string) => root.querySelector(sel) as T;
  const playBtn = $<HTMLButtonElement>('.dr-play');
  const stopBtn = $<HTMLButtonElement>('.dr-stop');
  const pos = $<HTMLInputElement>('.dr-pos');
  const posOut = $<HTMLOutputElement>('.dr-pos-out');
  const tempo = $<HTMLInputElement>('.dr-tempo');
  const tempoOut = $<HTMLOutputElement>('.dr-tempo-out');
  const loopOn = $<HTMLInputElement>('.dr-loop-on');
  const loopFrom = $<HTMLInputElement>('.dr-loop-from');
  const loopTo = $<HTMLInputElement>('.dr-loop-to');
  const status = $<HTMLParagraphElement>('.dr-status');
  const hint = $<HTMLParagraphElement>('.dr-hint');
  const canvas = $<HTMLCanvasElement>('.dr-roll');
  const radios = (name: string) => Array.from(root.querySelectorAll<HTMLInputElement>(`input[name="${id}-${name}"]`));

  const player = new Player();
  const view = new RollView(canvas);
  let raf = 0;
  let lastRow = -1;
  let lastSliderUpdate = 0;

  const rowCount = () => (roll ? roll.rowCount : 0);
  const announce = (msg: string) => {
    // Clear first so the same message is announced again.
    status.textContent = '';
    setTimeout(() => (status.textContent = msg), 30);
  };
  const changed = () => options.onSettingsChange?.(settings);

  function applyText(): void {
    $('.dr-visually-hidden').textContent = lang === 'de' ? 'Wiedergabe' : 'Playback';
    $('.dr-stop-label').textContent = t.stop;
    $('.dr-pos-label').textContent = t.position;
    $('.dr-tempo-label').textContent = t.tempo;
    $('.dr-mode-legend').textContent = t.sound;
    $('.dr-mode-roll').textContent = t.modeRoll;
    $('.dr-mode-voice').textContent = t.modeVoice;
    $('.dr-order-legend').textContent = t.order;
    $('.dr-order-top').textContent = t.orderTop;
    $('.dr-order-bottom').textContent = t.orderBottom;
    $('.dr-look-legend').textContent = t.look;
    $('.dr-look-sheet').textContent = t.lookSheet;
    $('.dr-look-classic').textContent = t.lookClassic;
    $('.dr-loop-label').textContent = t.loop;
    $('.dr-loop-from-label').textContent = t.loopFrom;
    $('.dr-loop-to-label').textContent = t.loopTo;
    $('.dr-keys').textContent = t.shortcuts;
    updatePlayButton();
    updateTempo();
    updatePosition(true);
    updateHint();
    updateCanvasLabel();
  }

  function updatePlayButton(): void {
    const playing = player.state === 'playing';
    $('.dr-play-label').textContent = playing ? t.pause : t.play;
    $('.dr-icon').textContent = playing ? '❚❚' : '▶';
    const empty = !roll || roll.rowCount === 0;
    playBtn.disabled = empty;
    stopBtn.disabled = empty;
    pos.disabled = empty;
  }

  function updateTempo(): void {
    const idx = nearestTempoIndex(settings.tempo);
    tempo.value = String(idx);
    const v = formatNumber(settings.tempo, lang);
    tempoOut.textContent = t.rowsPerSecondShort(v);
    tempo.setAttribute('aria-valuetext', t.rowsPerSecond(v));
  }

  function updatePosition(force = false): void {
    const n = rowCount();
    const row = n > 0 ? player.currentRow + 1 : 0;
    if (row !== lastRow || force) {
      lastRow = row;
      posOut.textContent = n > 0 ? t.rowOf(row, n) : '';
      const now = performance.now();
      // While playing, move the slider at most twice a second so screen readers are not flooded.
      if (force || player.state !== 'playing' || now - lastSliderUpdate > 500) {
        lastSliderUpdate = now;
        pos.max = String(Math.max(1, n));
        pos.value = String(Math.max(1, row));
        pos.setAttribute('aria-valuetext', n > 0 ? t.rowOf(row, n) : t.noData);
      }
    }
  }

  function updateHint(): void {
    hint.textContent = !table ? t.noData : roll && roll.lanes.length === 0 ? t.noSound : settings.mode === 'roll' ? t.modeRollHint : t.modeVoiceHint;
  }

  function updateCanvasLabel(): void {
    const names = roll ? roll.lanes.map((l) => (l.audible ? l.name : `${l.name} (${t.muted})`)) : [];
    canvas.setAttribute('aria-label', roll ? t.rollLabel(roll.rowCount, names, player.currentRow + 1) : t.noData);
  }

  function syncControls(): void {
    for (const r of radios('mode')) r.checked = r.value === settings.mode;
    for (const r of radios('order')) r.checked = r.value === settings.order;
    for (const r of radios('look')) r.checked = r.value === settings.style;
    const n = Math.max(1, rowCount());
    loopOn.checked = settings.loop;
    loopFrom.max = loopTo.max = String(n);
    loopFrom.value = String((settings.loopStart ?? 0) + 1);
    loopTo.value = String((settings.loopEnd ?? n - 1) + 1);
    updateTempo();
    updatePlayButton();
    updatePosition(true);
    updateHint();
    updateCanvasLabel();
  }

  function rebuild(): void {
    roll = table ? compileRoll(table, settings) : null;
    if (roll) {
      player.setRoll(roll, settings);
      view.setRoll(roll, settings);
    }
    view.setPosition(player.position);
    syncControls();
  }

  function frame(): void {
    raf = 0;
    view.setPosition(player.position);
    updatePosition();
    if (player.state === 'playing') raf = requestAnimationFrame(frame);
  }

  player.addEventListener('statechange', () => {
    updatePlayButton();
    if (player.state === 'playing' && !raf) raf = requestAnimationFrame(frame);
    if (player.state !== 'playing') {
      view.setPosition(player.position);
      updatePosition(true);
      updateCanvasLabel();
    }
  });
  player.addEventListener('ended', () => announce(t.finished));
  // Seeks from outside the panel (other controls, scripts) move the roll too.
  player.addEventListener('seek', () => {
    if (player.state === 'playing') return;
    view.setPosition(player.position);
    updatePosition(true);
    updateCanvasLabel();
  });

  async function togglePlay(): Promise<void> {
    if (!roll) return;
    if (player.state === 'playing') {
      player.pause();
      announce(t.pausedAt(player.currentRow + 1, roll.rowCount));
    } else {
      await player.play();
      announce(t.playingFrom(player.currentRow + 1));
    }
  }

  function stop(): void {
    if (!roll) return;
    player.stop();
    announce(t.stoppedAt(player.currentRow + 1));
  }

  playBtn.addEventListener('click', () => void togglePlay());
  stopBtn.addEventListener('click', stop);

  pos.addEventListener('input', () => {
    player.seekRow(Number(pos.value) - 1);
    view.setPosition(player.position);
    updatePosition(true);
  });

  tempo.addEventListener('input', () => {
    const v = TEMPO_STEPS[Number(tempo.value)] ?? settings.tempo;
    settings.tempo = v;
    player.setTempo(v);
    updateTempo();
    changed();
  });

  for (const r of radios('mode')) {
    r.addEventListener('change', () => {
      settings.mode = r.value as PlaybackSettings['mode'];
      rebuild();
      changed();
    });
  }
  for (const r of radios('order')) {
    r.addEventListener('change', () => {
      settings.order = r.value as PlaybackSettings['order'];
      rebuild();
      changed();
    });
  }
  for (const r of radios('look')) {
    r.addEventListener('change', () => {
      settings.style = r.value as PlaybackSettings['style'];
      view.setStyle(settings.style);
      changed();
    });
  }

  function applyLoop(announceIt: boolean): void {
    const n = rowCount();
    if (n === 0) return;
    const clamp = (v: number) => Math.min(n, Math.max(1, Math.round(Number.isFinite(v) ? v : 1)));
    let a = clamp(Number(loopFrom.value));
    let b = clamp(Number(loopTo.value || n));
    if (a > b) [a, b] = [b, a];
    loopFrom.value = String(a);
    loopTo.value = String(b);
    const whole = a === 1 && b === n;
    player.setLoop(loopOn.checked, whole ? null : a - 1, whole ? null : b - 1);
    settings.loop = loopOn.checked;
    settings.loopStart = whole ? null : a - 1;
    settings.loopEnd = whole ? null : b - 1;
    if (announceIt) announce(loopOn.checked ? t.loopOn(a, b) : t.loopOff);
    changed();
  }
  loopOn.addEventListener('change', () => applyLoop(true));
  loopFrom.addEventListener('change', () => applyLoop(loopOn.checked));
  loopTo.addEventListener('change', () => applyLoop(loopOn.checked));

  // Click or drag on the roll to move the reading line there.
  let dragging = false;
  const seekToPointer = (e: PointerEvent) => {
    const row = view.rowAt(e.clientY);
    if (row === null) return;
    player.seekRow(row);
    view.setPosition(player.position);
    updatePosition(true);
  };
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    seekToPointer(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging) seekToPointer(e);
  });
  const endDrag = () => {
    dragging = false;
    updateCanvasLabel();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  root.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    const tag = target.tagName;
    const type = (target as HTMLInputElement).type;
    const typing = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && (type === 'number' || type === 'text'));
    if (e.key === ' ' && !typing && tag !== 'BUTTON' && !(tag === 'INPUT' && (type === 'radio' || type === 'checkbox'))) {
      e.preventDefault();
      void togglePlay();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      stop();
    }
  });

  rebuild();
  applyText();
  status.textContent = '';

  return {
    element: root,
    player,
    view,
    setTable(next, nextSettings) {
      table = next;
      settings = next ? settingsForTable(next, nextSettings ?? settings) : (nextSettings ?? settings);
      if (player.state !== 'stopped') player.stop();
      rebuild();
    },
    getSettings() {
      return JSON.parse(JSON.stringify(settings)) as PlaybackSettings;
    },
    setSettings(next) {
      settings = table ? settingsForTable(table, next) : next;
      rebuild();
    },
    setLanguage(next) {
      lang = next;
      t = STRINGS[lang];
      applyText();
    },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      player.dispose();
      view.destroy();
      root.remove();
    },
  };
}
