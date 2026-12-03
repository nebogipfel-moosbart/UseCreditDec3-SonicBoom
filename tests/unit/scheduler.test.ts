import { describe, expect, it } from 'vitest';
import { StepScheduler } from '../../src/playback/scheduler';

/** Run a scheduler against a simulated clock whose timer fires late by up to `jitter` seconds. */
function simulate(opts: {
  tempo: number;
  steps: number;
  seconds: number;
  jitter: number;
  loop?: { start: number; end: number };
  seed?: number;
  onTick?: (now: number, sch: StepScheduler) => void;
}) {
  const scheduled: { step: number; time: number; at: number; resume: boolean }[] = [];
  let now = 0;
  const sch = new StepScheduler(
    { scheduleStep: (step, time, resume) => scheduled.push({ step, time, at: now, resume }) },
    opts.tempo,
    opts.steps,
  );
  if (opts.loop) sch.setLoop(opts.loop);
  sch.start(0, 0.05);
  let seed = opts.seed ?? 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  while (now < opts.seconds) {
    sch.tick(now);
    opts.onTick?.(now, sch);
    now += 0.025 + rnd() * opts.jitter;
  }
  return { scheduled, sch };
}

describe('look-ahead scheduler', () => {
  it('puts every step exactly on the beat grid despite timer jitter', () => {
    const { scheduled } = simulate({ tempo: 8, steps: 200, seconds: 30, jitter: 0.1 });
    expect(scheduled.length).toBe(200);
    scheduled.forEach((s, i) => {
      expect(s.step).toBe(i);
      expect(Math.abs(s.time - (0.05 + i / 8))).toBeLessThan(1e-9);
    });
  });

  it('never schedules a step after its time has passed when jitter stays under the look-ahead', () => {
    const { scheduled } = simulate({ tempo: 20, steps: 1000, seconds: 60, jitter: 0.12 });
    const late = scheduled.filter((s) => s.time < s.at);
    expect(late).toEqual([]);
  });

  it('does not drift over a long run (100,000 steps)', () => {
    const { scheduled } = simulate({ tempo: 40, steps: 100000, seconds: 2600, jitter: 0.05 });
    const last = scheduled[scheduled.length - 1];
    expect(last.step).toBe(99999);
    expect(Math.abs(last.time - (0.05 + 99999 / 40))).toBeLessThan(1e-6);
  });

  it('loops seamlessly: the loop start follows the loop end after exactly one step', () => {
    const { scheduled } = simulate({ tempo: 4, steps: 20, seconds: 10, jitter: 0.05, loop: { start: 2, end: 5 } });
    const steps = scheduled.map((s) => s.step);
    expect(steps.slice(0, 14)).toEqual([0, 1, 2, 3, 4, 5, 2, 3, 4, 5, 2, 3, 4, 5]);
    for (let i = 1; i < scheduled.length; i++) {
      expect(scheduled[i].time - scheduled[i - 1].time).toBeCloseTo(0.25, 9);
    }
    // the first step after each jump is flagged so held notes restart
    expect(scheduled[6].resume).toBe(true);
    expect(scheduled[7].resume).toBe(false);
  });

  it('changes tempo without a gap or a jump', () => {
    let changed = false;
    const { scheduled } = simulate({
      tempo: 4,
      steps: 40,
      seconds: 8,
      jitter: 0.02,
      onTick: (now, sch) => {
        if (!changed && now > 2) {
          sch.setTempo(8);
          changed = true;
        }
      },
    });
    const gaps = scheduled.slice(1).map((s, i) => s.time - scheduled[i].time);
    expect(gaps.every((g) => Math.abs(g - 0.25) < 1e-9 || Math.abs(g - 0.125) < 1e-9)).toBe(true);
    const firstFast = gaps.findIndex((g) => Math.abs(g - 0.125) < 1e-9);
    expect(gaps.slice(firstFast).every((g) => Math.abs(g - 0.125) < 1e-9)).toBe(true);
  });

  it('reports the position under the reading line, including after loop jumps', () => {
    const { sch } = simulate({ tempo: 4, steps: 20, seconds: 1, jitter: 0, loop: { start: 0, end: 3 } });
    expect(sch.positionAt(0.05)).toBeCloseTo(0, 9);
    expect(sch.positionAt(0.05 + 0.5)).toBeCloseTo(2, 9);
    expect(sch.positionAt(0.05 + 0.99)).toBeCloseTo(3.96, 9);
    expect(sch.positionAt(0.05 + 1.1)).toBeCloseTo(0.4, 9);
  });

  it('finishes at the last step and reports the end time', () => {
    const { scheduled, sch } = simulate({ tempo: 10, steps: 5, seconds: 2, jitter: 0 });
    expect(scheduled.length).toBe(5);
    expect(sch.endTime).toBeCloseTo(0.55, 9);
    expect(sch.positionAt(5)).toBe(5);
  });
});
