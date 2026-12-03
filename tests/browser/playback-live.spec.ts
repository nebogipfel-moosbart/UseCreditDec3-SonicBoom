/**
 * Live playback in real Chromium with a real AudioContext: the sample dataset plays with steady timing
 * even while the page is busy, and pause, seek, loop, and stop behave.
 */
import { expect, test } from '@playwright/test';
import { engineBundle } from './engine-bundle';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.beforeEach(async ({ page }) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: await engineBundle() });
});

test('the sample dataset plays on a steady grid while the page is busy', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const D = (window as unknown as { Datenrolle: any }).Datenrolle;
    const table = D.sampleTable();
    const settings = Object.assign(D.settingsForTable(table), { tempo: 8 });
    const player = new D.Player();
    player.setRoll(D.compileRoll(table, settings), settings);
    const events: { time: number; step: number; scheduledAt: number }[] = [];
    player.onNoteScheduled = (time: number, step: number) =>
      events.push({ time, step, scheduledAt: player.context.currentTime });
    await player.play();
    // Busy main thread: block it for 60 ms every 150 ms, like a heavy page would.
    const until = performance.now() + 3000;
    while (performance.now() < until) {
      const block = performance.now() + 60;
      while (performance.now() < block) {
        /* busy */
      }
      await new Promise((res) => setTimeout(res, 90));
    }
    const state = player.state;
    const pos = player.position;
    player.stop();
    return { events, state, pos, ctxState: player.context.state };
  });
  expect(r.ctxState).toBe('running');
  expect(r.state).toBe('playing');
  expect(r.events.length).toBeGreaterThan(40);
  // Every note sits exactly on the grid of its step ...
  const t0 = r.events[0].time - r.events[0].step / 8;
  for (const e of r.events) expect(Math.abs(e.time - (t0 + e.step / 8))).toBeLessThan(1e-6);
  // ... and was handed to the audio clock before its time came.
  const late = r.events.filter((e) => e.scheduledAt > e.time);
  expect(late).toEqual([]);
  // The reading line advanced about 8 rows per second.
  expect(r.pos).toBeGreaterThan(18);
  expect(r.pos).toBeLessThan(30);
});

test('pause, seek, loop, and stop', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const D = (window as unknown as { Datenrolle: any }).Datenrolle;
    const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
    const table = D.sampleTable();
    const settings = Object.assign(D.settingsForTable(table), { tempo: 10 });
    const player = new D.Player();
    player.setRoll(D.compileRoll(table, settings), settings);
    const out: Record<string, unknown> = {};
    await player.play();
    await wait(500);
    player.pause();
    out.pausedState = player.state;
    out.pausedAt = player.position;
    await wait(300);
    out.stillAt = player.position;
    player.seekRow(40);
    out.seekRow = player.currentRow;
    player.setLoop(true, 40, 43);
    const steps: number[] = [];
    player.onNoteScheduled = (_t: number, step: number) => steps.push(step);
    await player.play();
    await wait(1200);
    out.loopSteps = steps.slice();
    out.loopPos = player.position;
    player.stop();
    out.stoppedState = player.state;
    out.stoppedRow = player.currentRow;
    player.setLoop(false);
    player.stop();
    out.rowAfterLoopOff = player.currentRow;
    return out;
  });
  expect(r.pausedState).toBe('paused');
  expect(r.pausedAt as number).toBeGreaterThan(2);
  expect(r.stillAt).toBe(r.pausedAt);
  expect(r.seekRow).toBe(40);
  const steps = r.loopSteps as number[];
  expect(steps.length).toBeGreaterThan(8);
  expect(steps.every((s) => s >= 40 && s <= 43)).toBe(true);
  expect(r.loopPos as number).toBeGreaterThanOrEqual(40);
  expect(r.loopPos as number).toBeLessThan(44);
  expect(r.stoppedState).toBe('stopped');
  expect(r.stoppedRow).toBe(40);
  expect(r.rowAfterLoopOff).toBe(0);
});

test('reaching the end stops playback and returns to the first row', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const D = (window as unknown as { Datenrolle: any }).Datenrolle;
    const table = D.tableFromColumns({ A: [1, 3, 2, 5] });
    const settings = Object.assign(D.settingsForTable(table), { tempo: 20 });
    const player = new D.Player();
    player.setRoll(D.compileRoll(table, settings), settings);
    const ended = new Promise<string>((res) => player.addEventListener('ended', () => res(player.state)));
    await player.play();
    const state = await Promise.race([ended, new Promise<string>((res) => setTimeout(() => res('timeout'), 3000))]);
    return { state, pos: player.position };
  });
  expect(r.state).toBe('stopped');
  expect(r.pos).toBe(0);
});
