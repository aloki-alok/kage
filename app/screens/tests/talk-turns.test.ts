import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Sound } from '../../host/sound.ts';
import type { TalkScreen, TalkView } from '../talk-session.ts';
import { talkTurns } from '../talk-turns.ts';

const loud = () => new Int16Array(1600).fill(9000), quiet = () => new Int16Array(1600);
const settle = () => new Promise(done => setTimeout(done, 20));

function room(aloud = () => false, busy = () => false) {
  const steps: string[] = [], sent: { spoken?: string | undefined; cut?: string | undefined; samples: number }[] = [], encoder = new TextEncoder();
  let startStream: ReadableStreamDefaultController<Uint8Array> | undefined;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const step = /talk\/(\w+)/.exec(String(input))?.[1] ?? '';
    if (step === 'turn') sent.push({ spoken: /spoken=([\d-]+)/.exec(String(input))?.[1], cut: /cut=(\w*)/.exec(String(input))?.[1], samples: ((init?.body as Int16Array | undefined)?.byteLength ?? 0) / 2 });
    steps.push(step === 'mark' ? `mark ${/what=(\w+)/.exec(String(input))?.[1]}` : step);
    return new Response(new ReadableStream<Uint8Array>({ start(c) {
      if (step === 'start') startStream = c;
      else { c.enqueue(encoder.encode('{"heard":"what time is it"}\n{"end":true}\n')); c.close(); }
    } }), { headers: { 'content-type': 'application/x-ndjson' } });
  };
  let view: TalkView = { phase: 'connecting', muted: false, lines: [] };
  const voice = { say: () => undefined, play: () => undefined, hush: () => { steps.push('hush'); }, pause: async () => undefined, resume: async () => undefined, busy, aloud, sentence: () => undefined, level: () => 0, close: async () => undefined };
  const screen: TalkScreen = { view: () => view, over: () => false, change: next => { view = { ...view, ...next }; }, close: () => undefined };
  const sound = { voice, close: () => undefined, micLevel: () => 0, mute: () => undefined, silentMic: () => undefined } satisfies Sound;
  const turns = talkTurns({ id: 't1', sound, screen, end: () => undefined, act: () => undefined });
  const speak = () => { for (let i = 0; i < 8; i++) turns.hear(loud()); for (let i = 0; i < 9; i++) turns.hear(quiet()); };
  return { steps, sent, turns, speak, view: () => view, finish: () => { startStream?.enqueue(encoder.encode('{"end":true}\n')); startStream?.close(); }, send: (line: object) => startStream?.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)) };
}

test('words said while Kage connects never stop the greeting, and get one answer after it', async () => {
  let playing = false;
  const r = room(() => playing, () => playing), started = r.turns.start('dm');
  r.speak();
  r.speak();
  await settle();
  assert.deepEqual(r.steps, ['start']);
  playing = true;
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  r.finish();
  await started;
  await settle();
  r.turns.settle();
  await settle();
  assert.deepEqual(r.steps.filter(s => !s.startsWith('mark')), ['start'], 'the greeting is still playing');
  playing = false;
  r.turns.settle();
  await settle();
  r.turns.settle();
  await settle();
  assert.deepEqual(r.steps.filter(s => !s.startsWith('mark')), ['start', 'turn', 'hush']);
  assert.deepEqual(r.sent, [{ spoken: '0-40000', cut: '', samples: 51200 }]);
  assert.ok(r.view().lines.some(l => l.who === 'you' && l.text === 'what time is it'));
});

test('talking over the greeting still stops it, and takes the early words along', async () => {
  const r = room(() => true, () => true), started = r.turns.start('dm');
  r.speak();
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  await settle();
  r.speak();
  await settle();
  assert.deepEqual(r.steps.filter(s => !s.startsWith('mark')), ['start', 'turn', 'hush']);
  assert.equal(r.sent[0]?.cut, 'early');
  assert.equal(r.sent[0]?.samples, 51200);
});

test('words said to a talk that never connects are not sent', async () => {
  const r = room(), started = r.turns.start('dm');
  r.speak();
  r.send({ error: 'Kage is not running.' });
  assert.equal(await started, 'Kage is not running.');
  await settle();
  assert.deepEqual(r.steps, ['start']);
});

test('the page tells Kage once that an answer was heard', async () => {
  let on = false;
  const r = room(() => on), started = r.turns.start('dm');
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  await settle();
  on = true;
  r.turns.settle();
  r.turns.settle();
  assert.deepEqual(r.steps, ['start', 'mark played']);
});

test('sound that was sent and never played is told too', async () => {
  const r = room(), started = r.turns.start('dm');
  r.send({ pcm: 'AAAA' });
  r.send({ say: 'Hey.', n: 0 });
  await started;
  await settle();
  r.turns.settle(Date.now() + 1_000);
  assert.deepEqual(r.steps, ['start']);
  r.turns.settle(Date.now() + 4_000);
  assert.deepEqual(r.steps, ['start', 'mark silent']);
});

test('why the voice changed stays on the call bar for a few seconds, over the next sentences, then goes', async () => {
  const r = room(), started = r.turns.start('dm'), note = 'studio stopped, so the Mac speaks';
  r.send({ say: 'One.', n: 0 });
  r.send({ note, stays: true });
  r.send({ say: 'Two.', n: 1 });
  await started;
  await settle();
  assert.equal(r.view().note, note);
  r.turns.settle(Date.now() + 1_000);
  assert.equal(r.view().note, note);
  r.turns.settle(Date.now() + 10_000);
  assert.equal(r.view().note, undefined);
});

test('a newer note is not cleared when the time of the voice line is over', async () => {
  const r = room(), started = r.turns.start('dm');
  r.send({ say: 'One.', n: 0 });
  r.send({ note: 'studio stopped, so the Mac speaks', stays: true });
  r.send({ note: 'Opening Slack' });
  await started;
  await settle();
  r.turns.settle(Date.now() + 10_000);
  assert.equal(r.view().note, 'Opening Slack');
});

test('any other note goes with the next sentence, as before', async () => {
  const r = room(), started = r.turns.start('dm');
  r.send({ say: 'One.', n: 0 });
  r.send({ note: 'Opening Slack' });
  r.send({ say: 'Two.', n: 1 });
  await started;
  await settle();
  assert.equal(r.view().note, undefined);
});
