import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { voiceFor } from '../voice.ts'

const VOICE = join(import.meta.dirname, '..', 'voice.py')
const SSH = `#!/usr/bin/env python3
import http.server, os, runpy, sys, time, types

class Sound:
    def reshape(self, _): return self
    def __mul__(self, _): return self
    def astype(self, _): return self
    def tobytes(self): return b'pcm!'

class Model:
    @classmethod
    def from_pretrained(cls, *_, **__): return cls()
    def generate_custom_voice_streaming(self, text, **_):
        if text == 'breaks before sound': raise RuntimeError('out of memory')
        if text == 'no sound at all': return
        yield Sound(), 24000, None
        if text == 'breaks inside':
            time.sleep(0.2)
            raise RuntimeError('out of memory')
        if text == 'dies inside': os._exit(1)
        yield Sound(), 24000, None

port = int(sys.argv[sys.argv.index('-L') + 1].split(':')[1])
sys.modules['numpy'] = types.SimpleNamespace(clip=lambda a, *_: a, asarray=lambda a: a)
sys.modules['torch'] = types.SimpleNamespace(bfloat16=None)
sys.modules['faster_qwen3_tts'] = types.SimpleNamespace(FasterQwen3TTS=Model)
real = http.server.HTTPServer
http.server.HTTPServer = lambda _, handler: real(('127.0.0.1', port), handler)
runpy.run_path(${JSON.stringify(VOICE)})
`

async function computer(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-voice-computer-')), path = process.env.PATH, quit = new AbortController()
  for (const [name, code] of [['ssh', SSH], ['scp', '#!/bin/sh\nexit 0\n']] as const) {
    writeFileSync(join(dir, name), code)
    chmodSync(join(dir, name), 0o755)
  }
  process.env.PATH = `${dir}:${path}`
  t.after(() => { quit.abort(); process.env.PATH = path; rmSync(dir, { recursive: true, force: true }) })
  const pick = { host: 'box', folder: 'f', speaker: 'aiden' as const, language: 'English' }
  const voice = await voiceFor(pick, { room: dir, near: { warm: async () => {}, say: async () => undefined, close: () => {} }, quit: quit.signal, note: () => {} })
  return async (text: string) => { let heard = ''; for await (const pcm of voice.speak(text, quit.signal, pick)) heard += pcm.toString(); return heard }
}

test('the real voice program says a sentence whole, and one after another', { timeout: 20_000 }, async t => {
  const says = await computer(t)
  assert.equal(await says('hello'), 'pcm!pcm!')
  assert.equal(await says('again'), 'pcm!pcm!')
})

test('a sentence the voice program could not finish, or not start, is an error and never a short answer', { timeout: 20_000 }, async t => {
  const says = await computer(t)
  await assert.rejects(says('breaks before sound'))
  await assert.rejects(says('breaks inside'))
  await assert.rejects(says('no sound at all'), /no sound/)
  assert.equal(await says('hello'), 'pcm!pcm!')
  await assert.rejects(says('dies inside'))
})
