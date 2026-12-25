import micWorklet from './mic-worklet.js?url&no-inline';
import { CLEAN_RATE, cleaned, strength } from './clean.ts';
import { openDenoiser } from './denoise.ts';
import { pace } from './pace.ts';
import { levelOf, player, VOICE_RATE } from './player.ts';
import { stretcher } from './stretch.ts';

const DEAD_LEVEL = 0.0001;
const DEAD_FRAMES = 50;

export type Sound = Awaited<ReturnType<typeof openSound>>;

export const micTrouble = (e: unknown): string => {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return 'The microphone is blocked. Allow it for Kage in System Settings, Privacy & Security, Microphone.';
  if (name === 'NotFoundError') return 'No microphone was found. Connect one, then start again.';
  return e instanceof Error ? e.message : String(e);
};

const plainMic = (e: unknown) => { console.error('kage talk: no noise cleaning, using the plain microphone:', e); return undefined; };

export async function openSound(o: { onFrame: (frame: Int16Array, voice: number | undefined) => void; onLost: () => void }) {
  const input = new AudioContext({ sampleRate: CLEAN_RATE }), voice = player(new AudioContext({ sampleRate: VOICE_RATE }), stretcher(pace));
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
