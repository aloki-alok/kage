import type { TalkEvent } from '../../src/core/app-contract.ts';
import type { TalkPhase } from '../design/TalkBar.tsx';
import type { Sound } from '../host/sound.ts';
import { joined, listener } from '../host/turns.ts';
import { talkStep } from '../hub-client/talk.ts';
import type { TalkScreen } from './talk-session.ts';

type Turn = { stop: AbortController; begun?: boolean; failed?: boolean };
type Room = { id: string; sound: Sound; screen: TalkScreen; end: (why?: string) => void };
type State = { open: Set<Turn>; answering?: Turn; newest?: Turn; thinking: boolean; reading: boolean; cut: string };

const RETRY_MS = 3_000;
const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function heard({ sound: { voice }, screen }: Room, s: State, turn: Turn, words: string) {
  if (turn === s.newest) s.reading = false;
  if (!words) return void (turn === s.newest && voice.resume());
  voice.hush();
  if (s.answering !== turn) s.answering?.stop.abort();
  s.answering = turn;
  s.thinking = true;
  void voice.resume();
  screen.change({ who: 'you', words, note: undefined, trouble: undefined });
}

function failed({ sound, screen }: Room, s: State, turn: Turn, trouble: string) {
  turn.failed = true;
  if (turn === s.newest) { s.reading = false; void sound.voice.resume(); }
  if (turn === s.answering) s.thinking = false;
  screen.change({ trouble });
}

function answered({ sound: { voice }, screen }: Room, s: State, turn: Turn, e: TalkEvent) {
  if (turn !== s.answering) return;
  if ('say' in e) {
    if (!turn.begun) screen.change({ who: 'kage', words: '' });
    turn.begun = true;
    voice.say(e.n, turn);
    screen.change({ words: `${screen.view().words ?? ''} ${e.say}`.trim(), note: undefined });
  }
  if ('pcm' in e) { s.thinking = false; voice.play(e.pcm); }
  if ('task' in e) screen.change({ note: 'Kage is on it' });
  if ('end' in e) s.thinking = false;
}

function phaseNow({ sound: { voice }, screen }: Room, s: State, speaking: boolean): TalkPhase {
  if (speaking) return 'hearing';
  if (voice.aloud()) return 'speaking';
  if (s.thinking || s.reading) return 'thinking';
  return screen.view().muted ? 'muted' : 'listening';
}

export function talkTurns(o: Room) {
  const { id, sound: { voice }, screen } = o;
  const s: State = { open: new Set(), thinking: true, reading: false, cut: '' };
  const ears = listener({
    onStart() {
      const now = voice.sentence(), aloud = now?.of === s.answering ? now : undefined;
      s.cut = voice.busy() ? String(aloud?.n ?? 'early') : s.thinking ? 'early' : '';
      void voice.pause();
    },
    onEnd(frames) { s.reading = true; void take('turn', { cut: s.cut }, joined(frames)); },
  });

  function onEvent(turn: Turn, e: TalkEvent) {
    if (screen.over()) return;
    if ('heard' in e) return heard(o, s, turn, e.heard);
    if ('news' in e) { s.answering = turn; s.thinking = true; if (ears.speaking()) s.cut = 'early'; return; }
    if ('gone' in e) return o.end(e.gone);
    if ('error' in e) return failed(o, s, turn, e.error);
    if ('note' in e) return screen.change({ note: e.note });
    answered(o, s, turn, e);
  }

  async function take(step: 'turn' | 'news', params: Record<string, string>, clip?: Int16Array<ArrayBuffer>): Promise<boolean> {
    const turn: Turn = { stop: new AbortController() };
    s.open.add(turn);
    if (step === 'turn') s.newest = turn;
    try {
      await talkStep(step, { ...params, talk: id }, clip, turn.stop.signal, e => onEvent(turn, e));
      return !turn.failed;
    } catch (e) {
      if (screen.over() || turn.stop.signal.aborted) return true;
      failed(o, s, turn, whyOf(e));
      return false;
    } finally { s.open.delete(turn); }
  }

  return {
    hear: (frame: Int16Array) => ears.push(frame, voice.busy()),
    reset: ears.reset,
    stop() { for (const t of s.open) t.stop.abort(); },
    phase: () => phaseNow(o, s, ears.speaking()),
    start: (key: string) => new Promise<string | undefined>(done => {
      const turn: Turn = { stop: new AbortController() };
      s.open.add(turn);
      s.answering = turn;
      talkStep('start', { key, talk: id }, undefined, turn.stop.signal, e => {
        if ('error' in e && screen.view().phase === 'connecting') return done(e.error);
        if ('say' in e) { screen.change({ phase: 'thinking' }); done(undefined); }
        onEvent(turn, e);
        if ('end' in e) done(undefined);
      }).catch((e: unknown) => done(whyOf(e))).finally(() => s.open.delete(turn));
    }),
    async watchNews() {
      while (!screen.over()) if (!await take('news', {})) await new Promise(r => setTimeout(r, RETRY_MS));
    },
  };
}
