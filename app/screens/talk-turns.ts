import type { TalkAct, TalkEvent } from '../../src/core/app-contract.ts';
import type { TalkPhase } from '../design/TalkBar.tsx';
import type { Sound } from '../host/sound.ts';
import { joined, listener } from '../host/turns.ts';
import { cue } from '../host/cues.ts';
import { markTalk, talkStep } from '../hub-client/talk.ts';
import type { TalkScreen } from './talk-session.ts';

type Turn = { stop: AbortController; begun?: boolean; failed?: boolean; soundAt?: number; told?: boolean };
type Room = { id: string; sound: Sound; screen: TalkScreen; end: (why?: string) => void; act: (act: TalkAct) => void };
type Clip = { pcm: Int16Array<ArrayBuffer>; spoken: string };
type State = { open: Set<Turn>; answering?: Turn; newest?: Turn; thinking: boolean; reading: boolean; cut: string; leaving: boolean; greeted: boolean; early: Clip[]; staying?: { note: string; until: number } | undefined };

const RETRY_MS = 3_000;
const NOTE_STAYS_MS = 6_000;
const SILENT_MS = 3_000;
const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function heard({ sound: { voice }, screen }: Room, s: State, turn: Turn, words: string) {
  if (turn === s.newest) s.reading = false;
  if (!words) return void (turn === s.newest && voice.resume());
  voice.hush();
  if (s.answering !== turn) s.answering?.stop.abort();
  s.answering = turn;
  s.thinking = true;
  s.leaving = false;
  void voice.resume();
  screen.change({ lines: [...screen.view().lines, { who: 'you', text: words }], note: undefined, trouble: undefined });
}

function failed({ sound, screen }: Room, s: State, turn: Turn, trouble: string) {
  if (!turn.failed && screen.view().trouble !== trouble) cue('trouble');
  turn.failed = true;
  if (turn === s.newest) { s.reading = false; void sound.voice.resume(); }
  if (turn === s.answering) s.thinking = false;
  screen.change({ trouble });
}

function answered({ sound: { voice }, screen, act }: Room, s: State, turn: Turn, e: TalkEvent) {
  if (turn !== s.answering) return;
  if ('say' in e) {
    const { lines } = screen.view(), last = turn.begun ? lines.at(-1) : undefined;
    turn.begun = true;
    voice.say(e.n, turn);
    screen.change({ lines: last?.who === 'kage' ? [...lines.slice(0, -1), { who: 'kage', text: `${last.text} ${e.say}` }] : [...lines, { who: 'kage', text: e.say }], note: s.staying?.note });
  }
  if ('pcm' in e) { turn.soundAt ??= Date.now(); s.thinking = false; voice.play(e.pcm); }
  if ('task' in e) cue('sent');
  if ('task' in e) screen.change({ note: e.held ? 'Waiting: that session is open in your terminal' : e.place ? `Sent to ${e.place}` : 'Kage is on it' });
  if ('act' in e && e.act === 'hangup') s.leaving = true;
  else if ('act' in e) act(e.act);
  if ('end' in e) s.thinking = false;
}

function tellSound({ id, sound: { voice } }: Room, turn: Turn | undefined, speaking: boolean, now: number) {
  if (turn?.soundAt === undefined || turn.told) return;
  if (speaking) { turn.told = true; return; }
  const played = voice.aloud(), ms = now - turn.soundAt;
  if (!played && ms < SILENT_MS) return;
  turn.told = true;
  markTalk(id, played ? 'played' : 'silent', ms);
}

function clearNote({ screen }: Room, s: State, now: number) {
  if (!s.staying || now < s.staying.until) return;
  if (screen.view().note === s.staying.note) screen.change({ note: undefined });
  s.staying = undefined;
}

function phaseNow({ sound: { voice }, screen }: Room, s: State, speaking: boolean): TalkPhase {
  if (speaking) return 'hearing';
  if (voice.aloud()) return 'speaking';
  if (s.thinking || s.reading) return 'thinking';
  return screen.view().muted ? 'muted' : 'listening';
}

function onEvent(o: Room, s: State, turn: Turn, e: TalkEvent, speaking: boolean) {
  const { screen } = o;
  if (screen.over()) return;
  if ('heard' in e) return heard(o, s, turn, e.heard);
  if ('gone' in e) return o.end(e.gone);
  if ('error' in e) return failed(o, s, turn, e.error);
  if ('note' in e) { if (e.stays) s.staying = { note: e.note, until: Date.now() + NOTE_STAYS_MS }; return screen.change({ note: e.note }); }
  if (!('news' in e)) return answered(o, s, turn, e);
  cue('news');
  s.answering = turn;
  s.thinking = true;
  if (speaking) s.cut = 'early';
}

function greet(o: Room, s: State, key: string, speaking: () => boolean): Promise<string | undefined> {
  const { id, screen } = o, turn: Turn = { stop: new AbortController() };
  s.open.add(turn);
  s.answering = turn;
  return new Promise(done => {
    talkStep('start', { key, talk: id }, undefined, turn.stop.signal, e => {
      if ('error' in e && screen.view().phase === 'connecting') return done(e.error);
      if ('say' in e) { screen.change({ phase: 'thinking' }); done(undefined); }
      if ('pcm' in e) s.greeted = true;
      onEvent(o, s, turn, e, speaking());
      if ('end' in e) done(undefined);
    }).catch((e: unknown) => done(whyOf(e))).finally(() => { s.open.delete(turn); s.greeted = true; if (s.answering === turn) s.thinking = false; });
  });
}

function openEars(voice: Sound['voice'], s: State, send: (clip: Clip, cut: string) => void) {
  let clipIsEarly = false;
  return listener({
    onStart() {
      clipIsEarly = !s.greeted;
      const now = voice.sentence(), aloud = now?.of === s.answering ? now : undefined;
      s.cut = voice.busy() ? String(aloud?.n ?? 'early') : s.thinking ? 'early' : '';
      void voice.pause();
    },
    onEnd(frames, spoken) {
      const clip = { pcm: joined(frames), spoken };
      if (!clipIsEarly) return send(clip, s.cut);
      s.early.push(clip);
      void voice.resume();
    },
  });
}

export function talkTurns(o: Room) {
  const { id, sound: { voice }, screen } = o;
  const s: State = { open: new Set(), thinking: true, reading: false, cut: '', leaving: false, greeted: false, early: [] };
  const ears = openEars(voice, s, send);

  function send({ pcm, spoken }: Clip, cut: string) {
    s.reading = true;
    void take('turn', { cut, spoken }, pcm);
  }

  async function take(step: 'turn' | 'news', params: Record<string, string>, clip?: Int16Array<ArrayBuffer>): Promise<boolean> {
    const turn: Turn = { stop: new AbortController() };
    s.open.add(turn);
    if (step === 'turn') s.newest = turn;
    try {
      await talkStep(step, { ...params, talk: id }, clip, turn.stop.signal, e => onEvent(o, s, turn, e, ears.speaking()));
      return !turn.failed;
    } catch (e) {
      if (screen.over() || turn.stop.signal.aborted) return true;
      markTalk(id, 'no-answer', 0);
      failed(o, s, turn, whyOf(e));
      return false;
    } finally { s.open.delete(turn); }
  }

  return {
    hear: (frame: Int16Array, like?: number) => ears.push(frame, voice.busy(), like),
    reset: ears.reset,
    stop() { for (const t of s.open) t.stop.abort(); },
    settle(now = Date.now()) {
      tellSound(o, s.answering, ears.speaking() || s.reading, now);
      clearNote(o, s, now);
      if (s.thinking || s.reading || voice.busy() || ears.speaking()) return;
      if (s.leaving) return o.act('hangup');
      if (s.answering && s.open.has(s.answering)) return;
      s.early.splice(0).forEach((clip, i) => send(clip, i ? 'early' : ''));
    },
    phase: () => phaseNow(o, s, ears.speaking()),
    start: (key: string) => greet(o, s, key, ears.speaking),
    async watchNews() {
      let trouble: string | undefined;
      while (!screen.over()) {
        if (await take('news', {})) {
          if (trouble && screen.view().trouble === trouble) screen.change({ trouble: undefined });
          trouble = undefined;
        } else {
          trouble = screen.view().trouble;
          await new Promise(r => setTimeout(r, RETRY_MS));
        }
      }
    },
  };
}
