import { test } from 'node:test';
import assert from 'node:assert/strict';
import { player } from '../player.ts';
import { stretcher } from '../stretch.ts';

const second = Buffer.from(new Int16Array(24_000).fill(9_000).buffer).toString('base64');

function speaker(state: AudioContextState) {
  const asked: string[] = [];
  const node = () => ({ connect() {}, start() { asked.push('start'); }, stop() {}, fftSize: 8, getFloatTimeDomainData() {} });
  const out = {
    state, currentTime: 0, destination: {}, createAnalyser: node, createBufferSource: node,
    createBuffer: (_: number, n: number) => ({ duration: n / 24_000, copyToChannel() {} }),
    async resume() { asked.push('resume'); out.state = 'running'; },
    async suspend() { asked.push('suspend'); out.state = 'suspended'; },
    async close() {},
  };
  return { out, asked, voice: player(out as unknown as AudioContext, stretcher(() => 1)) };
}

test('the voice switches its sound on when a talk opens, before anyone speaks', async t => {
  const { asked, voice } = speaker('suspended');
  t.after(() => voice.close());
  assert.deepEqual(asked, ['resume']);
});

test('a sentence that arrives while the sound went off switches it on again, unless the person is speaking', async t => {
  const { out, asked, voice } = speaker('running');
  t.after(() => voice.close());
  asked.length = 0;
  out.state = 'suspended';
  voice.play(second);
  assert.equal(out.state, 'running');
  assert.equal(asked.includes('start'), true);
  await voice.pause();
  asked.length = 0;
  voice.play(second);
  assert.equal(asked.includes('resume'), false);
  await voice.resume();
  assert.equal(out.state, 'running');
  out.state = 'suspended';
  voice.play(second);
  assert.equal(out.state, 'running', 'a pause that ended no longer keeps the sound off');
});
