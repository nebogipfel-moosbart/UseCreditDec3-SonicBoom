/** Interface text for the roll and transport, in plain English and German. */

export type Lang = 'en' | 'de';

const en = {
  play: 'Play',
  pause: 'Pause',
  stop: 'Stop',
  position: 'Position',
  rowOf: (row: number, total: number) => `Row ${row} of ${total}`,
  tempo: 'Tempo',
  rowsPerSecond: (v: string) => `${v} rows per second`,
  rowsPerSecondShort: (v: string) => `${v} rows/s`,
  sound: 'Sound',
  modeRoll: 'Roll: holes',
  modeRollHint: 'Each column is a key. A cell above the threshold plays its note.',
  modeVoice: 'Voice: melody',
  modeVoiceHint: 'Each column is a voice. The cell value sets the pitch.',
  order: 'Start at',
  orderTop: 'Top row',
  orderBottom: 'Bottom row',
  look: 'Look',
  lookSheet: 'Moving line',
  lookClassic: 'Classic roll',
  loop: 'Loop',
  loopFrom: 'from row',
  loopTo: 'to row',
  rollLabel: (rows: number, lanes: string[], row: number) =>
    lanes.length === 0
      ? `Roll with ${rows} rows and no sounding columns.`
      : `Roll with ${rows} rows and ${lanes.length} sounding ${lanes.length === 1 ? 'column' : 'columns'}: ${lanes.join(', ')}. Reading line at row ${row}.`,
  playingFrom: (row: number) => `Playing from row ${row}.`,
  pausedAt: (row: number, total: number) => `Paused at row ${row} of ${total}.`,
  stoppedAt: (row: number) => `Stopped. Back at row ${row}.`,
  finished: 'Finished. Back at the first row.',
  loopOn: (a: number, b: number) => `Loop on, rows ${a} to ${b}.`,
  loopOff: 'Loop off.',
  movedTo: (row: number) => `Row ${row}.`,
  noData: 'No data loaded yet.',
  noSound: 'No column is set to play. Choose at least one column with numbers.',
  muted: 'muted',
  shortcuts: 'Keys: Space plays or pauses, Escape stops, arrow keys on the position slider move one row.',
};

export type Strings = typeof en;

const de: Strings = {
  play: 'Abspielen',
  pause: 'Pause',
  stop: 'Stopp',
  position: 'Position',
  rowOf: (row, total) => `Zeile ${row} von ${total}`,
  tempo: 'Tempo',
  rowsPerSecond: (v) => `${v} Zeilen pro Sekunde`,
  rowsPerSecondShort: (v) => `${v} Zeilen/s`,
  sound: 'Klang',
  modeRoll: 'Rolle: Löcher',
  modeRollHint: 'Jede Spalte ist eine Taste. Eine Zelle über der Schwelle spielt ihren Ton.',
  modeVoice: 'Stimme: Melodie',
  modeVoiceHint: 'Jede Spalte ist eine Stimme. Der Zellwert bestimmt die Tonhöhe.',
  order: 'Beginnen mit',
  orderTop: 'Oberster Zeile',
  orderBottom: 'Unterster Zeile',
  look: 'Ansicht',
  lookSheet: 'Wandernde Linie',
  lookClassic: 'Klassische Rolle',
  loop: 'Schleife',
  loopFrom: 'von Zeile',
  loopTo: 'bis Zeile',
  rollLabel: (rows, lanes, row) =>
    lanes.length === 0
      ? `Rolle mit ${rows} Zeilen und keiner klingenden Spalte.`
      : `Rolle mit ${rows} Zeilen und ${lanes.length} klingenden ${lanes.length === 1 ? 'Spalte' : 'Spalten'}: ${lanes.join(', ')}. Leselinie bei Zeile ${row}.`,
  playingFrom: (row) => `Spielt ab Zeile ${row}.`,
  pausedAt: (row, total) => `Pause bei Zeile ${row} von ${total}.`,
  stoppedAt: (row) => `Gestoppt. Zurück bei Zeile ${row}.`,
  finished: 'Fertig. Zurück bei der ersten Zeile.',
  loopOn: (a, b) => `Schleife an, Zeilen ${a} bis ${b}.`,
  loopOff: 'Schleife aus.',
  movedTo: (row) => `Zeile ${row}.`,
  noData: 'Noch keine Daten geladen.',
  noSound: 'Keine Spalte ist zum Spielen eingestellt. Wählen Sie mindestens eine Spalte mit Zahlen.',
  muted: 'stumm',
  shortcuts: 'Tasten: Leertaste spielt oder pausiert, Escape stoppt, Pfeiltasten am Positionsregler bewegen um eine Zeile.',
};

export const STRINGS: Record<Lang, Strings> = { en, de };

/** Format a number for the language (decimal comma in German). */
export function formatNumber(n: number, lang: Lang, digits = 2): string {
  return new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-GB', { maximumFractionDigits: digits }).format(n);
}
