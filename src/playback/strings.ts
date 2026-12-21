/**
 * Interface text for the roll and transport. The texts themselves live in the shared
 * dictionaries (src/i18n/ui-strings.ts, keys starting with "pb."); this file gives the
 * playback panel the same typed object it has always used.
 */
import { numberLocale, t, type Lang } from '../i18n';

export type { Lang };

/** Numbers go in as plain strings so they keep their exact form (no thousands separators). */
function build(lang: Lang) {
  const s = (key: string, params?: Record<string, string>) => t(`pb.${key}`, params, lang);
  return {
    play: s('play'),
    pause: s('pause'),
    stop: s('stop'),
    position: s('position'),
    rowOf: (row: number, total: number) => s('rowOf', { row: String(row), total: String(total) }),
    tempo: s('tempo'),
    rowsPerSecond: (v: string) => s('rowsPerSecond', { value: v }),
    rowsPerSecondShort: (v: string) => s('rowsPerSecondShort', { value: v }),
    sound: s('sound'),
    modeRoll: s('modeRoll'),
    modeRollHint: s('modeRollHint'),
    modeVoice: s('modeVoice'),
    modeVoiceHint: s('modeVoiceHint'),
    order: s('order'),
    orderTop: s('orderTop'),
    orderBottom: s('orderBottom'),
    look: s('look'),
    lookSheet: s('lookSheet'),
    lookClassic: s('lookClassic'),
    loop: s('loop'),
    loopFrom: s('loopFrom'),
    loopTo: s('loopTo'),
    rollLabel: (rows: number, lanes: string[], row: number) =>
      lanes.length === 0
        ? s('rollLabelNone', { rows: String(rows) })
        : s(lanes.length === 1 ? 'rollLabelOne' : 'rollLabelMany', {
            rows: String(rows),
            count: String(lanes.length),
            lanes: lanes.join(', '),
            row: String(row),
          }),
    playingFrom: (row: number) => s('playingFrom', { row: String(row) }),
    pausedAt: (row: number, total: number) => s('pausedAt', { row: String(row), total: String(total) }),
    stoppedAt: (row: number) => s('stoppedAt', { row: String(row) }),
    finished: s('finished'),
    loopOn: (a: number, b: number) => s('loopOn', { from: String(a), to: String(b) }),
    loopOff: s('loopOff'),
    movedTo: (row: number) => s('movedTo', { row: String(row) }),
    noData: s('noData'),
    noSound: s('noSound'),
    muted: s('muted'),
    shortcuts: s('shortcuts'),
    heading: s('heading'),
  };
}

export type Strings = ReturnType<typeof build>;

export const STRINGS: Record<Lang, Strings> = { en: build('en'), de: build('de') };

/** Format a number for the language (decimal comma in German). */
export function formatNumber(n: number, lang: Lang, digits = 2): string {
  return new Intl.NumberFormat(numberLocale(lang), { maximumFractionDigits: digits }).format(n);
}
