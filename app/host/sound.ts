import micWorklet from './mic-worklet.js?url&no-inline';
import { loudness } from './turns.ts';

const MIC_RATE = 16_000;
const VOICE_RATE = 24_000;
const DEAD_LEVEL = 0.0001;
const DEAD_FRAMES = 50;

export type Mic = { id: string; label: string };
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
  const playing = new Set<AudioBufferSourceNode>();
  let until = 0, starts: { n: number; of: object; at: number }[] = [], next: { n: number; of: object } | undefined;
  return {
    say(n: number, of: object) { next = { n, of }; },
    play(base64: string) {
      const raw = Uint8Array.from(atob(base64), c => c.charCodeAt(0)), samples = new Int16Array(raw.buffer);
      if (!samples.length) return;
      const buffer = out.createBuffer(1, samples.length, VOICE_RATE), source = out.createBufferSource();
      buffer.getChannelData(0).set(Float32Array.from(samples, v => v / 32768));
      source.buffer = buffer;
      source.connect(meter);
      playing.add(source);
      source.onended = () => playing.delete(source);
      until = Math.max(until, out.currentTime + 0.05);
      if (next) { starts.push({ ...next, at: until }); next = undefined; }
      source.start(until);
      until += buffer.duration;
    },
    hush() { for (const s of playing) s.stop(); playing.clear(); until = 0; starts = []; },
    pause: () => out.suspend(),
    resume: () => out.resume(),
    busy: () => until > out.currentTime,
    aloud: () => until > out.currentTime && out.state === 'running',
    sentence: () => starts.findLast(s => s.at <= out.currentTime),
    level: () => levelOf(meter),
    close: () => out.close(),
  };
}

export async function openSound(o: { micId?: string; onFrame: (frame: Int16Array) => void; onLost: () => void }) {
  const input = new AudioContext({ sampleRate: MIC_RATE }), voice = player();
  const meter = input.createAnalyser();
  let stream: MediaStream | undefined, source: MediaStreamAudioSourceNode | undefined, frames: AudioWorkletNode | undefined, dead = 0, heardAnything = false, closed = false;

  async function useMic(id?: string): Promise<void> {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(id && { deviceId: { exact: id } }), echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      .catch((e: unknown) => { if (id && e instanceof DOMException && e.name === 'OverconstrainedError') return undefined; throw e; });
    if (!mic) return useMic();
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
    void input.close();
    void voice.close();
  }

  try {
    await input.audioWorklet.addModule(micWorklet);
    frames = new AudioWorkletNode(input, 'mic');
    frames.port.onmessage = (e: MessageEvent<Int16Array>) => {
      if (closed || !stream?.getAudioTracks()[0]?.enabled) return;
      heardAnything ||= loudness(e.data) >= DEAD_LEVEL;
      dead = heardAnything ? 0 : dead + 1;
      o.onFrame(e.data);
    };
    await useMic(o.micId);
  } catch (e) { close(); throw e; }

  return {
    voice, useMic, close,
    micLevel: () => levelOf(meter),
    mute(on: boolean) { stream?.getAudioTracks().forEach(t => { t.enabled = !on; }); dead = 0; },
    silentMic: () => (dead >= DEAD_FRAMES ? stream?.getAudioTracks()[0]?.label || 'this microphone' : undefined),
    async mics(): Promise<{ list: Mic[]; used?: string }> {
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput').map(d => ({ id: d.deviceId, label: d.label || 'Microphone' }));
      const used = stream?.getAudioTracks()[0]?.getSettings().deviceId;
      return { list, ...(used && { used }) };
    },
  };
}
