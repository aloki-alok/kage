import { APP_STREAMED } from '../../src/core/app-contract.ts';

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

export function openLive(onAnswer: (answer: unknown) => void, onTrouble: (why: string) => void): () => void {
  const source = new EventSource('/api/events');
  for (const question of APP_STREAMED) source.addEventListener(question, event => {
    const answer = parsed((event as MessageEvent<string>).data), why = troubleOf(answer);
    if (why) onTrouble(why);
    else onAnswer(answer);
  });
  source.onerror = () => { if (source.readyState === EventSource.CLOSED) onTrouble('The live connection to Kage closed'); };
  return () => source.close();
}
