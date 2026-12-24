import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrModules, type Modules } from '../qr.ts';

const printed = (modules: Modules | undefined) => createHash('sha256').update((modules ?? []).map(row => row.map(Number).join('')).join('\n')).digest('hex');

test('the squares match a standard encoder for a short address and a long one', () => {
  assert.equal(printed(qrModules('https://box.tail1.ts.net:8444', 0)), '4a28cdaba1d7dff2396ce3e3abd3706cbade271252dc093d22784ace9f990e6d');
  assert.equal(printed(qrModules('z'.repeat(200), 5)), '0ed821ba2a62f3bdfc80aa02b10f52eefde6a4cfe50f71ec4999aeaef4a9edd3');
});

test('the code grows with the address and says when it cannot hold one', () => {
  assert.equal(qrModules('a')?.length, 21);
  assert.equal(qrModules('https://box.tail1.ts.net:8444')?.length, 29);
  assert.equal(qrModules('x'.repeat(412))?.length, 77);
  assert.ok((qrModules('x'.repeat(666))?.length ?? 0) <= 97);
  assert.equal(qrModules('x'.repeat(667)), undefined);
});
