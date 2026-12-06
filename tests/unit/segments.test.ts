/** Helpers that let export render long pieces in parts: sample-exact note starts and notes that continue. */
import { describe, expect, it } from 'vitest';
import { onSample } from '../../src/playback/sink';
import { phaseMatchedStart } from '../../src/playback/synth';
import { glideState } from '../../src/playback/instruments';
import { StepScheduler } from '../../src/playback/scheduler';

const SR = 44100;

describe('note starts on whole samples', () => {
  it('moves a time that lies on a sample a thousandth of a sample earlier, and leaves 0 and other times alone', () => {
    expect(onSample(0, SR)).toBe(0);
    expect(onSample(1.5, SR) * SR).toBeCloseTo(66150 - 1e-3, 6);
    expect(Math.ceil(onSample(31 / 6, SR) * SR)).toBe(227850);
    expect(Math.ceil(onSample(31 / 6 - 4, SR) * SR)).toBe(227850 - 4 * SR);
    expect(onSample(0.1234567, SR)).toBe(0.1234567);
  });
});

describe('a synthesiser note that continues in a later part', () => {
  it('starts its oscillator on a sample where the original has completed whole cycles', () => {
    for (const [when, freq] of [
      [-12.345, 261.6255653005986],
      [-0.5, 440],
      [-600.25, 1046.502261202995],
      [-3, 65.40639132514966],
    ]) {
      const f = Math.fround(freq);
      const start = phaseMatchedStart(when, f, SR);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(start).toBeLessThan(1);
      const k = Math.ceil(start * SR);
      const cycles = (k - Math.ceil(when * SR)) * (f / SR);
      expect(Math.abs(cycles - Math.round(cycles)), `${freq} Hz from ${when} s`).toBeLessThan(2e-4);
    }
  });
});

describe('a sliding note that continues in a later part', () => {
  it('has played the sum of its block-wise rates, and keeps the final rate after the slide', () => {
    const when = -1.234;
    const s = glideState(when, 0.8, 1.3, 0.09, SR);
    expect(s.rate).toBe(1.3);
    // After the slide the rate is constant: starting 689 blocks (about 2 s) earlier adds exactly that rate's worth.
    const earlier = (689 * 128) / SR;
    const later = glideState(when - earlier, 0.8, 1.3, 0.09, SR);
    expect(later.position - s.position).toBeCloseTo(earlier * 1.3, 9);
    // The position lies between sliding at the slower and the faster rate the whole time.
    expect(s.position).toBeGreaterThan(-when * 0.8);
    expect(s.position).toBeLessThan(-when * 1.3);
  });

  it('reports the rate part-way through the slide', () => {
    const s = glideState(-0.03, 1, 2, 0.09, SR);
    expect(s.rate).toBeGreaterThan(1);
    expect(s.rate).toBeLessThan(2);
  });
});

describe('scheduler start without resume', () => {
  it('lets the first step skip notes that are already sounding', () => {
    const calls: boolean[] = [];
    const sch = new StepScheduler({ scheduleStep: (_s, _t, resume) => calls.push(resume) }, 4, 10);
    sch.start(3, 0, false);
    sch.tick(0);
    expect(calls[0]).toBe(false);
    sch.start(3, 0);
    calls.length = 0;
    sch.tick(0);
    expect(calls[0]).toBe(true);
  });
});
