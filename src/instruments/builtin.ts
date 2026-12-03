/**
 * Registers the instruments Datenrolle computes itself (see generate.ts). Each one is built the first
 * time it is chosen, one zone at a time with a pause between zones, so the page stays responsive.
 */
import { registerInstrument, type InstrumentInfo, type SampledInstrument } from '../playback/instruments';
import { GEN_RATE, setPlan, type GeneratedId } from './generate';

const NAMES: Record<GeneratedId, { en: string; de: string }> = {
  bells: { en: 'Bells', de: 'Glocken' },
  glass: { en: 'Glass harmonica', de: 'Glasharmonika' },
  choir: { en: 'Choir (“ah”)', de: 'Chor („ah“)' },
  theremin: { en: 'Theremin', de: 'Theremin' },
  drums: { en: 'Drum kit', de: 'Schlagzeug' },
};

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function buildInstrument(id: GeneratedId): Promise<SampledInstrument> {
  const plan = setPlan(id);
  const zones = [];
  for (const make of plan.zones) {
    const z = make();
    const buffer = new AudioBuffer({ length: z.data.length, sampleRate: GEN_RATE, numberOfChannels: 1 });
    buffer.copyToChannel(z.data as Float32Array<ArrayBuffer>, 0);
    zones.push({ buffer, root: z.root, tune: z.tune, low: z.low, high: z.high, loopStart: z.loopStart, loopEnd: z.loopEnd, gain: z.gain });
    await pause();
  }
  return { id, zones, release: plan.release, glide: plan.glide, kit: plan.kit };
}

export function registerBuiltinInstruments(): void {
  for (const id of Object.keys(NAMES) as GeneratedId[]) {
    const info: InstrumentInfo = { id, name: NAMES[id], kind: 'builtin' };
    registerInstrument(info, () => buildInstrument(id));
  }
}
