/** Small signal-analysis helpers for checking rendered audio in tests. */

/** Frequency from upward zero crossings (linearly interpolated) in samples [from, to). */
export function zeroCrossingFrequency(x: Float32Array | number[], sampleRate: number, from: number, to: number): number {
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = Math.max(1, from); i < to; i++) {
    const a = x[i - 1];
    const b = x[i];
    if (a < 0 && b >= 0) {
      const t = i - 1 + a / (a - b);
      if (first < 0) first = t;
      last = t;
      count++;
    }
  }
  if (count < 2) return NaN;
  return ((count - 1) * sampleRate) / (last - first);
}

/** Root-mean-square level of samples [from, to). */
export function rms(x: Float32Array | number[], from: number, to: number): number {
  let s = 0;
  let n = 0;
  for (let i = Math.max(0, from); i < Math.min(x.length, to); i++) {
    s += x[i] * x[i];
    n++;
  }
  return n ? Math.sqrt(s / n) : 0;
}

/** Strength of one frequency in samples [from, to) (Goertzel algorithm, Hann window). */
export function toneStrength(x: Float32Array | number[], sampleRate: number, freq: number, from: number, to: number): number {
  const n = to - from;
  const w = (2 * Math.PI * freq) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    const s0 = x[from + i] * win + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - coeff * s1 * s2) / n;
}

/**
 * Note onsets: times (seconds) where the level rises from below `quiet` to above `loud`
 * (both relative to the loudest 5 ms window).
 */
export function onsets(x: Float32Array | number[], sampleRate: number, quiet = 0.02, loud = 0.2): number[] {
  const win = Math.round(sampleRate * 0.001);
  const env: number[] = [];
  for (let i = 0; i + win <= x.length; i += win) {
    let m = 0;
    for (let j = i; j < i + win; j++) m = Math.max(m, Math.abs(x[j]));
    env.push(m);
  }
  const peak = Math.max(...env);
  const out: number[] = [];
  let armed = true;
  for (let k = 0; k < env.length; k++) {
    if (armed && env[k] > loud * peak) {
      // walk back to the first window above the quiet level
      let j = k;
      while (j > 0 && env[j - 1] > quiet * peak) j--;
      let i = j * win;
      while (i < x.length && Math.abs(x[i]) < quiet * peak) i++;
      out.push(i / sampleRate);
      armed = false;
    } else if (!armed && env[k] < quiet * peak) {
      armed = true;
    }
  }
  return out;
}
