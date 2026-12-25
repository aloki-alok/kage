import type { stretcher } from './stretch.ts';

export const VOICE_RATE = 24_000;
const TAIL_MS = 80;

export function levelOf(meter: AnalyserNode): number {
  const data = new Float32Array(meter.fftSize);
  meter.getFloatTimeDomainData(data);
  return Math.min(1, Math.sqrt(data.reduce((n, v) => n + v * v, 0) / data.length) * 5);
}

export function player(out: AudioContext, paced: ReturnType<typeof stretcher>) {
  const meter = out.createAnalyser();
  meter.connect(out.destination);
  const playing = new Set<AudioBufferSourceNode>();
  let paused = false;
  const wake = async () => { if (!paused && out.state !== 'running' && out.state !== 'closed') await out.resume(); };
  void wake();
  let until = 0, starts: { n: number; of: object; at: number }[] = [], next: { n: number; of: object } | undefined;

  function queue(samples: Float32Array<ArrayBuffer>) {
    if (!samples.length) return;
    void wake();
    const buffer = out.createBuffer(1, samples.length, VOICE_RATE), source = out.createBufferSource();
    buffer.copyToChannel(samples, 0);
    source.buffer = buffer;
    source.connect(meter);
    playing.add(source);
    source.onended = () => playing.delete(source);
    until = Math.max(until, out.currentTime + 0.05);
    if (next) { starts.push({ ...next, at: until }); next = undefined; }
    source.start(until);
    until += buffer.duration;
  }

  let running: ReturnType<typeof setTimeout> | undefined;
  const finish = () => { clearTimeout(running); queue(paced.rest()); };
  return {
    say(n: number, of: object) { finish(); next = { n, of }; },
    play(base64: string) {
      const raw = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      queue(paced.push(Float32Array.from(new Int16Array(raw.buffer), v => v / 32768)));
      clearTimeout(running);
      running = setTimeout(finish, Math.max(0, (until - out.currentTime) * 1_000 - TAIL_MS));
    },
    hush() { clearTimeout(running); paced.rest(); for (const s of playing) s.stop(); playing.clear(); until = 0; starts = []; },
    pause: () => { paused = true; return out.suspend(); },
    resume: () => { paused = false; return out.resume(); },
    busy: () => until > out.currentTime,
    aloud: () => until > out.currentTime && out.state === 'running',
    sentence: () => starts.findLast(s => s.at <= out.currentTime),
    level: () => levelOf(meter),
    close: () => { clearTimeout(running); return out.close(); },
  };
}
