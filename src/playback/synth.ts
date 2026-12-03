/**
 * The built-in synthesiser. It needs no downloads and works on any BaseAudioContext,
 * so live playback (AudioContext) and export (OfflineAudioContext) build the very same sound.
 *
 * Each note: an oscillator with a brightness-controlled waveform, a soft piano-like envelope,
 * and a stereo panner. All notes go through one master gain and a gentle limiter.
 */
import type { NoteEvent } from './compile';

/** Number of brightness steps; timbre 0..1 is rounded to one of these waveforms. */
export const TIMBRE_STEPS = 9;
const HARMONICS = 24;

export const ENVELOPE = {
  attack: 0.008,
  /** Level the note settles towards while held, relative to its peak. */
  sustain: 0.35,
  /** Time constant (seconds) of the fall from peak to sustain. */
  decay: 0.6,
  /** Time constant (seconds) of the fade after the note ends. */
  release: 0.06,
  /** How long after the note's end the oscillator keeps running (about 8 release time constants). */
  tail: 0.5,
};

/** Peak amplitude of a note at full velocity, before the master gain. */
const VOICE_PEAK = 0.3;

export interface SynthOutput {
  /** Where notes connect. */
  input: GainNode;
  master: GainNode;
  limiter: DynamicsCompressorNode;
  waves: PeriodicWave[];
  /** Disconnect everything from the destination. */
  dispose(): void;
}

/** Harmonic amplitudes for a brightness: 0 is nearly a sine, 1 is a sawtooth. */
export function harmonicAmplitudes(timbre: number): Float32Array {
  const t = Math.min(1, Math.max(0, timbre));
  const p = 3.5 - 2.5 * t;
  const imag = new Float32Array(HARMONICS + 1);
  for (let n = 1; n <= HARMONICS; n++) imag[n] = 1 / Math.pow(n, p);
  return imag;
}

/** Master gain that keeps many voices from clipping: fewer than 3 voices play at full volume. */
export function masterGainFor(volume: number, voices: number): number {
  return volume / Math.sqrt(Math.max(1, voices / 2));
}

export function createSynthOutput(
  ctx: BaseAudioContext,
  destination: AudioNode,
  volume: number,
  voices: number,
): SynthOutput {
  const master = ctx.createGain();
  master.gain.value = masterGainFor(volume, voices);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 8;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.2;
  master.connect(limiter);
  limiter.connect(destination);
  const waves: PeriodicWave[] = [];
  for (let i = 0; i < TIMBRE_STEPS; i++) {
    const imag = harmonicAmplitudes(i / (TIMBRE_STEPS - 1));
    const real = new Float32Array(imag.length);
    waves.push(ctx.createPeriodicWave(real, imag));
  }
  return {
    input: master,
    master,
    limiter,
    waves,
    dispose() {
      try {
        master.disconnect();
        limiter.disconnect();
      } catch {
        /* already disconnected */
      }
    },
  };
}

/** A note that has been handed to the audio graph, so it can be silenced early. */
export interface ScheduledVoice {
  /** The sound source: an oscillator (synthesiser) or a buffer source (sampled instrument). */
  osc: AudioScheduledSourceNode;
  gain: GainNode;
  start: number;
  end: number;
}

/**
 * Schedule one note. `when` and `seconds` are in the context's time.
 * Returns the voice so the transport can stop it on pause or seek.
 */
export function playNote(
  ctx: BaseAudioContext,
  out: SynthOutput,
  note: NoteEvent,
  when: number,
  seconds: number,
): ScheduledVoice {
  const osc = ctx.createOscillator();
  const step = Math.round(Math.min(1, Math.max(0, note.timbre)) * (TIMBRE_STEPS - 1));
  osc.setPeriodicWave(out.waves[step]);
  osc.frequency.value = note.freq;

  const gain = ctx.createGain();
  const peak = VOICE_PEAK * (0.15 + 0.85 * note.velocity * note.velocity);
  const g = gain.gain;
  const len = Math.max(0.02, seconds);
  const attackEnd = when + Math.min(ENVELOPE.attack, len / 2);
  const end = when + len;
  g.setValueAtTime(0, when);
  g.linearRampToValueAtTime(peak, attackEnd);
  g.setTargetAtTime(peak * ENVELOPE.sustain, attackEnd, ENVELOPE.decay);
  g.setTargetAtTime(0, end, ENVELOPE.release);

  const pan = ctx.createStereoPanner();
  pan.pan.value = note.pan;

  osc.connect(gain);
  gain.connect(pan);
  pan.connect(out.input);
  osc.start(when);
  osc.stop(end + ENVELOPE.tail);
  osc.onended = () => {
    try {
      pan.disconnect();
    } catch {
      /* ignore */
    }
  };
  return { osc, gain, start: when, end: end + ENVELOPE.tail };
}

/** Fade a voice out quickly (about 30 ms) from `when`, used by pause, stop, and seek. */
export function silenceVoice(voice: ScheduledVoice, when: number): void {
  try {
    if (voice.start >= when) {
      voice.osc.stop(when);
      return;
    }
    const g = voice.gain.gain;
    g.cancelScheduledValues(when);
    g.setTargetAtTime(0, when, 0.008);
    voice.osc.stop(when + 0.05);
  } catch {
    /* the voice already ended */
  }
}
