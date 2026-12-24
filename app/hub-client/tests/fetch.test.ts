import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getJson } from '../fetch.ts';

function answering(json: () => Promise<unknown>) {
  globalThis.fetch = async () => ({ status: 200, json }) as unknown as Response;
}

test('a reply that is not JSON reads as an empty body in Safari, where json() throws a DOMException', async () => {
  answering(() => Promise.reject(new DOMException('The string did not match the expected pattern.', 'SyntaxError')));
  assert.deepEqual(await getJson('/api/spend'), { status: 200, body: null });
});

test('a reply that is not JSON reads as an empty body in Chromium, where json() throws a SyntaxError', async () => {
  answering(() => Promise.reject(new SyntaxError('Unexpected token <')));
  assert.deepEqual(await getJson('/api/spend'), { status: 200, body: null });
});

test('any other failure while reading the body still throws', async () => {
  answering(() => Promise.reject(new DOMException('The operation was aborted.', 'AbortError')));
  await assert.rejects(getJson('/api/spend'), { name: 'AbortError' });
});
