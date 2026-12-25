import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { limitsOrTell, ownerLimits } from '../owner-limits.ts'

function place() {
  const home = mkdtempSync(join(tmpdir(), 'kage-limits-')), work = join(home, 'work')
  const put = (file: string, o: unknown) => {
    mkdirSync(dirname(join(home, file)), { recursive: true })
    writeFileSync(join(home, file), typeof o === 'string' ? o : JSON.stringify(o))
  }
  return { home, work, put, read: (cwd = work) => ownerLimits(cwd, { HOME: home }) }
}
const denies = (...deny: string[]) => ({ permissions: { deny } })

test("only the rules that take access away are read, from the owner's file and both files of the folder", () => {
  const p = place()
  p.put('.claude/settings.json', {
    permissions: { allow: ['Bash(ls:*)'], deny: ['mcp__user'], ask: ['mcp__user__send'], defaultMode: 'auto', additionalDirectories: ['/x'], denyInsteadOfPrompting: true },
    hooks: { PreToolUse: [] }, env: { SECRET: 'x' }, language: 'Hindi', outputStyle: 'mine', model: 'opus', disableAllHooks: true, enableArtifact: true,
  })
  p.put('work/.claude/settings.json', { ...denies('mcp__folder'), deniedMcpServers: [{ serverName: 'a' }], allowedMcpServers: [], disableWorkflows: true, disableBundledSkills: false })
  p.put('work/.claude/settings.local.json', { permissions: { deny: ['mcp__local'], blockReadsOutsideWorkingDirectories: true, defaultMode: 'dontAsk' }, deniedMcpServers: [{ serverUrl: 'https://example.com/*' }], enableArtifact: false })
  const folder = {
    permissions: { deny: ['mcp__folder', 'mcp__local'], blockReadsOutsideWorkingDirectories: true, defaultMode: 'dontAsk' },
    deniedMcpServers: [{ serverName: 'a' }, { serverUrl: 'https://example.com/*' }], allowedMcpServers: [], disableWorkflows: true, enableArtifact: false,
  }
  assert.deepEqual(p.read(), {
    folder,
    all: { ...folder, permissions: { ...folder.permissions, deny: ['mcp__user', 'mcp__folder', 'mcp__local'], ask: ['mcp__user__send'], denyInsteadOfPrompting: true } },
  })
})

test('with the home folder as the working folder, its settings count as the settings of the folder', () => {
  const p = place()
  p.put('.claude/settings.json', denies('mcp__user'))
  assert.deepEqual(p.read(p.home).folder, denies('mcp__user'))
  assert.deepEqual(p.read().folder, {})
  assert.deepEqual(place().read(), { folder: {}, all: {} })
})

test('inside a repo, also in a worktree, the private settings at the root of the main checkout count too', () => {
  const p = place()
  p.put('repo/.git/HEAD', '')
  p.put('repo/.claude/settings.local.json', denies('mcp__root'))
  p.put('repo/.claude/settings.json', denies('mcp__shared_root'))
  p.put('repo/sub/.claude/settings.local.json', denies('mcp__sub'))
  assert.deepEqual(p.read(join(p.home, 'repo/sub')).folder, denies('mcp__root', 'mcp__sub'))
  p.put('repo/.git/worktrees/tree/commondir', '../..\n')
  p.put('tree/.git', `gitdir: ${p.home}/repo/.git/worktrees/tree\n`)
  assert.deepEqual(p.read(join(p.home, 'tree')).folder, denies('mcp__root'))
  p.put('.git/HEAD', '')
  p.put('.claude/settings.local.json', denies('mcp__home'))
  assert.deepEqual(p.read().folder, {})
})

test('a path rule keeps its place, and an exception in one file does not open what another file closed', () => {
  const p = place()
  p.put('.claude/settings.json', denies('Read(/keys/**)', 'Edit(//etc/**)', 'Read(~/notes/**)', 'Bash(/bin/rm *)', 'Read(*.env)'))
  p.put('work/.claude/settings.json', { permissions: { ask: ['Edit(/src/**)'], deny: ['Read(!sample.env)'] } })
  assert.deepEqual(p.read().all.permissions, {
    deny: [`Read(/${p.home}/.claude/keys/**)`, 'Edit(//etc/**)', 'Read(~/notes/**)', 'Bash(/bin/rm *)', 'Read(*.env)'],
    ask: [`Edit(/${p.work}/src/**)`],
  })
})

test('a settings file that cannot be read, or whose limits have the wrong shape, stops the start and names the file', () => {
  const said = (file: string, text: unknown) => {
    const p = place()
    p.put(file, text)
    let why = ''
    try { p.read() } catch (e) { why = (e as Error).message.replace(p.home, '~') }
    return why
  }
  for (const file of ['.claude/settings.json', 'work/.claude/settings.json', 'work/.claude/settings.local.json'])
    assert.match(said(file, '{ "permissions": '), new RegExp(`cannot read ~/${file}`))
  for (const wrong of [[], { permissions: [] }, { permissions: { deny: 'mcp__x' } }, { permissions: { ask: { a: 1 } } }, { deniedMcpServers: 'x' }, { allowedMcpServers: {} }])
    assert.match(said('.claude/settings.json', wrong), /is not (an object|a list)/, JSON.stringify(wrong))
  assert.doesNotMatch(said('.claude/settings.json', '{"env":{"KEY":fake-key}}'), /fake/)
  assert.equal(said('.claude/settings.json', '\uFEFF{}'), '')
  assert.equal(said('.claude/settings.json', ''), '')
  const p = place()
  p.put('.claude/settings.json', denies('mcp__x'))
  chmodSync(join(p.home, '.claude/settings.json'), 0)
  assert.throws(() => p.read(), /cannot read/)
})

test('the owner is told once why a kagelet does not start, and again when it breaks after a repair', () => {
  let broken = true
  const told: string[] = [], read = limitsOrTell(() => { if (broken) throw new Error('cannot read settings.json'); return { folder: {}, all: {} } }, text => told.push(text))
  assert.throws(read, /cannot read settings.json/)
  assert.throws(read)
  assert.equal(told.length, 1)
  assert.match(told[0]!, /cannot read settings.json/)
  broken = false
  assert.deepEqual(read(), { folder: {}, all: {} })
  broken = true
  assert.throws(read)
  assert.equal(told.length, 2)
})
