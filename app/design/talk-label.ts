import type { TalkPhase } from './TalkBar.tsx';

const LABELS: Record<TalkPhase, string> = {
  connecting: 'Connecting',
  listening: 'Listening',
  hearing: 'Hearing you',
  thinking: 'Thinking',
  speaking: 'Talking',
  muted: 'Muted. Kage can’t hear you.',
};

export function talkLabel(phase: TalkPhase, micOpen: boolean, muted: boolean): string {
  if (phase !== 'connecting' || !micOpen) return LABELS[phase];
  return muted ? LABELS.muted : 'Connecting, go ahead';
}
