/** Datenrolle playback engine: public entry point. */
export { compileRoll, CompiledRoll, scaleValue, scaleColumn, type NoteEvent, type Lane } from './compile';
export { SCALE_STEPS, midiToFreq, noteName, keyName, scaleNotes, valueToMidi, laneNotes } from './scales';
export { StepScheduler, type LoopRange, type StepSink } from './scheduler';
export { Player, type PlayerState, type PlayerOptions } from './player';
export { render, renderRoll, renderRollInSegments, renderDuration, RenderCancelled, type RenderOptions, type SegmentOptions } from './render';
export { createSynthOutput, playNote, harmonicAmplitudes, ENVELOPE, TIMBRE_STEPS } from './synth';
export { sampleTable } from './sample';
export { tableFromColumns } from '../model/table';
export { defaultSettings, settingsForTable, normalizeSettings } from '../model/settings';
export { RollView, type RollGeometry } from './roll-view';
export { mountPlayback, TEMPO_STEPS, type PlaybackPanel, type PlaybackPanelOptions } from './panel';
export { STRINGS, type Lang, type Strings } from './strings';
export {
  registerInstrument,
  registerLoadedInstrument,
  listInstruments,
  ensureInstrument,
  ensureInstrumentsFor,
  loadedInstrument,
  instrumentInfo,
  onInstrumentsChange,
  pickZone,
  playSample,
  type SampledInstrument,
  type SampleZone,
  type InstrumentInfo,
} from './instruments';
