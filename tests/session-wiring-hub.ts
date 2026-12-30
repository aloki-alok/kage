import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { asData, fakeSlack, install, preloadOf } from './owner-channel-hub.ts'
import { until } from './local-hub.ts'
import type { Conversation, Lane } from '../src/core/conversations.ts'
import type { Task } from '../src/core/task.ts'
import { openStore } from '../src/runtime/store.ts'

const at = (path: string) => new URL(path, import.meta.url).href
const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname
const CLOCKS = at('../src/hub/clocks.ts')
const CONNECT = at('../src/connectors/slack/connect.ts')
const SESSIONS = at('../src/runtime/sdk-sessions.ts')
const TOOLS = at('../src/runtime/kage-tools.ts')
const PANES = at('../src/runtime/tmux-panes.ts')
const SDK = at('../src/hub/sdk-setup.ts')
const BROWSER = at('../src/hub/browser-start.ts')
const KAGELETS = at('../src/hub/kagelets.ts')
const SCHEDULER = at('../src/runtime/scheduler.ts')
const STARTUP = at('../src/hub/startup.ts')
const CONNECTORS = at('../src/hub/connectors.ts')
const APP = at('../src/hub/app-socket.ts')
const LIMITS = at('../src/runtime/limit-pause.ts')
const RELAY = at('../src/runtime/ssm-relay.ts')
const KEYS = at('../src/runtime/key-proxy.ts')

const noted = (url: string, name: string, step: string) => asData(`
  import { ${name} as real } from '${url}'
  export * from '${url}'
  export function ${name}(...a) { ((globalThis.spied ??= {}).order ??= []).push('${step}'); return real(...a) }`)

const issuing = (url: string, name: string, kind: string) => asData(`
  import { ${name} as real } from '${url}'
  export * from '${url}'
  export function ${name}(o) {
    const made = real(o)
    return { ...made, issue: (key, owner) => { (((globalThis.spied ??= {}).issued ??= {})[key] ??= {}).${kind} = owner; return made.issue(key, owner) } }
  }`)

const PRELOAD = preloadOf({
  [RELAY]: issuing(RELAY, 'ssmRelay', 'ssm'),
  [KEYS]: issuing(KEYS, 'keyProxy', 'keys'),
  [PANES]: asData(`
    import { tmuxPanes as real } from '${PANES}'
    export * from '${PANES}'
    export function tmuxPanes(o) {
      const order = (globalThis.spied ??= {}).order ??= []
      order.push('tmuxPanes')
      const made = real(o)
      return { ...made, adoptable: keyIsNew => { order.push('adoptable'); return made.adoptable(keyIsNew) } }
    }`),
  [SDK]: noted(SDK, 'loadSdk', 'loadSdk'),
  [BROWSER]: noted(BROWSER, 'startBrowser', 'startBrowser'),
  [KAGELETS]: noted(KAGELETS, 'hubKagelets', 'hubKagelets'),
  [SCHEDULER]: noted(SCHEDULER, 'scheduler', 'scheduler'),
  [STARTUP]: noted(STARTUP, 'importCrons', 'importCrons'),
  [CONNECTORS]: noted(CONNECTORS, 'startConnectors', 'startConnectors'),
  [APP]: noted(APP, 'openAppSocket', 'openAppSocket'),
  [LIMITS]: asData(`
    import { limitPause as real } from '${LIMITS}'
    export * from '${LIMITS}'
    export function limitPause(o) {
      const made = real(o)
      return { ...made, restore: () => { globalThis.spied.order.push('limits.restore'); made.restore() } }
    }`),
  [TOOLS]: asData(`
    import { sessionTools as real } from '${TOOLS}'
    export * from '${TOOLS}'
    export function sessionTools(o) { (globalThis.spied ??= {}).ctx = o; return real(o) }`),
  [SESSIONS]: asData(`
    import { sdkSessions as real } from '${SESSIONS}'
    export * from '${SESSIONS}'
    export function sdkSessions(o) {
      const spied = globalThis.spied ??= {}, seen = spied.seen = {}
      spied.sdk = o
      spied.order.push('sdkSessions')
      let now
      return real({ ...o,
        tools: (key, send, approve, turn) => { const made = o.tools(key, send, approve, turn); now = key; seen[key] = { ctx: spied.ctx, turn }; return made },
        sdk: { ...o.sdk,
          createSdkMcpServer: s => { seen[now].tools = s.tools.map(t => t.name).sort(); seen[now].server = s.tools; return o.sdk.createSdkMcpServer(s) },
          query: p => { seen[now].options = p.options; return o.sdk.query(p) } } })
    }`),
  [CONNECT]: asData(`
    import { connectSlack as real } from '${CONNECT}'
    export * from '${CONNECT}'
    export async function connectSlack(o) {
      const spied = globalThis.spied ??= {}
      spied.hooks = o.hub
      ;(spied.order ??= []).push('connectSlack')
      const made = await real(o), start = made.start
      made.start = (...a) => { spied.order.push('slack.start'); return start(...a) }
      return made
    }`),
  [CLOCKS]: asData(`
    import { hubClocks as real } from '${CLOCKS}'
    const given = v => v === undefined ? undefined : typeof v === 'function' ? 'fn' : v === null || typeof v !== 'object' || Array.isArray(v) ? v : Object.keys(v).filter(k => v[k] !== undefined).sort()
    const context = c => ({
      given: Object.fromEntries(Object.entries(c).filter(([k, v]) => v !== undefined && !['bot', 'user', 'ledgers'].includes(k)).map(([k, v]) => [k, given(v)])),
      owner: c.owner(), botDm: c.botDm(), handedOnly: c.handedOnly(), typedSecrets: !!c.shellRefusal('cat ~/.config/kage/secrets.json'), typedEveryday: !!c.shellRefusal('ls'), tagWaits: c.tagWaits(), foreignAgents: c.foreignAgents(), appHolds: c.appHolds('x'),
      waSelf: c.waSelf(), ownerChannel: c.ownerChannel(), dbCommand: c.dbRead.command(), routes: c.dbRoutes?.routes(), teammateRoutes: c.dbRoutes?.teammateRoutes?.(), trustMode: c.trust.mode(),
    })
    const flags = o => ({
      settingSources: o.settingSources, model: o.model, budget: o.maxBudgetUsd, connectorsOff: o.settings.disableClaudeAiConnectors, sandbox: o.settings.sandbox?.enabled,
      mode: o.permissionMode, allowed: o.allowedTools, disallowed: o.disallowedTools, builtins: o.tools, mcp: Object.keys(o.mcpServers).sort(),
      env: ['KAGE_SESSION', 'KAGE_READ_TOKEN', 'KAGE_SSM_TOKEN', 'KAGE_KEYS_TOKEN', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS'].filter(k => o.env[k]),
    })
    export function hubClocks(parts) {
      const spied = globalThis.spied
      spied.order.push('hubClocks')
      const ops = {
        deliver: a => spied.hooks.deliver(a.c, a.task, '#test', a.lane),
        stop: a => spied.hooks.stop(a.c, true, a.by),
        order: () => spied.order,
        session: a => { const s = spied.seen?.[a.key]; return s?.options && { tools: s.tools, flags: flags(s.options), ctx: context(s.ctx) } },
        started: () => Object.keys(spied.seen ?? {}),
        wiring: () => { const o = spied.sdk; return {
          sandbox: [o.sandbox(true), o.sandbox(false)], ownerIds: o.ownerIds, sharedTools: o.sharedTools, trusted: [o.trustedNow('U0TRUSTED01'), o.trustedNow('U0OTHER0001')],
          readToken: o.readToken?.length, ownerLimits: typeof o.ownerLimits, lean: [typeof o.lean(true), typeof o.lean(false)],
        } },
        live: () => parts.d.status(Date.now()).live.map(l => l.key),
        open: a => spied.seen?.[a.key]?.turn().length ?? 0,
        use: async a => { const r = await spied.seen[a.key].server.find(t => t.name === a.tool).handler(a.args, {}); return { refused: !!r.isError, text: r.content[0].text } },
        step: async a => {
          const hook = spied.seen[a.key].options.hooks.PreToolUse[0].hooks[0]
          const said = await hook({ hook_event_name: 'PreToolUse', tool_name: a.tool, tool_input: a.input }, 'toolu_test', { signal: new AbortController().signal })
          return said.hookSpecificOutput?.permissionDecision ?? 'runs'
        },
        options: a => { const o = spied.seen[a.key].options; return { env: o.env, settings: o.settings, settingSources: o.settingSources } },
        issued: a => spied.issued?.[a.key] ?? {},
        quiet: a => { parts.kag.sync(Date.now() + a.ms) },
        panes: () => [...parts.onPane],
      }
      process.on('message', async ({ id, op, args }) => {
        try { process.send({ id, value: await ops[op](args) }) } catch (e) { process.send({ id, failed: op + ': ' + e.stack }) }
      })
      return real(parts)
    }`),
})

export const OWNER = 'U0TESTBOT1'

export const freePort = () => new Promise<number>(ok => {
  const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address() as { port: number }; probe.close(() => ok(port)) })
})

export function paneFor(env: Record<string, string>, id: string) {
  const tmux = (...a: string[]) => execFileSync('tmux', a, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const pane = tmux('new-session', '-d', '-s', 'kage', '-n', 'threads', '-P', '-F', '#{pane_id}', 'sleep 600')
  tmux('set-option', '-p', '-t', pane, '@kage', id)
  const lists = () => spawnSync('tmux', ['list-panes', '-s', '-t', '=kage', '-F', '#{pane_id}'], { env, encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
  return { pane, panes: lists, close: () => void spawnSync('tmux', ['kill-server'], { env }) }
}

type Reply = { id: number; value?: unknown; failed?: string }

export async function wiringHub(config: object, secrets: object, seed: (home: ReturnType<typeof install>) => void = () => {}, env: (home: ReturnType<typeof install>) => Record<string, string> = () => ({})) {
  const slack = await fakeSlack(), home = install()
  home.write('config.json', { version: 1, autoUpdate: false, report: { enabled: false }, ...config })
  home.write('secrets.json', { slack: { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', app: 'xapp-FAKE-app', signing: '0123456789abcdef0123456789abcdef' }, ...secrets })
  seed(home)
  let out = '', asked = 0
  const waiting = new Map<number, (m: Reply) => void>()
  const hub = spawn(process.execPath, ['--import', PRELOAD, ROUTER], { cwd: home.home, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...home.env, KAGE_CLAUDE: '/bin/false', KAGE_SLACK_API: `${slack.url}/api`, ...env(home) } })
  const exited = new Promise(ok => hub.on('exit', ok))
  for (const stream of [hub.stdout, hub.stderr]) stream?.on('data', b => { out += b })
  hub.on('message', (m: Reply) => waiting.get(m.id)?.(m))
  const stop = async () => { try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if (!(e instanceof Error && 'code' in e && e.code === 'ESRCH')) throw e } await exited }
  const close = async () => { await stop(); slack.close(); home.remove() }
  const log = () => out
  try { await until('listening hub', 45_000, async () => out.includes('[kage] listening as '), log) } catch (e) { await close(); throw e }
  const ask = <T>(op: string, args: object = {}) => new Promise<T>((ok, fail) => { waiting.set(++asked, m => m.failed ? fail(new Error(m.failed)) : ok(m.value as T)); hub.send({ id: asked, op, args }) })
  return {
    close, log, ask, dir: home.dir, home: home.home, env: home.env,
    store: () => openStore(`${home.dir}/kage.db`),
    deliver: (c: Conversation, task: Task, lane: Lane = 'main') => ask('deliver', { c, task, lane }),
    session: (key: string) => until(`session ${key}`, 30_000, () => ask<Seen | undefined>('session', { key }), log),
  }
}

export type Seen = { tools: string[]; flags: Record<string, unknown>; ctx: { given: Record<string, unknown> } & Record<string, unknown> }
