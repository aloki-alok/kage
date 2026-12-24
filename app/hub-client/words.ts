import { there } from './computer.ts';
export const REOPEN = 'Quit the Kage app and open it again. A browser page cannot start Kage by itself.';
const CHECK = 'Open Settings, then Kage, and press Check.';

export const APP_GONE = `The app stopped. ${REOPEN}`;
export const SIGNED_OUT = `The app is signed out. ${REOPEN}`;
export const HUB_DOWN = `Kage is not running on ${there('this Mac')}. Your chats are saved.`;
export const NOT_RUNNING = 'Kage is not running, so nothing was changed. Go back to a chat and press Start Kage.';
export const wentWrong = (status: number) => `Something went wrong (${status}). Try again. If it stays, open Settings, then Kage, and press Check.`;

const SIGN_IN = 'open Settings, then Kage, and press Sign in to Claude';

const IN_APP: readonly [RegExp, string][] = [
  [/ Remove meetingToken from secrets\.json to turn it off\./g, ''],
  [/Run claude in a terminal on this computer, sign in with \/login, then send the message again\./g, `${SIGN_IN[0]!.toUpperCase()}${SIGN_IN.slice(1)}. Then send the message again.`],
  [/Run kage doctor, or pick another model in Kage settings\./g, 'Pick another model in Settings, then Work.'],
  [/Run kage doctor(?: in a terminal)?(?: and (?:do the fix it names|read what it says))?\./gi, CHECK],
  [/(?:In a terminal, )?run kage tunnel on(?= and|\.)/gi, 'Open the connector\'s Settings, press Open under Public address,'],
];

export const appWords = (text: string): string => IN_APP.reduce((said, [shape, words]) => said.replace(shape, words), text).replace(/,\./g, '.');
