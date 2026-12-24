import type { TalkPhase } from './TalkBar.tsx';

const LABELS: Record<Exclude<TalkPhase, 'muted'>, string> = {
  connecting: 'Connecting',
  listening: 'Listening',
  hearing: 'Hearing you',
  thinking: 'Thinking',
  speaking: 'Talking',
};

export function talkLabel(phase: TalkPhase, micOpen: boolean, muted: boolean, name: string): string {
  if (phase === 'muted' || (phase === 'connecting' && micOpen && muted)) return `Muted. ${name} can’t hear you.`;
  return phase === 'connecting' && micOpen ? 'Connecting, go ahead' : LABELS[phase];
}
