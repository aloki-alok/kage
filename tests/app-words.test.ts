import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appWords } from '../app/hub-client/words.ts'
import { computerName } from '../app/hub-client/computer.ts'
import { turnOff } from '../src/runtime/connector-switch.ts'
import { namesTerminal } from '../src/core/terminal-words.ts'
import { appTree } from './app-tree.ts'

const root = new URL('..', import.meta.url).pathname
const tracked = (...globs: string[]) => execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...globs], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f && !/(^|\/)(tests|gallery|landing)\/|vite\.config|app\/landing\.html/.test(f))

const APP_FILES = [
  ...tracked('app/*.ts', 'app/*.tsx', 'app/*.html', 'desktop/ui/*.html'),
  'src/runtime/app-bridge.ts', 'src/runtime/app-run.ts', 'src/runtime/github-page.ts', 'src/hub/connect-github.ts', 'src/hub/whatsapp-link.ts', 'src/hub/connector-key.ts', 'src/hub/connect-oauth.ts',
  'src/core/app-contract.ts', 'src/core/app-options.ts', 'src/core/app-settings.ts', 'src/core/app-report.ts',
  'src/core/notify-plan.ts', 'src/core/phone-alerts.ts',
]

const PHONE_SENTENCES = [
  'src/runtime/phone-words.ts', 'src/runtime/phone-route.ts', 'src/runtime/phone.ts', 'src/runtime/phone-book.ts',
  'src/core/phone-knock.ts', 'src/core/phone-devices.ts',
]

const ALLOWED: readonly { file: string; line: RegExp; why: string }[] = [
  { file: 'app/hub-client/words.ts', line: /^\s*\[\//, why: 'the terminal wording that appWords looks for, to replace it' },
  { file: 'app/hub-client/connectors.ts', line: /\.(exec|test)\(step\)|step === '|\.replace\(\//, why: 'the hub wording that the connector cards look for, to replace it' },
  { file: 'src/runtime/app-bridge.ts', line: /fromOwner\(req\)|console\.error/, why: 'answers only the kage command itself or goes to its log, which a browser never sees' },
  { file: 'src/core/phone-alerts.ts', line: /^const WITH_STEPS = |^  const bare = command\./, why: 'reads the command a session wants to run, to name its program in the alert' },
  { file: 'src/runtime/phone-route.ts', line: /console\.error/, why: 'goes to the log, which no screen shows' },
]

function shown(file: string) {
  const allowed = ALLOWED.filter(a => a.file === file)
  return readFileSync(join(root, file), 'utf8').split('\n').flatMap((line, i) =>
    /^\s*(import |export .* from )/.test(line) || allowed.some(a => a.line.test(line)) || !namesTerminal(line) ? [] : [`${file}:${i + 1}: ${line.trim().slice(0, 160)}`])
}

test('no string the app can show names a terminal command or a file path', () => {
  assert.deepEqual(APP_FILES.flatMap(shown), [])
})

test('no sentence the phone server can send names a terminal command or a file path', () => {
  assert.deepEqual(PHONE_SENTENCES.flatMap(shown), [])
})

test('every words-for-the-app line in the hub is free of commands', () => {
  const said = tracked('src/*.ts').flatMap(file => [...readFileSync(join(root, file), 'utf8').matchAll(/\bsay: (['"`])((?:\\.|(?!\1).)*)\1/g)].map(m => ({ file, say: m[2]! })))
  assert.ok(said.length > 40)
  assert.deepEqual(said.filter(s => namesTerminal(s.say)), [])
})

test('a connector the app cannot turn off says so with no file or command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-words-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ meetingToken: 'm' }), { mode: 0o600 })
  const got = turnOff(join(dir, 'env'), 'meeting')
  assert.ok('refused' in got)
  assert.equal(namesTerminal(appWords(got.refused)), false, appWords(got.refused))
})

function openFromMacApp(ownerKey: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-open-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, app: { port: 1 } }))
  writeFileSync(join(dir, 'secrets.json'), '{}', { mode: 0o600 })
  if (ownerKey) writeFileSync(join(dir, 'owner.key'), 'k'.repeat(64), { mode: 0o600 })
  const { KAGE_THREAD: _, KAGE_SESSION: __, XDG_CONFIG_HOME: ___, ...base } = process.env
  return spawnSync(process.execPath, [join(appTree(), 'src/cli/app.ts'), 'url'], { encoding: 'utf8', env: { ...base, HOME: dir, KAGE_ENV: join(dir, 'env') }, timeout: 20_000 })
}

test('what the Mac app shows when it cannot open Kage names no command', () => {
  for (const ownerKey of [false, true]) {
    const got = openFromMacApp(ownerKey)
    assert.equal(got.status === 0, false)
    assert.match(got.stderr, /Kage/)
    assert.equal(namesTerminal(got.stderr), false, got.stderr)
  }
})

const COMPUTER_ONLY: readonly { file: string; line: RegExp; why: string }[] = [
  { file: 'app/hub-client/computer.ts', line: /const there =/, why: 'the two names it replaces' },
  { file: 'app/hub-client/phone-setup.ts', line: /./, why: 'the steps that connect a phone run on the computer' },
  { file: 'app/hub-client/first-offer.ts', line: /return \{ line:/, why: 'said in the first chat, which a phone never shows' },
  { file: 'app/hub-client/words.ts', line: /^\s*\[\//, why: 'the hub wording that appWords looks for, to replace it' },
  { file: 'src/runtime/github-page.ts', line: /./, why: 'a page the computer opens for itself' },
  { file: 'src/core/app-contract.ts', line: /only this computer may open the app/, why: 'refuses a host that is neither this computer nor a paired phone' },
  { file: 'src/core/app-settings.ts', line: /talkLanguage:/, why: 'refuses a settings write, which a phone cannot send' },
  { file: 'src/hub/connect-oauth.ts', line: /refused:/, why: 'answers a connector sign-in, which a phone cannot start' },
  { file: 'src/hub/whatsapp-link.ts', line: /refused:/, why: 'answers a connector link, which a phone cannot start' },
]

const callsItThis = (file: string) => {
  const skipped = COMPUTER_ONLY.filter(a => a.file === file)
  return readFileSync(join(root, file), 'utf8').split('\n').flatMap((line, i) =>
    skipped.some(a => a.line.test(line)) || !/\bthis (Mac|computer|machine|laptop)\b/i.test(line.replace(/there\('this (Mac|computer)'\)/g, '')) ? [] : [`${file}:${i + 1}: ${line.trim().slice(0, 160)}`])
}

test('no string a phone can show calls the computer this one', () => {
  assert.deepEqual(APP_FILES.flatMap(callsItThis), [])
})

test('through the phone door the computer is your computer', () => {
  assert.equal(computerName('this Mac', true), 'your computer')
  assert.equal(computerName('this Mac', false), 'this Mac')
})
