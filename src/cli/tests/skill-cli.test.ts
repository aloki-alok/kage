import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SETUP = new URL('../../../setup.sh', import.meta.url).pathname
const SHIPPED = realpathSync(new URL('../../../agent-skills/use-kage', import.meta.url).pathname)

function home(...folders: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-skill-'))
  for (const f of folders) mkdirSync(join(dir, f), { recursive: true })
  const kage = (...args: string[]) => spawnSync('bash', [SETUP, 'skill', ...args], { env: { PATH: process.env.PATH, HOME: dir, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1' }, encoding: 'utf8' })
  return { at: (path: string) => join(dir, path), kage }
}

test('kage skill on puts the skill where each agent on this computer looks, and off takes it away', () => {
  const { at, kage } = home('.claude', '.codex')
  const on = kage('on')
  assert.equal(on.status, 0, on.stderr)
  for (const path of ['.claude/skills/use-kage', '.agents/skills/use-kage']) {
    assert.equal(realpathSync(at(path)), SHIPPED)
    assert.match(readFileSync(at(`${path}/SKILL.md`), 'utf8'), /^---\nname: use-kage\n/)
  }
  assert.match(on.stdout, /Claude Code[\s\S]*Codex/)
  assert.equal(kage('on').status, 0)
  assert.equal(kage('off').status, 0)
  assert.equal(existsSync(at('.claude/skills/use-kage')) || existsSync(at('.agents/skills/use-kage')), false)
})

test('kage skill on makes no folder for an agent that is not here, and says so when there is none', () => {
  const codex = home('.codex'), none = home()
  assert.equal(codex.kage('on').status, 0)
  assert.equal(existsSync(codex.at('.claude')), false)
  const r = none.kage('on')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /found no coding agent/)
})

test('kage skill leaves a skill of the same name that it did not make', () => {
  const { at, kage } = home('.claude/skills/use-kage')
  writeFileSync(at('.claude/skills/use-kage/SKILL.md'), 'mine')
  for (const step of ['on', 'off']) {
    const r = kage(step)
    assert.equal(r.status, 1, step)
    assert.match(r.stderr, /is not from Kage/)
    assert.equal(readFileSync(at('.claude/skills/use-kage/SKILL.md'), 'utf8'), 'mine')
  }
})

test('kage skill on repairs a link to a Kage folder that is gone, and bad usage exits 2', () => {
  const { at, kage } = home('.claude/skills')
  symlinkSync(at('old/agent-skills/use-kage'), at('.claude/skills/use-kage'))
  assert.equal(kage('on').status, 0)
  assert.equal(realpathSync(at('.claude/skills/use-kage')), SHIPPED)
  assert.ok(lstatSync(at('.claude/skills/use-kage')).isSymbolicLink())
  assert.equal(kage('maybe').status, 2)
})
