type Screen = { querySelector: (selector: string) => unknown; querySelectorAll: (selector: string) => Iterable<unknown> };

const BUSY = '[aria-label="Send"]:not([data-hidden]), [aria-busy="true"], [role="dialog"]';
const WORDS = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="tel"], input[type="email"], input[type="password"]';

let onCall = false;
let sends = 0;
const holds: (() => boolean)[] = [];

export function holdReload(on: boolean) {
  onCall = on;
}

export function holdReloadWhile(held: () => boolean) {
  holds.push(held);
}

export async function whileSending<T>(sending: Promise<T>): Promise<T> {
  sends++;
  try {
    return await sending;
  } finally {
    sends--;
  }
}

const holdsWords = (field: unknown) => typeof field === 'object' && field !== null && 'value' in field && field.value !== '';

export function pageBusy(page: Screen): boolean {
  return onCall || sends > 0 || holds.some(held => held()) || Boolean(page.querySelector(BUSY)) || [...page.querySelectorAll(WORDS)].some(holdsWords);
}

function buildNamed(data: string): string | undefined {
  try {
    const beat: unknown = JSON.parse(data);
    return typeof beat === 'object' && beat !== null && 'build' in beat && typeof beat.build === 'string' && beat.build ? beat.build : undefined;
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return undefined;
  }
}

const ENTRY = /\/assets\/index-[\w-]+\.js/;
export const entryOf = (html: string) => ENTRY.exec(html)?.[0];

export function buildWatch({ busy, reload, stale = () => false }: { busy: () => boolean; reload: () => void; stale?: () => boolean }) {
  let mine: string | undefined, reloaded = false;
  return (data: string) => {
    const served = buildNamed(data);
    if (!served || reloaded) return;
    mine ??= served;
    if ((served === mine && !stale()) || busy()) return;
    reloaded = true;
    reload();
  };
}
