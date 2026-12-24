import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Sound } from '../../host/sound.ts';
import type { TalkScreen, TalkView } from '../talk-session.ts';
import { talkTurns } from '../talk-turns.ts';

const loud = () => new Int16Array(1600).fill(9000), quiet = () => new Int16Array(1600);
const settle = () => new Promise(done => setTimeout(done, 20));

function room() {
  const steps: string[] = [], encoder = new TextEncoder();
  let startStream: ReadableStreamDefaultController<Uint8Array> | undefined;
  globalThis.fetch = async (input: string | URL | Request) => {
    const step = /talk\/(\w+)/.exec(String(input))?.[1] ?? '';
    steps.push(step);
    return new Response(new ReadableStream<Uint8Array>({ start(c) {
      if (step === 'start') startStream = c;
      else { c.enqueue(encoder.encode('{"heard":"what time is it"}\n{"end":true}\n')); c.close(); }
    } }), { headers: { 'content-type': 'application/x-ndjson' } });
  };
  let view: TalkView = { phase: 'connecting', muted: false, lines: [] };
  const voice = { say: () => undefined, play: () => undefined, hush: () => undefined, pause: async () => undefined, resume: async () => undefined, busy: () => false, aloud: () => false, sentence: () => undefined, level: () => 0, close: async () => undefined };
  const screen: TalkScreen = { view: () => view, over: () => false, change: next => { view = { ...view, ...next }; }, close: () => undefined };
  const sound = { voice, close: () => undefined, micLevel: () => 0, mute: () => undefined, silentMic: () => undefined } satisfies Sound;
  const turns = talkTurns({ id: 't1', sound, screen, end: () => undefined, act: () => undefined });
  const speak = () => { for (let i = 0; i < 8; i++) turns.hear(loud()); for (let i = 0; i < 9; i++) turns.hear(quiet()); };
  return { steps, turns, speak, view: () => view, send: (line: object) => startStream?.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)) };
}

test('words said while Kage connects wait for the connection, then get their answer', async () => {
  const r = room(), started = r.turns.start('dm');
  r.speak();
  await settle();
  assert.deepEqual(r.steps, ['start']);
  r.send({ say: 'Hey.', n: 0 });
  await started;
  await settle();
  assert.deepEqual(r.steps, ['start', 'turn']);
  assert.ok(r.view().lines.some(l => l.who === 'you' && l.text === 'what time is it'));
});

test('words said to a talk that never connects are not sent', async () => {
  const r = room(), started = r.turns.start('dm');
  r.speak();
  r.send({ error: 'Kage is not running.' });
  assert.equal(await started, 'Kage is not running.');
  await settle();
  assert.deepEqual(r.steps, ['start']);
});
