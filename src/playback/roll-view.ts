/**
 * The vertical roll, drawn on a canvas.
 *
 * Columns are lanes from left to right; rows run down the page in sheet order, as in the spreadsheet.
 * Two looks:
 * - 'classic' (default): the reading line stays fixed and the roll scrolls past it, like a player piano.
 * - 'sheet': the data stays put and the reading line moves through it, top to bottom
 *   (or bottom to top when reversed). Long tables turn a page when the line nears the edge.
 *
 * Roll mode draws punched holes (joined holes as long slots); voice mode draws each value as a
 * mark across its lane, like a strip chart. Colours come from CSS custom properties on the canvas.
 */
import type { PlaybackSettings, RollStyle } from '../model/settings';
import type { CompiledRoll } from './compile';
import { noteName } from './scales';

const HEADER = 38;
/** Space between the header and the first row, and below the last row, so the reading line is never clipped. */
const PAD = 8;
/** Top of the data area in CSS pixels. */
const DATA_TOP = HEADER + PAD;
const GUTTER = 48;
const MIN_ROW = 4;
const MAX_ROW = 24;
const MAX_LANE = 120;
/** Share of a page the line crosses before the page turns (sheet look). */
const PAGE_TURN = 0.85;

interface Palette {
  case: string;
  paper: string;
  ink: string;
  faint: string;
  line: string;
  lineHalo: string;
  played: string;
  /** Row numbers in the gutter and lane names in the header (both sit on the case colour). */
  caseInk: string;
  lanes: string[];
}

function cssVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const v = style.getPropertyValue(name).trim();
  return v || fallback;
}

/** Okabe-Ito colours, which stay distinct for the common kinds of colour blindness. */
const LANE_FALLBACK = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000', '#999933'];

export interface RollGeometry {
  rowHeight: number;
  /** First visible row (fractional, sheet coordinates). */
  viewTop: number;
  /** Reading line in canvas CSS pixels from the top. */
  lineY: number;
  rowsVisible: number;
}

export class RollView {
  readonly canvas: HTMLCanvasElement;
  private roll: CompiledRoll | null = null;
  private settings: PlaybackSettings | null = null;
  private style: RollStyle = 'classic';
  private position = 0;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private palette: Palette | null = null;
  private frame = 0;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly media: MediaQueryList | null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.resizeObserver?.observe(canvas);
    this.media = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;
    this.media?.addEventListener('change', this.onTheme);
    this.resize();
  }

  setRoll(roll: CompiledRoll, settings: PlaybackSettings): void {
    this.roll = roll;
    this.settings = settings;
    this.style = settings.style;
    this.invalidate();
  }

  setStyle(style: RollStyle): void {
    this.style = style;
    this.invalidate();
  }

  /** Playback position as a fractional step. */
  setPosition(step: number): void {
    if (step === this.position) return;
    this.position = step;
    this.invalidate();
  }

  /** Re-read colours (after a theme change). */
  refreshTheme(): void {
    this.palette = null;
    this.invalidate();
  }

  destroy(): void {
    this.resizeObserver?.disconnect();
    this.media?.removeEventListener('change', this.onTheme);
    if (this.frame) cancelAnimationFrame(this.frame);
  }

  /** Where things are on screen for the current position. */
  geometry(): RollGeometry {
    const roll = this.roll;
    const viewH = Math.max(1, this.height - DATA_TOP - PAD);
    const rows = roll ? roll.rowCount : 0;
    const rowHeight = rows > 0 ? Math.min(MAX_ROW, Math.max(MIN_ROW, viewH / rows)) : MAX_ROW;
    const P = viewH / rowHeight;
    const reverse = !!this.settings && this.settings.order === 'bottom-first';
    // y: reading line in sheet row units (0 = top edge of the first row).
    const y = reverse ? rows - this.position : this.position;
    let viewTop: number;
    if (this.style === 'classic') {
      viewTop = y - (reverse ? 0.75 : 0.25) * P;
    } else if (rows <= P) {
      viewTop = 0;
    } else if (!reverse) {
      const page = PAGE_TURN * P;
      viewTop = Math.min(Math.floor(y / page) * page, rows - P);
    } else {
      const page = PAGE_TURN * P;
      const fromEnd = rows - y;
      viewTop = Math.max(0, rows - Math.floor(fromEnd / page) * page - P);
    }
    return { rowHeight, viewTop, lineY: DATA_TOP + (y - viewTop) * rowHeight, rowsVisible: P };
  }

  /** Sheet row (0-based) under a point, for click-to-seek; null outside the data. */
  rowAt(clientY: number): number | null {
    if (!this.roll) return null;
    const rect = this.canvas.getBoundingClientRect();
    const yCss = clientY - rect.top;
    if (yCss < HEADER) return null;
    const g = this.geometry();
    const row = Math.floor(g.viewTop + (yCss - DATA_TOP) / g.rowHeight);
    return row >= 0 && row < this.roll.rowCount ? row : null;
  }

  private readonly onTheme = (): void => this.refreshTheme();

  private resize(): void {
    const c = this.canvas;
    this.dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    this.width = c.clientWidth || 600;
    this.height = c.clientHeight || 400;
    c.width = Math.round(this.width * this.dpr);
    c.height = Math.round(this.height * this.dpr);
    this.invalidate();
  }

  private invalidate(): void {
    if (this.frame || typeof requestAnimationFrame === 'undefined') return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private readPalette(): Palette {
    const s = getComputedStyle(this.canvas);
    const lanes: string[] = [];
    for (let i = 0; i < 8; i++) lanes.push(cssVar(s, `--dr-lane-${i}`, LANE_FALLBACK[i]));
    return {
      case: cssVar(s, '--dr-case', '#3b3026'),
      paper: cssVar(s, '--dr-paper', '#f4ecd8'),
      ink: cssVar(s, '--dr-ink', '#2a2118'),
      faint: cssVar(s, '--dr-faint', 'rgba(42,33,24,0.16)'),
      line: cssVar(s, '--dr-line', '#c0002a'),
      lineHalo: cssVar(s, '--dr-line-halo', '#ffffff'),
      played: cssVar(s, '--dr-played', 'rgba(244,236,216,0.55)'),
      caseInk: cssVar(s, '--dr-case-ink', '#efe6d2'),
      lanes,
    };
  }

  /** Draw now (normally called on the next animation frame). */
  draw(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const pal = (this.palette ??= this.readPalette());
    const W = this.width;
    const H = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = pal.case;
    ctx.fillRect(0, 0, W, H);
    const roll = this.roll;
    const settings = this.settings;
    if (!roll || !settings) return;

    const lanes = roll.lanes;
    const laneCount = Math.max(1, lanes.length);
    const avail = Math.max(40, W - GUTTER - 12);
    const laneW = Math.min(MAX_LANE, avail / laneCount);
    const paperW = laneW * laneCount;
    const x0 = GUTTER + Math.max(0, (avail - paperW) / 2);
    const g = this.geometry();
    const rh = g.rowHeight;
    const rows = roll.rowCount;

    // Paper (only where there is data).
    const paperTop = Math.max(HEADER, DATA_TOP + (0 - g.viewTop) * rh);
    const paperBottom = Math.min(H, DATA_TOP + (rows - g.viewTop) * rh);
    ctx.fillStyle = pal.paper;
    if (paperBottom > paperTop) ctx.fillRect(x0 - 4, paperTop, paperW + 8, paperBottom - paperTop);

    // Lane separators.
    ctx.strokeStyle = pal.faint;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < lanes.length; i++) {
      const x = Math.round(x0 + i * laneW) + 0.5;
      ctx.moveTo(x, paperTop);
      ctx.lineTo(x, paperBottom);
    }
    ctx.stroke();

    const first = Math.max(0, Math.floor(g.viewTop) - 1);
    const last = Math.min(rows - 1, Math.ceil(g.viewTop + g.rowsVisible) + 1);
    const rowY = (r: number) => DATA_TOP + (r - g.viewTop) * rh;

    // Cells.
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      const colour = pal.lanes[li % pal.lanes.length];
      const lx = x0 + li * laneW;
      const vals = roll.laneValues[li];
      ctx.globalAlpha = lane.audible ? 1 : 0.28;
      if (roll.mode === 'roll') {
        const inset = Math.max(2, laneW * 0.18);
        const gap = settings.joinHoles ? 0 : Math.min(2, rh * 0.25);
        for (let r = first; r <= last; r++) {
          const y = rowY(r);
          if (roll.isHole(li, r)) {
            // Draw a joined slot as one rectangle, so it has no seams.
            let end = r;
            if (settings.joinHoles) while (end + 1 <= last && roll.isHole(li, end + 1)) end++;
            ctx.fillStyle = colour;
            ctx.fillRect(lx + inset, y + gap / 2, laneW - 2 * inset, (end - r + 1) * rh - gap);
            r = end;
          } else if (rh >= 6) {
            const v = vals[r];
            if (v === v) {
              // Below the threshold: a faint bar shows the value without a hole.
              const w = Math.max(1, (laneW - 2 * inset) * v);
              ctx.fillStyle = pal.faint;
              ctx.fillRect(lx + laneW / 2 - w / 2, y + rh * 0.35, w, Math.max(1, rh * 0.3));
            }
          }
        }
      } else {
        const pad = Math.max(3, laneW * 0.1);
        const span = laneW - 2 * pad;
        const markW = Math.max(3, Math.min(10, laneW * 0.09));
        const markH = Math.max(2, Math.min(rh * 0.7, 10));
        // Connecting line between consecutive values, like a strip chart.
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1;
        ctx.globalAlpha = lane.audible ? 0.45 : 0.15;
        ctx.beginPath();
        let open = false;
        for (let r = first; r <= last; r++) {
          const v = vals[r];
          if (v !== v) {
            open = false;
            continue;
          }
          const x = lx + pad + v * span;
          const y = rowY(r) + rh / 2;
          if (open) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          open = true;
        }
        ctx.stroke();
        ctx.globalAlpha = lane.audible ? 1 : 0.28;
        ctx.fillStyle = colour;
        for (let r = first; r <= last; r++) {
          const v = vals[r];
          if (v !== v) continue;
          const x = lx + pad + v * span;
          ctx.fillRect(x - markW / 2, rowY(r) + rh / 2 - markH / 2, markW, markH);
        }
      }
    }
    ctx.globalAlpha = 1;

    // Dim the rows already played.
    const lineY = g.lineY;
    ctx.fillStyle = pal.played;
    if (settings.order === 'bottom-first') {
      if (paperBottom > lineY) ctx.fillRect(x0 - 4, Math.max(lineY, paperTop), paperW + 8, paperBottom - Math.max(lineY, paperTop));
    } else if (lineY > paperTop) {
      ctx.fillRect(x0 - 4, paperTop, paperW + 8, Math.min(lineY, paperBottom) - paperTop);
    }

    // Row numbers in the gutter (1-based, as in the spreadsheet's data rows).
    const stepChoices = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
    const every = stepChoices.find((k) => k * rh >= 18) ?? 100000;
    ctx.fillStyle = pal.caseInk;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let r = Math.ceil(first / every) * every; r <= last; r += every) {
      const label = r === 0 ? 1 : r;
      const y = rowY(label - 1) + rh / 2;
      if (y > HEADER + 6 && Math.abs(y - g.lineY) > 8) ctx.fillText(String(label), x0 - 10, y);
    }

    // Reading line: a halo for contrast on any colour, then the line, with markers at both ends.
    ctx.fillStyle = pal.lineHalo;
    ctx.fillRect(x0 - 12, lineY - 2.5, paperW + 24, 5);
    ctx.fillStyle = pal.line;
    ctx.fillRect(x0 - 12, lineY - 1.5, paperW + 24, 3);
    const tri = (x: number, dir: number) => {
      ctx.beginPath();
      ctx.moveTo(x, lineY - 6);
      ctx.lineTo(x + 8 * dir, lineY);
      ctx.lineTo(x, lineY + 6);
      ctx.closePath();
      ctx.fill();
    };
    tri(x0 - 20, 1);
    tri(x0 + paperW + 20, -1);

    // Header with lane names (and the key in roll mode). Drawn last so the scrolling roll passes under it.
    ctx.fillStyle = pal.case;
    ctx.fillRect(0, 0, W, HEADER);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (let li = 0; li < lanes.length; li++) {
      const lane = lanes[li];
      const cx = x0 + li * laneW + laneW / 2;
      ctx.fillStyle = pal.lanes[li % pal.lanes.length];
      ctx.fillRect(x0 + li * laneW + 3, HEADER - 5, laneW - 6, 3);
      ctx.fillStyle = pal.caseInk;
      ctx.globalAlpha = lane.audible ? 1 : 0.5;
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(fit(ctx, lane.name, laneW - 6), cx, 15);
      if (roll.mode === 'roll' && Number.isFinite(lane.midi)) {
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillText(noteName(lane.midi), cx, 28);
      }
      ctx.globalAlpha = 1;
    }
  }
}

/** Shorten text with an ellipsis to fit a width. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + '…' : '';
}
