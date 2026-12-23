import { useSyncExternalStore } from 'react';
import { pace } from './pace.ts';
import { stretcher } from './stretch.ts';

type Sample = { voice?: string; playing?: boolean; trouble?: string };
let now: Sample = {}, out: AudioContext | undefined, source: AudioBufferSourceNode | undefined;
const listeners = new Set<() => void>();
const show = (next: Sample) => { now = next; for (const tell of listeners) tell(); };

export const samplePlaying = () => now.playing === true;
export function stopSample(): void { source?.stop(); source = undefined; show({}); }

export async function playSample(voice: string, clip: () => Promise<ArrayBuffer>): Promise<void> {
  const again = now.voice === voice && !now.trouble;
  stopSample();
  if (again) return;
  const mine: Sample = { voice };
  show(mine);
  const sound = out ??= new AudioContext({ sampleRate: 24_000 });
  void sound.resume();
  try {
    const whole = await sound.decodeAudioData(await clip());
    if (now !== mine) return;
    const paced = stretcher(pace), first = paced.push(whole.getChannelData(0)), last = paced.rest();
    const buffer = sound.createBuffer(1, first.length + last.length, whole.sampleRate), node = sound.createBufferSource();
    buffer.copyToChannel(first, 0);
    buffer.copyToChannel(last, 0, first.length);
    node.buffer = buffer;
    node.connect(sound.destination);
    node.onended = () => { if (source === node) { source = undefined; show({}); } };
    source = node;
    show({ voice, playing: true });
    node.start();
  } catch (e) {
    if (now === mine) show({ voice, trouble: e instanceof Error ? e.message : String(e) });
  }
}

function watch(tell: () => void) {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
}
export const useSample = () => useSyncExternalStore(watch, () => now);
