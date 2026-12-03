/**
 * Connects the step scheduler to the synthesiser. Live playback and offline rendering
 * both use this class, so a step sounds the same in both.
 */
import type { CompiledRoll, NoteEvent } from './compile';
import type { StepScheduler, StepSink } from './scheduler';
import { playNote, type ScheduledVoice, type SynthOutput } from './synth';
import { loadedInstrument, playSample } from './instruments';

export class SynthSink implements StepSink {
  private readonly buf: NoteEvent[] = [];
  scheduler: StepScheduler | null = null;
  /** Called for every note handed to the audio graph (used for stopping voices and by tests). */
  onNote: ((voice: ScheduledVoice, note: NoteEvent, time: number) => void) | null = null;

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
      const voice =
        (inst && playSample(this.ctx, this.out, inst, note, time, steps / tempo)) || playNote(this.ctx, this.out, note, time, steps / tempo);
      this.onNote?.(voice, note, time);
    }
  }
}
