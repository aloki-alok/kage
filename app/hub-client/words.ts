import { there } from './computer.ts';
import { throughDoor } from './door.ts';

export const REOPEN = 'Quit the Kage app and open it again. A browser page cannot start Kage by itself.';
const CHECK = 'Open Settings, then Kage, and press Check.';

const ON_COMPUTER = {
  gone: `The app stopped. ${REOPEN}`,
  signedOut: `The app is signed out. ${REOPEN}`,
  notRunning: 'Kage is not running, so nothing was changed. Go back to a chat and press Start Kage.',
  wrong: (status: number) => `Something went wrong (${status}). Try again. If it stays, open Settings, then Kage, and press Check.`,
  micBlocked: 'The microphone is blocked. Allow it for Kage in System Settings, Privacy & Security, Microphone.',
  micSilent: 'If the laptop lid is closed, open it or choose another microphone in System Settings, Sound.',
};
const ON_PHONE: typeof ON_COMPUTER = {
  gone: 'Your phone can’t reach Kage right now. Try again when it is back.',
  signedOut: 'This phone is signed out. Add it again in Kage on your computer.',
  notRunning: 'Kage is not running on your computer, so nothing was changed.',
  wrong: status => `Something went wrong (${status}). Try again.`,
  micBlocked: 'The microphone is blocked. Allow it for Kage in your phone’s settings, then call again.',
  micSilent: 'Close other apps that use the microphone, then call again.',
};
export const wordsFor = (phone: boolean) => (phone ? ON_PHONE : ON_COMPUTER);
const said = wordsFor(throughDoor);

export const APP_GONE = said.gone;
export const SIGNED_OUT = said.signedOut;
export const HUB_DOWN = `Kage is not running on ${there('this Mac')}. Your chats are saved.`;
export const NOT_RUNNING = said.notRunning;
export const wentWrong = said.wrong;
export const MIC_BLOCKED = said.micBlocked;
export const MIC_SILENT = said.micSilent;
export const NO_ANSWER = 'Kage was too slow to answer, so this may already have gone through. Look before you try again.';
export const unanswered = (status: number, body: unknown) => status === 504 && (body as { code?: unknown } | null)?.code === 'no-answer';

const SIGN_IN = 'open Settings, then Kage, and press Sign in to Claude';

const IN_APP: readonly [RegExp, string][] = [
  [/ Remove meetingToken from secrets\.json to turn it off\./g, ''],
  [/Run claude in a terminal on this computer, sign in with \/login, then send the message again\./g, `${SIGN_IN[0]!.toUpperCase()}${SIGN_IN.slice(1)}. Then send the message again.`],
  [/Run claude setup-token, then kage login, then send the message again\./g, 'Replace the token in Settings, under Kage\'s Claude token. Then send the message again.'],
  [/Run kage doctor, or pick another model in Kage settings\./g, 'Pick another model in Settings, then Kage.'],
  [/Run kage doctor(?: in a terminal)?(?: and (?:do the fix it names|read what it says))?\./gi, CHECK],
  [/(?:In a terminal, )?run kage tunnel on(?= and|\.)/gi, 'Open the connector\'s Settings, press Open under Public address,'],
];

export const appWords = (text: string): string => IN_APP.reduce((said, [shape, words]) => said.replace(shape, words), text).replace(/,\./g, '.');
