import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SETUP = new URL('../../../setup.sh', import.meta.url).pathname
const SHIPPED = realpathSync(new URL('../../../agent-skills/use-kage', import.meta.url).pathname)

function home(...folders: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'kage skill-'))
  for (const f of folders) mkdirSync(join(dir, f), { recursive: true })
  const kage = (...args: string[]) => spawnSync('bash', [SETUP, 'skill', ...args], { env: { PATH: process.env.PATH, HOME: dir, KAGE_ENV: join(dir, 'kage/env'), NO_COLOR: '1' }, encoding: 'utf8' })
  return { at: (path: string) => join(dir, path), kage }
}
const PLACES = ['.claude/skills/use-kage', '.agents/skills/use-kage', '.cursor/skills/use-kage']

test('kage skill on puts the skill where each agent on this computer looks, names them, and off takes it away', () => {
  const { at, kage } = home('.claude', '.codex', '.cursor')
  for (const again of [1, 2]) {
    const on = kage('on')
    assert.equal(on.status, 0, `${again} ${on.stderr}`)
    assert.match(on.stdout, /Claude Code, Codex and Cursor/)
  }
  for (const path of PLACES) {
    assert.equal(realpathSync(at(path)), SHIPPED)
    assert.match(readFileSync(at(`${path}/SKILL.md`), 'utf8'), /^---\nname: use-kage\n/)
  }
  assert.equal(kage('off').status, 0)
  for (const path of PLACES) assert.equal(existsSync(at(path)), false, path)
})

test('kage skill on makes no folder for an agent that is not here, and says so when there is none', () => {
  const codex = home('.codex'), none = home()
  assert.equal(codex.kage('on').status, 0)
  assert.equal(existsSync(codex.at('.claude')), false)
  const r = none.kage('on')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /found no coding agent/)
})

test('kage skill leaves what it did not make: a folder, or a link of the same name to a folder of yours', () => {
  const { at, kage } = home('.claude/skills', '.codex', '.cursor/skills/use-kage', 'dotfiles/agent-skills/use-kage')
  writeFileSync(at('.cursor/skills/use-kage/SKILL.md'), 'mine')
  symlinkSync(at('dotfiles/agent-skills/use-kage'), at('.claude/skills/use-kage'))
  for (const step of ['on', 'off']) {
    const r = kage(step)
    assert.equal(r.status, 1, step)
    assert.equal(r.stderr.match(/is not from Kage/g)?.length, 2)
    assert.equal(readFileSync(at('.cursor/skills/use-kage/SKILL.md'), 'utf8'), 'mine')
    assert.equal(realpathSync(at('.claude/skills/use-kage')), realpathSync(at('dotfiles/agent-skills/use-kage')))
    assert.equal(existsSync(at('.agents/skills/use-kage')), step === 'on')
  }
})

test('a folder that Kage may not write to is named, and the other agents still get the skill', { skip: process.getuid?.() === 0 }, () => {
  const { at, kage } = home('.claude/skills', '.codex')
  chmodSync(at('.claude/skills'), 0o555)
  const r = kage('on')
  chmodSync(at('.claude/skills'), 0o755)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Claude Code did not get the skill: EACCES/)
  assert.doesNotMatch(r.stderr, /at .*skill\.ts/)
  assert.ok(existsSync(at('.agents/skills/use-kage')))
})

test('a link to a folder that is gone is left and named, because it can be yours, and bad usage exits 2', () => {
  const { at, kage } = home('.claude/skills')
  symlinkSync(at('dotfiles/agent-skills/use-kage'), at('.claude/skills/use-kage'))
  for (const step of ['on', 'off']) {
    const r = kage(step)
    assert.equal(r.status, 1, step)
    assert.match(r.stderr, /points to a folder that is gone, so I left it\. If it is not yours, delete it and run this again\./)
    assert.equal(readlinkSync(at('.claude/skills/use-kage')), at('dotfiles/agent-skills/use-kage'))
  }
  assert.equal(kage('maybe').status, 2)
})

test('off with no agent yet is kept, and a state folder that Kage may not write to is named', { skip: process.getuid?.() === 0 }, () => {
  const early = home('kage')
  assert.equal(early.kage('off').status, 0)
  mkdirSync(early.at('.claude'))
  assert.equal(early.kage('on', '--setup').status, 0)
  assert.equal(existsSync(early.at('.claude/skills/use-kage')), false)
  const shut = home('.claude', 'kage')
  chmodSync(shut.at('kage'), 0o555)
  const r = shut.kage('off')
  chmodSync(shut.at('kage'), 0o755)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /could not save that the skill is off/)
  assert.doesNotMatch(r.stderr, /at .*skill\.ts/)
})

test('setup does not bring back a skill that you turned off', () => {
  const { at, kage } = home('.claude')
  assert.equal(kage('on', '--setup').status, 0)
  assert.equal(kage('off').status, 0)
  const again = kage('on', '--setup')
  assert.equal(again.status, 0)
  assert.equal(again.stdout, '')
  assert.equal(existsSync(at('.claude/skills/use-kage')), false)
  assert.equal(kage('on').status, 0)
  assert.ok(existsSync(at('.claude/skills/use-kage')))
})
