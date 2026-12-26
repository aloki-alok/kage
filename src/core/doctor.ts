import type { SlackSetup } from './slack-setup.ts'
import { findSecret } from './outbound.ts'
import { scrubReport, type IssueReport } from './issue-report.ts'
import { startsSince } from './boots.ts'
import { bridgeProblem, type BridgeSeen } from './whatsapp.ts'
import type { SecretCommand } from './secret-commands.ts'
import type { AppFix } from './app-contract.ts'

export type AppWords = { say: string; fix?: AppFix }
export type Line = { kind: 'ok' | 'fail' | 'note' | 'fixed'; text: string; fix?: string[][]; app?: AppWords }
const ok = (text: string): Line => ({ kind: 'ok', text })
const fail = (text: string, app?: AppWords, fix?: string[][]): Line => ({ kind: 'fail', text, ...fix && { fix }, ...app && { app } })
const note = (text: string, app?: AppWords): Line => ({ kind: 'note', text, ...app && { app } })
const RESTART: AppWords['fix'] = { run: 'restart' }
const UPDATE: AppWords['fix'] = { run: 'update' }
const START: AppWords['fix'] = { run: 'start' }
const OPEN: AppWords['fix'] = { run: 'tunnel' }
const help = (url: string, label: string): AppWords['fix'] => ({ url, label })
const CLAUDE_HELP = help('https://code.claude.com/docs/en/quickstart', 'Get Claude Code')
const SLACK_HELP = help('https://api.slack.com/apps', 'Open your Slack apps')

export const render = (l: Line) => `${(l.kind === 'fail' ? 'FAIL' : l.kind).padEnd(6)}${l.text}`

export async function applyFixes(lines: Line[], run: (argv: string[]) => Promise<boolean>): Promise<Line[]> {
  const out: Line[] = []
  for (const l of lines) {
    let done = l.kind === 'fail' && !!l.fix
    for (const argv of l.kind === 'fail' ? l.fix ?? [] : []) if (done) done = await run(argv)
    out.push(done ? { kind: 'fixed', text: l.text } : l)
  }
  return out
}

export function stillFixed(fixed: Line[], again: Line[]): Line[] {
  const failing = new Set(again.filter(l => l.kind === 'fail').map(l => l.text))
  return [...again, ...fixed.filter(l => l.kind === 'fixed' && !failing.has(l.text))]
}

export function hubKeyLine(answer: { refused?: unknown } | 'down' | 'silent'): Line | undefined {
  if (answer === 'down' || answer === 'silent') return
  return typeof answer.refused === 'string' ? fail("the hub refused this terminal: owner.key is missing or changed since the hub started. Run kage restart --cut-running", { say: 'Kage no longer accepts this computer\'s key. Restart it.', fix: RESTART })
    : ok("the hub takes this terminal's owner key")
}
export function report(lines: Line[], name: string): { text: string; ok: boolean } {
  const good = !lines.some(l => l.kind === 'fail')
  return { ok: good, text: [...lines.map(render), ...(good ? [`All good. Tag @${name} in Slack to try it.`] : [])].join('\n') }
}

export function nodeOk(version: string): boolean {
  const [a = 0, b = 0] = version.split('.').map(Number)
  return a > 22 || (a === 22 && b >= 18)
}

export function toolsLine(f: { nodeVersion: string; claude: boolean; tmuxNeeded: boolean; tmux: boolean }): Line {
  const missing = [
    ...nodeOk(f.nodeVersion) ? [] : [`Node ${f.nodeVersion} is too old, Kage needs 22.18+ (macOS: brew upgrade node)`],
    ...f.claude ? [] : ['Claude Code is missing (https://code.claude.com/docs/en/quickstart)'],
    ...!f.tmuxNeeded || f.tmux ? [] : ['tmux is missing, and harness.runtime is tmux (macOS: brew install tmux)'],
  ]
  return missing.length ? fail(`tools: ${missing.join('; ')}`, { say: f.claude ? 'A program Kage needs is missing or too old.' : 'Claude Code is missing from this computer.', ...!f.claude && { fix: CLAUDE_HELP } }) : ok('tools: node 22.18+, claude')
}

type TokenCheck = boolean | 'unavailable'

export function tokenLines(f: { hasSettings: boolean; dir: string; file?: string; mode?: string; link?: boolean; slack: { app?: TokenCheck; user?: TokenCheck; bot?: TokenCheck }; transport?: 'socket' | 'http'; failed?: SecretCommand[]; none?: boolean }): Line[] {
  if (!f.hasSettings) return [fail(`no settings in ${f.dir} yet. Open the Kage app, or run kage setup`, { say: 'Kage is not set up on this computer yet.' })]
  const failed = f.failed ?? []
  const names = [['app', 'SLACK_APP_TOKEN'], ['user', 'SLACK_USER_TOKEN'], ['bot', 'SLACK_BOT_TOKEN']] as const
  return [
    f.mode === '600' ? ok('token file is private (600)') : fail(`token file: run chmod 600 ${f.file}`, { say: 'The file that holds your sign-ins can be read by others on this computer.' }, f.link ? undefined : [['chmod', '600', f.file!]]),
    ...Object.values(f.slack).includes('unavailable') ? [fail('Slack could not verify access. Check the connection and run kage doctor again.', { say: 'Kage could not reach Slack to check your sign-in. Check the internet connection, then check again.', fix: { run: 'check' } })] : [],
    ...names.filter(([k]) => !f.none && f.slack[k] !== 'unavailable' && !(k === 'app' && f.transport === 'http') && !failed.some(c => c.path === `slack.${k}`)).map(([k, n]) => f.slack[k] ? ok(`${n} accepted by Slack`) : fail(`${n}: missing or rejected. Run kage slack save again`, { say: 'Slack did not accept one of its keys. Connect Slack again in Connectors.', fix: SLACK_HELP })),
    ...failed.map(c => fail(`secrets.json ${c.path}: its command failed or printed nothing. Run it in a terminal to see why: ${c.command}`, { say: 'A saved key could not be read. Save that key again in its connector.' })),
  ]
}

export function jevLine(r: { status: number; out: string }): Line | undefined {
  if (r.status === 0) return r.out ? ok(r.out) : undefined
  return fail(r.out || 'jev: the check did not run', { say: 'The line check did not answer. Check its key in Settings.' })
}

export function sandboxLine(f: { on: boolean; platform: string; sandboxExec: boolean; bwrap: boolean; socat: boolean }): Line {
  if (!f.on) return ok('shell sandbox off (harness.sandbox)')
  if (f.platform === 'darwin') return f.sandboxExec ? ok('shell sandbox available') : fail("shell sandbox: /usr/bin/sandbox-exec is missing, so a teammate's thread cannot start. Restore macOS's sandbox-exec, or run: kage config set harness.sandbox false", { say: "A part of macOS that keeps a teammate's chat contained is missing, so their chats cannot start." })
  return f.bwrap && f.socat ? ok('shell sandbox available') : fail("shell sandbox: a teammate's thread cannot start without bubblewrap and socat. Run: sudo apt install bubblewrap socat, or: kage config set harness.sandbox false", { say: "A teammate's chat cannot start until two programs, bubblewrap and socat, are installed." })
}

export const pluginLine = (onPath: boolean): Line => onPath ? ok('session-manager-plugin found: ssh to SSM hosts works in owner threads')
  : note('ssm: session-manager-plugin is not on the PATH, so ssh to SSM hosts fails in owner threads. Install it (AWS docs: "Install the Session Manager plugin") and restart Kage', { say: 'Kage cannot reach servers through AWS until the Session Manager plugin is installed.', fix: help('https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html', 'Get the plugin') })

export const keyLines = (keys: Record<string, { host: string; header?: string }> = {}): Line[] =>
  Object.entries(keys).map(([n, k]) => ok(`session key ${n}: kept out of sessions, sent only to ${k.host} (${k.header ?? 'authorization'})`))

export function sessionLines(f: { root?: string; runtime?: string; route?: string; sdkLoads?: boolean; plugin?: boolean; orgApproved?: boolean }): Line[] {
  if (f.runtime !== 'tmux') return [f.sdkLoads ? ok('threads run on the Agent SDK, no prompts') : fail('Agent SDK does not load: run npm ci, then restart (until then threads open as tmux panes)', { say: 'A part of Kage did not install. Update Kage to repair it.', fix: UPDATE })]
  if (f.route !== 'plugin') return [note('dev route: Claude Code shows a warning screen on each start, and a person confirms it', { say: 'Claude Code asks you to confirm each start of a chat.' })]
  return [
    f.plugin ? ok('plugin kage@kage installed and enabled') : fail(`plugin: run claude plugin marketplace add "${f.root}" && claude plugin install kage@kage`, { say: "Kage's add-on for Claude Code is not installed. Update Kage to repair it.", fix: UPDATE }),
    f.orgApproved ? ok('your Claude org approves the kage channel') : fail("org approval missing: an org Owner adds kage to allowedChannelPlugins (README, 'Run threads as tmux panes instead')", { say: 'Your Claude organization has not approved Kage yet. Ask an owner of it.' }),
  ]
}

export function serviceLines(f: { name: string; installed: boolean; running: boolean; stale: boolean; oldTmux: boolean }): Line[] {
  if (f.installed) return [
    f.running ? ok(`the service keeps ${f.name} running`) : fail(`the service is on but ${f.name} is stopped: kage start`, { say: 'Kage is stopped.', fix: START }),
    ...(f.stale ? [fail('the service unit still pins KAGE_CWD, so harness.cwd would not apply: kage service on', { say: 'Kage starts in an old work folder, so your folder setting does not apply.' })] : []),
  ]
  return [f.oldTmux ? fail(`${f.name} runs in tmux, which does not bring it back after a reboot or a kill: kage service on`, { say: 'Kage does not start by itself after this computer restarts.' }) : fail('not running: kage start', { say: 'Kage is not running.', fix: START })]
}

export const lingerLine = (f: { kind: string; linger: string; user: string }): Line | undefined =>
  f.kind === 'systemd' && f.linger !== 'yes' ? fail(`it starts only once you log in: sudo loginctl enable-linger ${f.user}`, { say: 'Kage starts only after you sign in to this computer.' }) : undefined

export function bootNotes(f: { boots: string | undefined; now: number; darwin: boolean }): Line[] {
  const s = startsSince(f.boots, f.now - 86_400)
  const times = (k: number) => k === 1 ? 'once' : `${k} times`
  return [
    ...(s.crash ? [note(`the hub crashed ${times(s.crash)} in 24 h. The last one: ${s.lastCrash || 'no error line'}. kage logs has the full error`, { say: `Kage crashed ${times(s.crash)} in the last day, then started again. Update Kage in case it is fixed.`, fix: UPDATE })] : []),
    ...(s.unknown ? [note(`the hub stopped ${times(s.unknown)} in 24 h without saying why (killed, out of memory, or power lost). kage logs shows what ran before it`, { say: `Kage stopped ${times(s.unknown)} in the last day without saying why.` })] : []),
    ...(f.darwin ? [note('with the lid closed this Mac sleeps, and Kage is offline until it wakes')] : []),
  ]
}

type SlackFacts = { connected: boolean; status: string; version: string } & ({ transport: 'socket' } | { transport: 'http'; signing: boolean; route?: { url: string; answer: number | string } })

const ROUTE_FIX = 'run kage tunnel on, or fix slack.publicUrl'
const NO_ROUTE: AppWords = { say: 'Slack cannot reach Kage at its public address.', fix: { run: 'tunnel' } }

const HALF_SLACK: AppWords = { say: 'Slack is missing a key, so Kage runs without it. Add the key in Connectors.' }
const NO_SLACK: AppWords = { say: 'Slack refused its keys, so Kage runs without it. Save them again in Connectors.' }

export function offSlackLines(f: { setup: SlackSetup; status: string; alive: boolean; version: string }): Line[] {
  const running = [ok(`runs Kage ${f.version}`)]
  if (f.setup.kind === 'partial') return [fail(`Slack is half set up, so Kage runs without it: ${f.setup.reason}. Run kage slack save, then kage restart`, HALF_SLACK), ...f.alive ? running : []]
  if (f.alive && f.status.startsWith('refused ')) return [fail(`Slack is set up but off: ${f.status.replace(/^.*?: /, '')}. Run kage slack save, then kage restart`, NO_SLACK), ...running]
  if (f.alive && f.status.startsWith('waiting ')) return [fail('Kage is waiting for Slack, so the app and jobs wait too. Check the internet. Kage starts by itself when Slack answers', { say: 'Kage is waiting for Slack. Check the internet. Kage starts by itself when Slack answers.', fix: { run: 'check' } }), ...running]
  if (f.setup.kind === 'ready') return []
  return f.alive ? [ok('Slack is not set up: Kage runs in the app'), ...running] : []
}

export function slackLines(f: SlackFacts): Line[] {
  if (f.transport === 'http' && !f.signing) return [fail('Slack is set to HTTP, but its signing secret is not saved: run kage slack save', { say: 'Slack is missing its signing secret. Save it in Connectors.', fix: SLACK_HELP })]
  if (!f.connected) return [fail('not connected to Slack yet: wait 20 s after start, or run kage logs to see why', { say: 'Kage is not connected to Slack yet. Wait a moment, then check again.', fix: { run: 'check' } })]
  if (f.transport === 'socket') return [ok(`connected to Slack by Socket Mode: ${f.status}`), ok(`runs Kage ${f.version}`)]
  const r = f.route
  if (!r) return [fail('Slack is set to HTTP, but no public route reaches Kage: run kage tunnel on, or set slack.publicUrl', { say: 'Slack cannot reach Kage, because the public address is closed.', fix: OPEN })]
  if (typeof r.answer === 'string') return [fail(`Slack's route ${r.url} did not answer (${r.answer}): ${ROUTE_FIX}`, NO_ROUTE)]
  if (r.answer !== 401) return [fail(`Slack's route ${r.url} answered ${r.answer}, not Kage's signature check: ${ROUTE_FIX}`, NO_ROUTE)]
  return [ok(`Slack reaches Kage over HTTP at ${r.url}`), ok(`runs Kage ${f.version}`)]
}

const RELEASES = help('https://github.com/aloki-alok/kage/releases', 'Get the newest Kage')

export function autoUpdateNote(f: { off: boolean; git: boolean; branch?: string; dirty: boolean; origin?: 'failed' | 'no-stable' | 'stable' | 'diverged' }): Line | 'ask-origin' | undefined {
  if (f.off) return note('auto-update is off (autoUpdate is false)', { say: 'Kage does not update itself, because that is turned off in Settings.' })
  if (!f.git) return note('no auto-update: not a git checkout. Rerun the install line to make it one', { say: 'This copy of Kage cannot update itself. Install the newest Kage app.', fix: RELEASES })
  if (f.branch !== 'main') return note(`no auto-update: on branch ${f.branch}, not main`, { say: 'This copy of Kage is a work in progress version, so it does not update itself.' })
  if (f.dirty) return note('no auto-update: the checkout has uncommitted changes', { say: 'This copy of Kage has local changes, so it does not update itself.' })
  if (!f.origin) return 'ask-origin'
  if (f.origin === 'failed') return note('auto-update cannot check origin: git ls-remote failed', { say: 'Kage could not look for a new version. Check the internet connection.' })
  if (f.origin === 'no-stable') return note('no auto-update: origin has no stable tag yet, so this install stays on its version', { say: 'No stable release is out yet, so Kage stays on this version.' })
  if (f.origin === 'diverged') return note("auto-update is stuck: the stable tag is not on this checkout's history, and this checkout is not on its. Run kage update to move to origin's main", { say: 'Kage cannot update itself from here. Press Update.', fix: UPDATE })
  return undefined
}

export const chromeLine = (seenMs: number, nowSec: number, staleMs: number, runs?: string, disk?: string): Line =>
  nowSec * 1000 - seenMs >= staleMs ? fail('Chrome extension not connected: run kage connector on browser for the steps to load the extension folder in chrome://extensions', { say: 'Kage in Chrome is not connected.', fix: { run: 'pair-chrome' } })
    : disk && runs !== disk ? fail(`Chrome extension runs ${runs ? `v${runs}` : 'an older version'} but its folder has v${disk}: click reload on Kage in chrome://extensions`, { say: 'Kage in Chrome is out of date. On the Extensions page in Chrome, press reload on Kage.' })
    : ok(`Chrome extension connected${runs ? ` (v${runs})` : ''}`)

export const pathNote = (onPath: boolean): Line | undefined => onPath ? undefined : note('kage is not on your PATH: run ./setup.sh link to type kage <command> anywhere', { say: 'Kage can be used from this app. Nothing to do here.' })

export function ownerChannelLine(channel: 'slack' | 'whatsapp' | 'app' | undefined, whatsappOn: boolean): Line | undefined {
  if (channel !== 'whatsapp') return undefined
  return whatsappOn
    ? note("Kage's messages and approval cards go to your WhatsApp too: answer a card there with yes or no and its code. Your commands stay in the Slack DM.")
    : fail('owner.channel is whatsapp, but the WhatsApp connector is off, so every message goes to Slack. Turn WhatsApp on (docs/settings.md, "WhatsApp"), or run: kage config set owner.channel slack', { say: 'Messages for you go to Slack, because WhatsApp is off. Turn WhatsApp on in Connectors, or pick Slack under Alerts.' })
}
export function whatsappLine(s: BridgeSeen, at: { url: string; qr: string }): Line {
  const p = bridgeProblem(s, at)
  return p ? fail(p, { say: s.reached ? 'WhatsApp is not linked and working. Open Connectors and link it again.' : 'The WhatsApp bridge is not running on this computer.' }) : ok('WhatsApp bridge up, session WORKING')
}

const shown = (l: string) => { const kind = findSecret(l); return kind ? `${l.split(':')[0]}: its line holds a ${kind}, so run kage doctor in a terminal to see it` : l }

export const DOCTOR_RECOVERED = "Kage's hourly check is all good again."

export function doctorNews(out: string, told: string[], last: string[]): { failing: string[]; stable: string[]; dm?: string } {
  const failing = out.trim() ? out.split('\n').filter(l => l.startsWith('FAIL')).map(l => shown(l.slice(4).trim())) : ['the doctor printed nothing, so it did not run']
  const stable = failing.filter(f => last.includes(f))
  if (stable.length === told.length && stable.every(f => told.includes(f))) return { failing, stable }
  if (!stable.length && failing.length) return { failing, stable }
  if (!stable.length) return { failing, stable, dm: DOCTOR_RECOVERED }
  return { failing, stable, dm: [`Kage's hourly check found ${stable.length === 1 ? '1 problem' : `${stable.length} problems`}, each on two checks in a row. Each line names its fix, and kage doctor checks again:`, ...stable.map(f => `• ${f}`)].join('\n') }
}

type Failure = { kind: string; count: number }
export type FailuresTold = { day: string; told: string[] }

const failureKind = (e: { kind: string; detail: string }) => e.kind === 'error' ? e.detail : e.kind === 'tool' && e.detail.endsWith(' failed') ? e.detail : undefined

export function repeatedFailures(events: { kind: string; detail: string }[], atLeast: number): Failure[] {
  const counts = new Map<string, number>()
  for (const e of events) { const k = failureKind(e); if (k) counts.set(k, (counts.get(k) ?? 0) + 1) }
  return [...counts].filter(([, n]) => n >= atLeast).sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, count }))
}

export type FailureSeen = { at: string[]; last: string }

const lastError = (last: string) => { const kind = findSecret(last); return kind ? ` Its last line holds a ${kind}, so run kage logs to see it` : ` Last error: ${last.slice(0, 200)}` }
const failureLine = (f: Failure, seen?: FailureSeen) => `• ${f.kind}: ${f.count} times${seen ? `, last at ${seen.at.join(', ')}.${lastError(seen.last)}` : ''}`

export function failureNews(found: Failure[], before: FailuresTold, day: string, seen: Record<string, FailureSeen> = {}): { told: FailuresTold; dm?: string } {
  const already = before.day === day ? before.told : []
  const fresh = found.filter(f => !already.includes(f.kind))
  const told = { day, told: [...already, ...fresh.map(f => f.kind)] }
  if (!fresh.length) return { told }
  return { told, dm: ['Kage hit the same failure again and again today. kage logs shows each one:', ...fresh.map(f => failureLine(f, seen[f.kind]))].join('\n') }
}

const ERROR_CODES = ['ENOENT', 'EACCES', 'EPERM', 'EEXIST', 'EISDIR', 'ENOTDIR', 'EMFILE', 'EPIPE', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ERR_MODULE_NOT_FOUND']
const EXPECTED = 'Each doctor check runs and reports ok, FAIL or note, within its time limit.'

export function doctorBug(line: string): IssueReport | undefined {
  const threw = /^(\w+): the check did not run \((.*)\)$/.exec(line)
  const code = threw && ERROR_CODES.find(c => threw[2]!.startsWith(c))
  const r: IssueReport | undefined = threw ? { kind: 'bug', title: `kage doctor: the ${threw[1]} check did not run`, what: `The hub's hourly doctor run: the ${threw[1]} check threw ${code ? `an ${code} error` : 'an error'}. The message stays on the hub, since it can hold paths and names.`, expected: EXPECTED }
    : line.startsWith('the doctor took over') ? { kind: 'bug', title: 'kage doctor: a run took over its time limit', what: `The hub's hourly doctor run: ${line}`, expected: EXPECTED }
    : line.startsWith('the doctor printed nothing') ? { kind: 'bug', title: 'kage doctor: a run printed nothing', what: `The hub's hourly doctor run: ${line}`, expected: EXPECTED }
    : undefined
  return r && scrubReport(r, [])
}

const byModel = (jobs: { model?: string }[]) => {
  const n = new Map<string, number>()
  for (const j of jobs) n.set(j.model ?? 'default', (n.get(j.model ?? 'default') ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1]).map(([m, c]) => `${m} ${c}`).join(', ')
}

export function runnerLines(f: { opencode: boolean; jobs: { model?: string }[]; kagelets: { model?: string }[] }): Line[] {
  return [
    ok(`runners: claude (every job runs on it). opencode ${f.opencode ? 'is installed, and no job uses it yet' : 'is not installed'}`),
    ...f.jobs.length ? [ok(`scheduled jobs by model: ${byModel(f.jobs)}`)] : [],
    ...f.kagelets.length ? [ok(`kagelets by model: ${byModel(f.kagelets)}`)] : [],
  ]
}
