/**
 * Connects the step scheduler to the synthesiser. Live playback and offline rendering
 * both use this class, so a step sounds the same in both.
 */
import type { CompiledRoll, NoteEvent } from './compile';
import type { StepScheduler, StepSink } from './scheduler';
import { playNote, type ScheduledVoice, type SynthOutput } from './synth';
import { loadedInstrument, playSample, type SampleOptions } from './instruments';
import { kitKey } from './kit';

/** A gliding note slides from the previous note of its column only if that note ended at most this many rows before (so a rest breaks the line). */
const GLIDE_GAP_ROWS = 0.5;

export class SynthSink implements StepSink {
  private readonly buf: NoteEvent[] = [];
  scheduler: StepScheduler | null = null;
  /** Called for every note handed to the audio graph (used for stopping voices and by tests). */
  onNote: ((voice: ScheduledVoice, note: NoteEvent, time: number) => void) | null = null;
  /** Per lane: the last note handed to a gliding instrument, with its start and end time. */
  private readonly lastNote = new Map<number, { midi: number; start: number; end: number }>();

  constructor(
    readonly ctx: BaseAudioContext,
    readonly out: SynthOutput,
    public roll: CompiledRoll,
  ) {}

  scheduleStep(step: number, time: number, resume: boolean): void {
    const sch = this.scheduler;
    if (!sch) return;
    const tempo = sch.rowsPerSecond;
    const loop = sch.loop;
    const notes = this.roll.notesAt(step, resume, this.buf);
    for (const note of notes) {
      let steps = note.duration;
      // A note never rings past the loop end; the loop start re-triggers what is still held.
      if (loop && step <= loop.end) steps = Math.min(steps, loop.end + 1 - step);
      // A column with a loaded sampled instrument plays samples; anything else uses the synthesiser.
      const inst = loadedInstrument(this.roll.lanes[note.lane]?.instrument ?? '');
      const seconds = steps / tempo;
      let opts: SampleOptions | undefined;
      if (inst?.kit) opts = { key: kitKey(this.roll, note) };
      else if (inst?.glide) {
        const prev = this.lastNote.get(note.lane);
        if (prev && time > prev.start && time - prev.end <= GLIDE_GAP_ROWS / tempo) opts = { fromMidi: prev.midi };
        this.lastNote.set(note.lane, { midi: note.midi, start: time, end: time + seconds });
      }
      const voice = (inst && playSample(this.ctx, this.out, inst, note, time, seconds, opts)) || playNote(this.ctx, this.out, note, time, seconds);
      this.onNote?.(voice, note, time);
    }
  }
}
