import { readPref, usePref, writePref } from './prefs.ts';

const PREF = 'kage.talkSounds';
const LOUDNESS = 0.08;
const ATTACK_S = 0.003;
const FADE_S = 0.008;
const DECAYS_HEARD = 5.5;
const DULL_HZ = 1_600;
const CONTACT_SHARE = 0.25;
const CONTACT_S = 0.0015;
const MODES = [{ times: 1, share: 1, keeps: 1 }, { times: 2.76, share: 0.16, keeps: 0.35 }] as const;

type Tap = { hz: number; decay: number; at?: number; loud?: number };

const CUES = {
  start: [{ hz: 340, decay: 0.014, loud: 0.8 }, { hz: 680, at: 0.09, decay: 0.014 }],
  end: [{ hz: 460, decay: 0.014, loud: 0.8 }, { hz: 270, at: 0.09, decay: 0.022 }],
  mute: [{ hz: 270, decay: 0.016 }],
  unmute: [{ hz: 760, decay: 0.01, loud: 0.8 }],
  sent: [{ hz: 540, decay: 0.006, loud: 0.6 }, { hz: 540, at: 0.05, decay: 0.006, loud: 0.45 }],
  news: [],
  trouble: [{ hz: 300, decay: 0.014 }, { hz: 300, at: 0.15, decay: 0.014 }],
  faster: [{ hz: 600, decay: 0.006, loud: 0.6 }, { hz: 800, at: 0.045, decay: 0.006, loud: 0.7 }],
  slower: [{ hz: 520, decay: 0.006, loud: 0.6 }, { hz: 360, at: 0.07, decay: 0.012, loud: 0.7 }],
} as const satisfies Record<string, readonly Tap[]>;
export type Cue = keyof typeof CUES;
export const CUE_NAMES = Object.keys(CUES) as Cue[];

let out: AudioContext | undefined;

const cuesOn = () => readPref(PREF) !== 'off';
export const useCuesOn = () => usePref(PREF) !== 'off';
export function setCues(on: boolean): void { writePref(PREF, on ? undefined : 'off'); }

function noiseFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 1_073_741_823 - 1;
  };
}

function knock({ hz, decay, loud = 1 }: Tap, rate: number): Float32Array<ArrayBuffer> {
  const seconds = ATTACK_S + decay * DECAYS_HEARD, wave = new Float32Array(Math.ceil(seconds * rate));
  const noise = noiseFrom(7), pass = 1 - Math.exp(-2 * Math.PI * DULL_HZ / rate);
  let once = 0, twice = 0, peak = 0;
  for (let i = 0; i < wave.length; i++) {
    const t = i / rate;
    let raw = CONTACT_SHARE * noise() * Math.exp(-t / CONTACT_S);
    for (const { times, share, keeps } of MODES) raw += share * Math.sin(2 * Math.PI * hz * times * t) * Math.exp(-t / (decay * keeps));
    once += pass * (raw - once);
    twice += pass * (once - twice);
    const rise = Math.sin(Math.min(1, t / ATTACK_S) * Math.PI / 2) ** 2, fall = Math.min(1, (wave.length - 1 - i) / (FADE_S * rate));
    wave[i] = twice * rise * fall;
    peak = Math.max(peak, Math.abs(twice * rise * fall));
  }
  return wave.map(v => v * LOUDNESS * loud / peak);
}

export function playCue(name: Cue, sound: BaseAudioContext): void {
  const begin = sound.currentTime + 0.01;
  for (const tap of CUES[name] as readonly Tap[]) {
    const wave = knock(tap, sound.sampleRate), buffer = sound.createBuffer(1, wave.length, sound.sampleRate), source = sound.createBufferSource();
    buffer.copyToChannel(wave, 0);
    source.buffer = buffer;
    source.connect(sound.destination);
    source.start(begin + (tap.at ?? 0));
  }
}

export function cue(name: Cue): void {
  if (!cuesOn()) return;
  const sound = out ??= new AudioContext();
  void sound.resume();
  playCue(name, sound);
}
