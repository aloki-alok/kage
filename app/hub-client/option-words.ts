import type { OptionRow } from '../../src/core/app-contract.ts';

export const CHOICE_WORDS: Record<string, string> = { auto: 'Automatic', socket: 'Direct connection', http: 'Web address', telnyx: 'Telnyx', twilio: 'Twilio', teammates: 'Teammates only', true: 'Everyone', false: 'Nobody', haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' };

export function optionWords(option: OptionRow): string {
  if (option.kind === 'secret') return option.saved ? 'Saved' : 'Not set';
  if (option.kind === 'made') return option.saved ? 'Made' : 'Not made';
  const value = option.value ?? option.fallback;
  if (option.kind === 'switch') return value === true ? 'On' : 'Off';
  const text = String(value ?? '').trim();
  if (!text) return 'Not set';
  return option.kind === 'choice' ? CHOICE_WORDS[text] ?? text : text.split('\n').join(', ');
}
