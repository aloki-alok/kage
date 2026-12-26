import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Sound } from '../../host/sound.ts';
import type { TalkScreen, TalkView } from '../talk-session.ts';
import { talkTurns } from '../talk-turns.ts';

Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'off' } });
const loud = () => new Int16Array(1600).fill(9000), quiet = () => new Int16Array(1600);
const settle = () => new Promise(done => setTimeout(done, 20));

function room(aloud = () => false, busy = () => false) {
  const steps: string[] = [], sent: { cut?: string | undefined }[] = [], encoder = new TextEncoder();
  let paused = false, newsHeld = false, answerHeld = false, answer: ReadableStreamDefaultController<Uint8Array> | undefined;
  let startStream: ReadableStreamDefaultController<Uint8Array> | undefined;
  globalThis.fetch = async (input: string | URL | Request) => {
    const step = /talk\/(\w+)/.exec(String(input))?.[1] ?? '';
    if (step === 'turn') sent.push({ cut: /cut=(\w*)/.exec(String(input))?.[1] });
    steps.push(step === 'mark' ? `mark ${/what=(\w+)/.exec(String(input))?.[1]}` : step);
    return new Response(new ReadableStream<Uint8Array>({ start(c) {
      if (step === 'start') startStream = c;
      else if (step === 'turn' && answerHeld) { answer = c; c.enqueue(encoder.encode('{"heard":"wait"}\n{"say":"Let me look.","n":0}\n{"pcm":"AAAA"}\n')); }
      else if (step === 'news' && newsHeld) c.enqueue(encoder.encode('{"news":true}\n'));
      else { c.enqueue(encoder.encode('{"heard":"what time is it"}\n{"end":true}\n')); c.close(); }
    } }), { headers: { 'content-type': 'application/x-ndjson' } });
  };
  let view: TalkView = { phase: 'connecting', muted: false, lines: [] };
  const voice = { say: () => undefined, play: () => undefined, hush: () => { steps.push('hush'); }, pause: async () => { paused = true; }, resume: async () => { paused = false; }, busy, aloud, sentence: () => undefined, level: () => 0, close: async () => undefined };
  const screen: TalkScreen = { view: () => view, over: () => false, change: next => { view = { ...view, ...next }; }, close: () => undefined };
  const sound = { voice, close: () => undefined, micLevel: () => 0, mute: () => undefined, silentMic: () => undefined } satisfies Sound;
  const turns = talkTurns({ id: 't1', sound, screen, end: () => undefined, act: () => undefined });
  const begin = () => { for (let i = 0; i < 8; i++) turns.hear(loud()); }, hush = () => { for (let i = 0; i < 9; i++) turns.hear(quiet()); };
  const speak = () => { begin(); hush(); };
  return { steps, sent, turns, begin, hush, paused: () => paused, holdAnswer: () => { answerHeld = true; }, finishAnswer: () => { answerHeld = false; answer?.enqueue(encoder.encode('{"end":true}\n')); answer?.close(); }, breakOff: () => startStream?.error(new Error('gone')), newsWaits: () => { newsHeld = true; }, speak, view: () => view, finish: () => { startStream?.enqueue(encoder.encode('{"end":true}\n')); startStream?.close(); }, send: (line: object) => startStream?.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)) };
}

const said = (r: { steps: string[] }) => r.steps.filter(step => /^(start|turn|hush)$/.test(step));

test('words said while Kage connects never stop the greeting, and are answered after it', async () => {
  let playing = false;
  const r = room(() => playing, () => playing), started = r.turns.start('dm');
  r.speak();
  r.speak();
  await settle();
  assert.deepEqual(said(r), ['start']);
  playing = true;
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  await settle();
  playing = false;
  r.turns.settle();
  await settle();
  assert.deepEqual(said(r), ['start'], 'the next greeting sentence is still on its way');
  playing = true;
  r.finish();
  await settle();
  r.turns.settle();
  await settle();
  assert.deepEqual(said(r), ['start'], 'the greeting is still playing');
  playing = false;
  r.turns.settle();
  await settle();
  r.turns.settle();
  await settle();
  assert.deepEqual(said(r).filter(step => step !== 'hush'), ['start', 'turn', 'turn']);
  assert.deepEqual(r.sent.map(t => t.cut), ['', 'early'], 'the greeting was heard, the first answer was not');
  assert.ok(r.view().lines.some(l => l.who === 'you' && l.text === 'what time is it'));
});

test('words said after the greeting is written but before it sounds wait for it too', async () => {
  const r = room(), started = r.turns.start('dm');
  r.send({ say: 'Hey.', n: 0 });
  await started;
  r.speak();
  r.turns.settle();
  await settle();
  assert.deepEqual(said(r), ['start']);
  r.send({ pcm: 'AAAA' });
  r.finish();
  await settle();
  r.turns.settle();
  await settle();
  assert.deepEqual(said(r), ['start', 'turn', 'hush']);
});

test('the greeting is not left paused by words that began before it', async () => {
  const r = room(), started = r.turns.start('dm');
  r.begin();
  assert.equal(r.paused(), true);
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  await settle();
  r.hush();
  await settle();
  assert.equal(r.paused(), false);
  assert.deepEqual(said(r), ['start']);
});

test('a sound over the greeting is sent alone, and the early words follow once Kage is quiet', async () => {
  let playing = true;
  const r = room(() => playing, () => playing), started = r.turns.start('dm');
  r.speak();
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  await settle();
  r.speak();
  await settle();
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0]?.cut, 'early');
  r.finish();
  await settle();
  playing = false;
  r.turns.settle();
  await settle();
  assert.equal(r.sent.length, 2);
});

test('early words never cut into an answer that pauses', async () => {
  const r = room(), started = r.turns.start('dm');
  r.speak();
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  await settle();
  r.holdAnswer();
  r.speak();
  r.finish();
  await settle();
  r.turns.settle();
  await settle();
  assert.equal(r.sent.length, 1, 'the answer is still coming');
  r.finishAnswer();
  await settle();
  r.turns.settle();
  await settle();
  assert.equal(r.sent.length, 2);
});

test('a greeting that breaks off still lets the early words through', async () => {
  const r = room(), started = r.turns.start('dm');
  r.speak();
  r.send({ say: 'Hey.', n: 0 });
  await started;
  r.breakOff();
  await settle();
  r.turns.settle();
  await settle();
  assert.equal(r.sent.length, 1);
});

test('early words wait while Kage tells news, so the news is not lost', async () => {
  const r = room(), started = r.turns.start('dm');
  r.speak();
  r.send({ say: 'Hey.', n: 0 });
  r.send({ pcm: 'AAAA' });
  await started;
  r.finish();
  await settle();
  r.newsWaits();
  void r.turns.watchNews();
  await settle();
  r.turns.settle();
  await settle();
  assert.deepEqual(said(r), ['start']);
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
