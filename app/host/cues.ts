import { readPref, writePref } from './prefs.ts';

const PREF = 'kage.talkSounds';
const LOUDNESS = 0.05;
const NOTE_S = 0.16;
const GAP_S = 0.075;

const CUES = {
  start: [523, 784],
  end: [659, 440],
  mute: [440, 330],
  unmute: [330, 440],
  sent: [659, 988],
  news: [784, 988, 1175],
  trouble: [262, 247],
  fast: [880],
  smart: [587],
} as const;
export type Cue = keyof typeof CUES;

let out: AudioContext | undefined;

export const cuesOn = () => readPref(PREF) !== 'off';
export function setCues(on: boolean): void { writePref(PREF, on ? undefined : 'off'); }

export function cue(name: Cue): void {
  if (!cuesOn()) return;
  const sound = out ??= new AudioContext();
  void sound.resume();
  for (const [i, pitch] of CUES[name].entries()) {
    const note = sound.createOscillator(), level = sound.createGain(), at = sound.currentTime + 0.01 + i * GAP_S;
    note.type = 'sine';
    note.frequency.value = pitch;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(LOUDNESS, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_S);
    note.connect(level).connect(sound.destination);
    note.start(at);
    note.stop(at + NOTE_S);
  }
}
