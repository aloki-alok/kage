const REOPEN = 'Quit Kage and open it again. In a browser, run kage app.';
const CHECK = 'Open Settings, then Kage, and press Check.';

export const APP_GONE = `The app stopped. ${REOPEN}`;
export const SIGNED_OUT = `The app is signed out. ${REOPEN}`;
export const HUB_DOWN = 'Kage is not running on this Mac. Your chats are saved.';
export const NOT_RUNNING = 'Kage is not running, so nothing was changed. Go back to a chat and press Start Kage.';
export const wentWrong = (status: number) => `Something went wrong (${status}). Try again. If it stays, open Settings, then Kage, and press Check.`;

const IN_APP: readonly [RegExp, string][] = [
  [/Run kage doctor(?: in a terminal)?(?: and (?:do the fix it names|read what it says))?\./gi, CHECK],
  [/(?:In a terminal, )?run kage tunnel on(?= and|\.)/gi, 'Open the connector\'s Settings, press Open under Public address,'],
];

export const appWords = (text: string): string => IN_APP.reduce((said, [shape, words]) => said.replace(shape, words), text).replace(/,\./g, '.');
