import type { Channel } from './settings.ts';

export function askNote(channel: Channel, slackOn: boolean | undefined, name: string) {
  if (channel === 'slack') return slackOn === false ? 'Slack is not connected, so asks wait in this app.' : `Asks arrive in your direct message with ${name}. This app still shows every ask.`;
  const arrive = 'Asks arrive as notifications.';
  if (slackOn === undefined) return arrive;
  return `${arrive} If the app is closed, they ${slackOn ? 'go to Slack' : 'wait here until you open it'}.`;
}
