import { APP_STREAMED } from '../../src/core/app-contract.ts';
import { fetchText } from './fetch.ts';
import { buildWatch, entryOf, pageBusy } from './new-build.ts';
import { keepStream, type StreamEvents } from './stream-keeper.ts';

function parsed(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return undefined;
  }
}

export function troubleOf(answer: unknown): string | undefined {
  if (typeof answer !== 'object' || answer === null) return 'Kage could not answer';
  const error = (answer as { error?: unknown }).error;
  if (error === undefined) return undefined;
  return typeof error === 'string' && error ? error : 'Kage could not answer';
}

const LOST = 'The live connection to Kage closed';
const TICK_MS = 1_000;
let stale = false;
const offerBuild = buildWatch({ busy: () => pageBusy(document), stale: () => stale, reload: () => location.reload() });

export async function checkOwnBuild() {
  const mine = entryOf(document.documentElement.outerHTML), served = entryOf(await fetchText('/') ?? '');
  stale = mine !== undefined && served !== undefined && mine !== served;
}

export { holdReload, holdReloadWhile } from './new-build.ts';

type OnTrouble = (why: string, from?: string) => void;

function connect(onAnswer: (answer: unknown) => void, onTrouble: OnTrouble, on: StreamEvents) {
  const source = new EventSource('/api/events');
  source.addEventListener('beat', event => {
    on.heard();
    offerBuild((event as MessageEvent<string>).data);
  });
  for (const question of APP_STREAMED) source.addEventListener(question, event => {
    on.heard();
    const answer = parsed((event as MessageEvent<string>).data), why = troubleOf(answer);
    if (why) onTrouble(why, question);
    else onAnswer(answer);
  });
  source.onerror = () => {
    if (source.readyState !== EventSource.CLOSED) return;
    onTrouble(LOST);
    on.closed();
  };
  return { close: () => source.close() };
}

export function openLive(onAnswer: (answer: unknown) => void, onTrouble: OnTrouble): () => void {
  const keeper = keepStream({ now: Date.now, connect: on => connect(onAnswer, onTrouble, on), silent: () => onTrouble(LOST) });
  const tick = setInterval(keeper.tick, TICK_MS);
  const back = () => { if (document.visibilityState === 'visible') keeper.wake(); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('online', back);
  window.addEventListener('pageshow', back);
  return () => {
    clearInterval(tick);
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('online', back);
    window.removeEventListener('pageshow', back);
    keeper.stop();
  };
}
