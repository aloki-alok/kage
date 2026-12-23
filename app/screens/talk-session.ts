import type { TalkAct } from '../../src/core/app-contract.ts';
import type { TalkPhase } from '../design/TalkBar.tsx';
import { micTrouble, openSound, type Mic, type Sound } from '../host/sound.ts';
import { cue } from '../host/cues.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { endTalk } from '../hub-client/talk.ts';
import { talkTurns } from './talk-turns.ts';

export type TalkView = { phase: TalkPhase; muted: boolean; who?: 'you' | 'kage'; words?: string; note?: string; trouble?: string; used?: number; mics: Mic[]; mic?: string };
type Show = (view: TalkView | undefined, why?: string) => void;

const MIC_PREF = 'kage.mic';
const LOOK_MS = 120;
const NO_SOUND = 'No sound from';

function talkScreen(show: Show) {
  let view: TalkView = { phase: 'connecting', muted: false, mics: [] }, over = false;
  show(view);
  return {
    view: () => view,
    over: () => over,
    change(next: Partial<TalkView>) { if (over) return; view = { ...view, ...next }; show(view); },
    close(why?: string) { over = true; show(undefined, why); },
  };
}
export type TalkScreen = ReturnType<typeof talkScreen>;

function look(screen: TalkScreen, sound: Sound, phase: TalkPhase) {
  const view = screen.view(), silent = phase === 'listening' ? sound.silentMic() : undefined;
  const trouble = silent ? `${NO_SOUND} ${silent}. If the laptop lid is closed, open it or pick another microphone.` : view.trouble?.startsWith(NO_SOUND) ? undefined : view.trouble;
  if (phase !== view.phase || trouble !== view.trouble) screen.change({ phase, trouble });
}

const levelIn = (sound: Sound, { phase, muted }: TalkView) => (phase === 'speaking' ? sound.voice.level() : muted ? 0 : sound.micLevel() * 0.45);

type Speed = { quick: () => boolean; set: (speed: 'fast' | 'smart') => void };

async function showMics(sound: Sound, screen: TalkScreen) {
  const { list, used } = await sound.mics();
  screen.change({ mics: list, ...(used && { mic: used }) });
}

export function startTalk(key: string, show: Show, speed: Speed) {
  const id = crypto.randomUUID(), screen = talkScreen(show), connecting = () => screen.view().phase === 'connecting';
  let sound: Sound | undefined, turns: ReturnType<typeof talkTurns> | undefined;
  const looking = setInterval(() => { if (sound && turns && !connecting()) { look(screen, sound, turns.phase()); turns.settle(); } }, LOOK_MS);

  function end(why?: string) {
    if (screen.over()) return;
    clearInterval(looking);
    if (!connecting()) cue('end');
    screen.close(why);
    turns?.stop();
    sound?.close();
    endTalk(id);
  }

  function mute(on: boolean) {
    cue(on ? 'mute' : 'unmute');
    sound?.mute(on);
    turns?.reset();
    if (on) void sound?.voice.resume();
    screen.change({ muted: on, trouble: undefined });
  }

  const act = (what: TalkAct) => (what === 'hangup' ? end() : what === 'mute' ? mute(true) : speed.set(what));

  async function pick(mic: string) {
    writePref(MIC_PREF, mic);
    try {
      await sound?.useMic(mic);
      if (screen.view().muted) sound?.mute(true);
      screen.change({ mic, trouble: undefined });
    } catch (e) { screen.change({ trouble: micTrouble(e) }); }
  }

  async function openMic() {
    const mic = readPref(MIC_PREF);
    const opened = await openSound({ ...(mic && { micId: mic }), onFrame: f => { if (!connecting()) turns?.hear(f); }, onLost: () => end('The microphone went away. Start again when it is back.') });
    if (screen.over()) return void opened.close();
    sound = opened;
    await showMics(opened, screen);
    return opened;
  }

  async function open() {
    const opened = await openMic().catch((e: unknown) => end(micTrouble(e)));
    if (!opened || screen.over()) return;
    cue('start');
    turns = talkTurns({ id, sound: opened, screen, end, quick: speed.quick, act });
    const trouble = await turns.start(key);
    if (trouble) return end(trouble);
    if (connecting()) screen.change({ phase: 'listening', note: undefined });
    void turns.watchNews();
  }

  void open();
  return {
    key, end: () => end(), pick, mute,
    level: () => (sound ? levelIn(sound, screen.view()) : 0),
  };
}
