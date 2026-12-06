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

/**
 * Start time for an oscillator that continues a note begun at `when` (< 0) in an earlier context.
 * Browsers start an oscillator on the first whole sample at or after its start time, with phase 0.
 * The new oscillator starts on the first sample from 0 on where the original's phase comes round
 * to a whole cycle (within 1/10,000 of a cycle), so its waveform lines up with the original.
 * The few samples before it fall in the part of an export segment that is thrown away.
 */
export function phaseMatchedStart(when: number, freq: number, sampleRate: number): number {
  const began = Math.ceil(when * sampleRate);
  const perSample = freq / sampleRate;
  let best = 0;
  let bestDist = 1;
  for (let k = 0; k < sampleRate; k++) {
    const cycles = (k - began) * perSample;
    const d = Math.abs(cycles - Math.round(cycles));
    if (d < bestDist) {
      best = k;
      bestDist = d;
      if (d < 1e-4) break;
    }
  }
  // Just before the sample, so rounding can never push the start to the next one.
  return best === 0 ? 0 : (best - 1e-3) / sampleRate;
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
 *
 * A negative `when` means the note began before this context's time 0: export renders long pieces
 * in segments, and a note that is still sounding where a segment begins continues from the level and
 * waveform phase it has reached. Returns null when such a note has already ended.
 */
export function playNote(
  ctx: BaseAudioContext,
  out: SynthOutput,
  note: NoteEvent,
  when: number,
  seconds: number,
): ScheduledVoice | null {
  const len = Math.max(0.02, seconds);
  const attackEnd = when + Math.min(ENVELOPE.attack, len / 2);
  const end = when + len;
  const stopAt = end + ENVELOPE.tail;
  if (stopAt <= 0) return null;

  const osc = ctx.createOscillator();
  const step = Math.round(Math.min(1, Math.max(0, note.timbre)) * (TIMBRE_STEPS - 1));
  osc.setPeriodicWave(out.waves[step]);
  osc.frequency.value = note.freq;

  const gain = ctx.createGain();
  const peak = VOICE_PEAK * (0.15 + 0.85 * note.velocity * note.velocity);
  const held = peak * ENVELOPE.sustain;
  const g = gain.gain;
  let startAt = when;
  if (when >= 0) {
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(peak, attackEnd);
    g.setTargetAtTime(held, attackEnd, ENVELOPE.decay);
    g.setTargetAtTime(0, end, ENVELOPE.release);
  } else {
    // Continue the envelope from the level it has at time 0.
    if (attackEnd > 0) {
      g.setValueAtTime((peak * -when) / (attackEnd - when), 0);
      g.linearRampToValueAtTime(peak, attackEnd);
      g.setTargetAtTime(held, attackEnd, ENVELOPE.decay);
      g.setTargetAtTime(0, end, ENVELOPE.release);
    } else {
      const decayed = (t: number) => held + (peak - held) * Math.exp(-(t - attackEnd) / ENVELOPE.decay);
      if (end > 0) {
        g.setValueAtTime(decayed(0), 0);
        g.setTargetAtTime(held, 0, ENVELOPE.decay);
        g.setTargetAtTime(0, end, ENVELOPE.release);
      } else {
        g.setValueAtTime(decayed(end) * Math.exp(end / ENVELOPE.release), 0);
        g.setTargetAtTime(0, 0, ENVELOPE.release);
      }
    }
    startAt = phaseMatchedStart(when, Math.fround(note.freq), ctx.sampleRate);
  }

  const pan = ctx.createStereoPanner();
  pan.pan.value = note.pan;

  osc.connect(gain);
  gain.connect(pan);
  pan.connect(out.input);
  osc.start(startAt);
  osc.stop(stopAt);
  osc.onended = () => {
    try {
      pan.disconnect();
    } catch {
      /* ignore */
    }
  };
  return { osc, gain, start: when, end: stopAt };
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
