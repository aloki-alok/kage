import { APP_STREAMED } from '../../src/core/app-contract.ts';

function parsed(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return undefined;
  }
}

export function openLive(onAnswer: (answer: unknown) => void): () => void {
  const source = new EventSource('/api/events');
  for (const question of APP_STREAMED) source.addEventListener(question, event => onAnswer(parsed((event as MessageEvent<string>).data)));
  return () => source.close();
}
