import micWorklet from './mic-worklet.js?url&no-inline';
import { CLEAN_RATE, cleaned, strength } from './clean.ts';
import { openDenoiser } from './denoise.ts';
import { pace } from './pace.ts';
import { stretcher } from './stretch.ts';

const VOICE_RATE = 24_000;
const TAIL_MS = 80;
const DEAD_LEVEL = 0.0001;
const DEAD_FRAMES = 50;

export type Sound = Awaited<ReturnType<typeof openSound>>;

export const micTrouble = (e: unknown): string => {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return 'The microphone is blocked. Allow it for Kage in System Settings, Privacy & Security, Microphone.';
  if (name === 'NotFoundError') return 'No microphone was found. Connect one, then start again.';
  return e instanceof Error ? e.message : String(e);
};

function levelOf(meter: AnalyserNode): number {
  const data = new Float32Array(meter.fftSize);
  meter.getFloatTimeDomainData(data);
  return Math.min(1, Math.sqrt(data.reduce((n, v) => n + v * v, 0) / data.length) * 5);
}

function player() {
  const out = new AudioContext({ sampleRate: VOICE_RATE }), meter = out.createAnalyser();
  meter.connect(out.destination);
  const playing = new Set<AudioBufferSourceNode>(), paced = stretcher(pace);
  let until = 0, starts: { n: number; of: object; at: number }[] = [], next: { n: number; of: object } | undefined;

  function queue(samples: Float32Array<ArrayBuffer>) {
    if (!samples.length) return;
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
    pause: () => out.suspend(),
    resume: () => out.resume(),
    busy: () => until > out.currentTime,
    aloud: () => until > out.currentTime && out.state === 'running',
    sentence: () => starts.findLast(s => s.at <= out.currentTime),
    level: () => levelOf(meter),
    close: () => { clearTimeout(running); return out.close(); },
  };
}

const plainMic = (e: unknown) => { console.error('kage talk: no noise cleaning, using the plain microphone:', e); return undefined; };

export async function openSound(o: { onFrame: (frame: Int16Array, voice: number | undefined) => void; onLost: () => void }) {
  const input = new AudioContext({ sampleRate: CLEAN_RATE }), voice = player();
  const meter = input.createAnalyser();
  let stream: MediaStream | undefined, source: MediaStreamAudioSourceNode | undefined, frames: AudioWorkletNode | undefined, dead = 0, heardAnything = false, closed = false;
  let denoiser: Awaited<ReturnType<typeof openDenoiser>> | undefined;

  async function useMic(): Promise<void> {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    if (closed) return mic.getTracks().forEach(t => t.stop());
    stream?.getTracks().forEach(t => t.stop());
    source?.disconnect();
    stream = mic;
    dead = 0;
    heardAnything = false;
    source = input.createMediaStreamSource(mic);
    source.connect(meter);
    if (frames) source.connect(frames);
    mic.getAudioTracks()[0]!.onended = () => { if (stream === mic) o.onLost(); };
  }

  function close() {
    closed = true;
    stream?.getTracks().forEach(t => t.stop());
    denoiser?.close();
    denoiser = undefined;
    void input.close();
    void voice.close();
  }

  try {
    [denoiser] = await Promise.all([openDenoiser().catch(plainMic), input.audioWorklet.addModule(micWorklet)]);
    frames = new AudioWorkletNode(input, 'mic');
    frames.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (closed || !stream?.getAudioTracks()[0]?.enabled) return;
      heardAnything ||= strength(e.data) >= DEAD_LEVEL;
      dead = heardAnything ? 0 : dead + 1;
      const { frame, voice: like } = cleaned(e.data, denoiser?.clean);
      o.onFrame(frame, like);
    };
    await useMic();
  } catch (e) { close(); throw e; }

  return {
    voice, close,
    micLevel: () => levelOf(meter),
    mute(on: boolean) { stream?.getAudioTracks().forEach(t => { t.enabled = !on; }); dead = 0; },
    silentMic: () => (dead >= DEAD_FRAMES ? stream?.getAudioTracks()[0]?.label || 'this microphone' : undefined),
  };
}
