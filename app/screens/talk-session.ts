import type { TalkAct } from '../../src/core/app-contract.ts';
import type { TalkPhase, TalkWords } from '../design/TalkBar.tsx';
import { micTrouble, openSound, type Sound } from '../host/sound.ts';
import { nudgePace } from '../host/pace.ts';
import { samplePlaying } from '../host/sample.ts';
import { cue } from '../host/cues.ts';
import { endTalk, markTalk } from '../hub-client/talk.ts';
import { talkTurns } from './talk-turns.ts';
import { liveAt } from './talk-live.ts';

export type TalkView = { phase: TalkPhase; muted: boolean; since?: number; lines: TalkWords[]; note?: string; trouble?: string; live?: number };
type Show = (view: TalkView | undefined, why?: string) => void;

const LOOK_MS = 120;
const NO_SOUND = 'No sound from';

function talkScreen(show: Show) {
  let view: TalkView = { phase: 'connecting', muted: false, lines: [] }, over = false;
  show(view);
  return {
    view: () => view,
    over: () => over,
    change(next: Partial<TalkView>) { if (over) return; const live = liveAt(view, next, Date.now()); view = { ...view, ...next, ...(live !== undefined && { live }) }; show(view); },
    close(why?: string) { over = true; show(undefined, why); },
  };
}
export type TalkScreen = ReturnType<typeof talkScreen>;

function look(screen: TalkScreen, sound: Sound, phase: TalkPhase) {
  const view = screen.view(), silent = phase === 'listening' ? sound.silentMic() : undefined;
  const trouble = silent ? `${NO_SOUND} ${silent}. If the laptop lid is closed, open it or choose another microphone in System Settings, Sound.` : view.trouble?.startsWith(NO_SOUND) ? undefined : view.trouble;
  if (phase !== view.phase || trouble !== view.trouble) screen.change({ phase, trouble });
}

const levelIn = (sound: Sound, { phase, muted }: TalkView) => (phase === 'speaking' ? sound.voice.level() : muted ? 0 : sound.micLevel() * 0.45);

function begin(screen: TalkScreen) {
  cue('start');
  screen.change({ since: Date.now() });
}

function speakFaster(on: boolean) {
  cue(on ? 'faster' : 'slower');
  nudgePace(on ? 1 : -1);
}

const panelPainted = () => new Promise<void>(done => { requestAnimationFrame(() => setTimeout(done)); });

export function startTalk(key: string, show: Show) {
  const id = crypto.randomUUID(), screen = talkScreen(show), connecting = () => screen.view().phase === 'connecting';
  let sound: Sound | undefined, turns: ReturnType<typeof talkTurns> | undefined;
  const looking = setInterval(() => { if (sound && turns && !connecting()) { look(screen, sound, turns.phase()); turns.settle(); } }, LOOK_MS);

  function end(why?: string) {
    if (screen.over()) return;
    clearInterval(looking);
    if (!connecting()) cue('end');
    else if (why) cue('trouble');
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

  const acts: Record<TalkAct, () => void> = {
    hangup: () => end(),
    mute: () => mute(true),
    quiet: () => screen.change({ note: 'Quiet until you speak' }),
    'talk-faster': () => speakFaster(true),
    'talk-slower': () => speakFaster(false),
  };
  const act = (what: TalkAct) => acts[what]();

  async function openMic() {
    await panelPainted();
    if (screen.over()) return;
    const opened = await openSound({ onFrame: (f, voice) => { if (!samplePlaying()) turns?.hear(f, voice); }, onLost: () => { markTalk(id, 'mic-lost', 0); end('The microphone went away. Start again when it is back.'); } });
    if (screen.over()) return void opened.close();
    sound = opened;
    return opened;
  }

  async function open() {
    const opened = await openMic().catch((e: unknown) => end(micTrouble(e)));
    if (!opened || screen.over()) return;
    begin(screen);
    turns = talkTurns({ id, sound: opened, screen, end, act });
    const trouble = await turns.start(key);
    if (trouble) return end(trouble);
    if (connecting()) screen.change({ phase: 'listening', note: undefined });
    void turns.watchNews();
  }

  void open();
  return {
    key, end, mute,
    level: () => (sound ? levelIn(sound, screen.view()) : 0),
  };
}
