import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, posix, resolve } from 'node:path'
import { SecretsFile } from '../core/config.ts'
import { MAY_MATCH_PARENT, onlyLists } from '../core/list-command.ts'
import { secretCommands } from '../core/secret-commands.ts'
import { agentToolRefusal, guestToolRefusal, mcpToolRefusal, SECRET_DIRS, SECRET_FILE, SECRET_GLOB, privateToolRefusal, slackSendRefusal, voiceToolRefusal } from '../core/guards.ts'
import { phonesMayBeReachable } from './phone-store.ts'

const CONFIG_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Bash'])
const CONFIG_WRITES = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
const NOT_PATHS = new Set(['content', 'old_string', 'new_string', 'new_source', 'description', 'edits'])
const TOKEN_FILE = /^(?:secrets\.json|oauth-apps\.json|owner\.key[\w.-]*|env[\w.-]*|session\.env[\w.-]*|waha)$/
const OPEN_INSIDE = /^(?:files|memory)\//, OPEN_FOLDER = /^(?:files|memory)$/
const TOKEN_NAME = /\b(?:secrets\.json|oauth-apps\.json|owner\.key|session\.env)\b/
const OPEN_FOLDER_USE = `You may read Kage's memory and files folders, but this command is closed, because a shell that starts there can reach Kage's token files. Use Read, Grep or Glob, or ls, cat, grep and head with full paths, with no cd, variable or script.`
const PHONE_FILE = /^phones\.[\w.]*$/
const SIGNING_FILE = /^screen(?:\/signing|\/?$)/ 
export function configRefusal(tool: string, input: Record<string, unknown>, sender: string | undefined, envFile: string, home = process.env.HOME ?? '', cwd = home): string | undefined {
  if (!CONFIG_TOOLS.has(tool)) return
  const dir = dirname(envFile)
  const forms = [...new Set([dir, realish(dir), dir.startsWith(`${home}/`) ? dir.slice(home.length + 1) : ''])].filter(Boolean)
  const said = Object.entries(input).filter(([k, v]) => !NOT_PATHS.has(k) && typeof v === 'string').map(([k, v]) => [k, (v as string).replace(/(^|[\s'"=:])~(?=\/)/g, `$1${home}`).replace(/\$\{?HOME\}?/g, home)] as const)
  const linked = (w: string) => { const full = resolve(cwd, w), real = realish(full); return real === full ? [] : [real] }
  const words = said.flatMap(([k, v]) => { const parts = v.split(/[\s'"=:;&|<>()]+/).filter(Boolean); return [...parts, ...tool === 'Bash' ? [...new Set(parts)].flatMap(linked) : k === 'pattern' ? [] : linked(v)] }).filter(Boolean).map(w => posix.normalize(w).replace(/\/$/, ''))
  const inside = (w: string) => { const low = w.toLowerCase(), f = forms.map(f => f.toLowerCase()).find(f => low === f || low.startsWith(`${f}/`)); return f === undefined ? undefined : low.slice(f.length + 1) }
  const at = words.map(inside).filter((x): x is string => x !== undefined)
  const command = tool === 'Bash' ? String(input.command ?? '') : ''
  const strays = tool === 'Bash' && (words.some(w => w === '..' || w.startsWith('../') || w.startsWith('/../')) || TOKEN_NAME.test(command))
  const mayNameFolder = tool !== 'Bash' || sender !== 'owner' || at.some(r => OPEN_FOLDER.test(r)) && onlyLists(command)
  const beyond = (r: string) => strays || MAY_MATCH_PARENT.test(r) || !(OPEN_INSIDE.test(r) || OPEN_FOLDER.test(r) && mayNameFolder)
  if (sender === 'owner') {
    const first = (r: string) => r.split('/')[0]!
    const closed = `Kage's token files (secrets.json and the env files) are closed to every session, the owner's too. Kage's own tools post as Kage, so no session needs a token. Use the reply or message_people tool.`
    if (tool === 'Bash') return !at.some(beyond) ? undefined : !strays && at.every(r => !MAY_MATCH_PARENT.test(r) && (OPEN_INSIDE.test(r) || OPEN_FOLDER.test(r))) ? OPEN_FOLDER_USE : closed
    if (CONFIG_WRITES.has(tool)) return at.some(r => first(r) === 'config.json' || PHONE_FILE.test(first(r)) || TOKEN_FILE.test(first(r)) || SIGNING_FILE.test(r)) ? CLOSED_WRITE : undefined
    return at.some(r => r === '' || r === '.' || /[*?[{]/.test(r) || TOKEN_FILE.test(first(r)) || SIGNING_FILE.test(r)) ? closed : undefined
  }
  if (!at.some(beyond)) return
  return `Kage's config folder holds its tokens, and this task did not come from the owner. Reply that this needs the owner, and stop.`
}
const AT_COMMAND = String.raw`(?:^|[;&|(\x60]|\$\(|\b(?:sh|bash|zsh|eval|exec|env|xargs|sudo|command|nohup|time)\s+(?:-\S+\s+)*)\s*(?:\w+=\S*\s+)*`
const SECRET_HELPER = new RegExp(AT_COMMAND + String.raw`(?:security\s+(?:-\S+\s+)*(?:find-(?:generic|internet)-password|dump-keychain)|op\s+(?:--?[\w-]+(?:[= ]\S+)?\s+)*(?:read|inject|run|item|document)|(?:go)?pass\s+(?:-\S+\s+)*(?:show|otp|\S+\/)|lpass\s+show|secret-tool\s+lookup|bw\s+get)\b`)
const plainShell = (s: string) => s.replace(/\\\n/g, ' ').replace(/['"]/g, '').replace(/\s+/g, ' ').trim()
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const asCommand = (c: string) => new RegExp(String.raw`(?:^|[\s;&|(\x60])${escaped(c)}(?=$|[\s;&|)\x60])`)
const allBut = (verb: string, reads: string) => String.raw`${verb}(?!\s+(?:${reads})(?![\w-]))`
const OWNER_VERBS = ['tell', 'relay', 'stop', 'attach', 'call', 'reload', 'restart', 'add', 'remove', 'post', 'away', String.raw`config\s+reload`, String.raw`thread\s+(?:send|attach|stop)`, String.raw`start\s+[a-z0-9][\w-]*`,
  allBut('trust', 'list|asks'), allBut('person', 'list'), allBut('schedule', 'list|view'), allBut('kagelet', 'list|logs|archive|restore')].join('|')
const OWNER_FILES = [String.raw`(?:tell|relay|stop|attach|call|reload|quiet|registry|post|away|schedule)\.ts`, allBut(String.raw`trust\.ts`, 'list|asks'), allBut(String.raw`kagelet-act\.ts`, 'archive|restore')].join('|')
const OWNER_WRITE_COMMAND = new RegExp(AT_COMMAND + String.raw`(?:(?:-u|--unset)\s+\S+\s+|\w+=\S*\s+|-\S+\s+)*(?:(?:\S*\/)?(?:kage|setup\.sh)\s+(?:${OWNER_VERBS})|(?:\S*\/)?node\s+(?:-\S+\s+)*\S*src\/cli\/(?:${OWNER_FILES}))(?=$|[\s;&|)\x60])`)
const ASKS_A_YES = /(?:trust|trust\.ts)\s+(?:\S+\s+)*?add(?![\w-])/
const HOW_TO_ASK = ' For a standing yes, post your reply with waiting, waiting_on "owner", kind and reach: the owner\'s yes saves it.'
const OWNER_ONLY_COMMAND = "The kage commands that act as the owner (thread send, thread attach, thread stop, kagelet add, start, stop, run, pause and resume, person add, person rm, config reload, post, away, schedule add, rm, pause, resume and tune, relay, stop, call, restart, trust add, trust revoke, and their old names) run only in the owner's own terminal. Say what you wanted done, and the owner runs it."
function kageWriteRefusal(tool: string, input: Record<string, unknown>) {
  if (tool !== 'Bash' || typeof input.command !== 'string') return
  const said = plainShell(input.command)
  if (OWNER_WRITE_COMMAND.test(said)) return ASKS_A_YES.test(said) ? OWNER_ONLY_COMMAND + HOW_TO_ASK : OWNER_ONLY_COMMAND
}
const INSTALLED_CORE = /(?:~|\$\{?HOME\}?|\/(?:Users|home)\/[^/\n]+)\/Library\/Application Support\/Kage(?![\w-])/i
const CORE_CLOSED = `The installed copy of Kage, in Application Support, is closed to every session, the owner's too: it is the code Kage runs. Only the Mac app changes it.`
function coreRefusal(tool: string, input: Record<string, unknown>): string | undefined {
  const said = tool === 'Bash' ? String(input.command ?? '').replace(/['"\\]/g, '') : CONFIG_WRITES.has(tool) ? String(input.file_path ?? input.notebook_path ?? '') : ''
  return INSTALLED_CORE.test(said) ? CORE_CLOSED : undefined
}
function secretCommandRefusal(tool: string, input: Record<string, unknown>, envFile: string): string | undefined {
  if (tool !== 'Bash' || typeof input.command !== 'string') return
  let commands: string[]
  try { commands = secretCommands(SecretsFile.parse(JSON.parse(readFileSync(join(dirname(envFile), 'secrets.json'), 'utf8')))).flatMap(c => [plainShell(c.command), plainShell(c.command).replace(/^\S*\//, '')]) } catch { return }
  const asked = plainShell(input.command)
  if (!commands.length || !(SECRET_HELPER.test(asked) || commands.some(c => asCommand(c).test(asked)))) return
  return `Kage's tokens come from commands in secrets.json, so no session may run one, or another secret helper (op read, security find-*, pass show). Kage's own tools post as Kage, so no session needs a token.`
}
const CONFIG_NAMES = ['session.env', 'telemetry-id', 'kagelets', 'job-state', 'config.json*', 'crons-import.json*', 'waha', 'screen', 'threads.json*', 'afk.json*', 'github-threads.json*', 'mail-threads.json*',
  'app.sock', 'app.sock.taking', 'app.build', 'app.port', 'app.log', 'kage.db*', 'hub.lock', 'hub.log*', 'router.sock', 'ssm.sock', 'keys.sock', '.archive', 'updated-from', 'browser-seen', 'wa-notes', 'retro-sent', 'dream-sent', 'daily-sent', 'crash-dm-at',
  'config-unknown-told', 'phones.json*', 'phones.on*', 'boots', 'held', 'sender', 'ledgers', 'last-seen', 'claude-token-saved*']
const appCore = (codeDir: string) => {
  const home = /^(.*\/Application Support\/Kage)\/versions\/[^/]+$/.exec(realish(codeDir))?.[1]
  return home ? [home] : []
}
function othersClosed(dirs: string[], { folders = [], session, past = [], project }: Own & { project?: string | undefined }) {
  const chats = project ? [...new Set([project, realish(project)])] : [], ids = [...session ? [session] : [], ...past]
  return {
    closed: [...dirs.map(d => `${d}/files`), ...chats],
    open: [...dirs.flatMap(d => [...folders, 'shots'].map(f => `${d}/files/${f}`)), ...chats.flatMap(c => ids.flatMap(id => [`${c}/${id}`, `${c}/${id}.jsonl`]))],
  }
}
export function protectConfig(envFile: string, codeDir: string, home = process.env.HOME ?? '', sandbox: boolean | 'kagelet' = false, mine?: Own & { project?: string | undefined }) {
  const dirs = [...new Set([dirname(envFile), realish(dirname(envFile))])]
  const tokens = dirs.flatMap(d => [`${d}/secrets.json*`, `${d}/oauth-apps.json*`, `${d}/owner.key*`, `${d}/env*`, `${d}/session.env*`, `${d}/waha/.env*`])
  const kept = new Set(['files', 'memory'])
  const folder = dirs.flatMap(d => [...new Set([...CONFIG_NAMES,
    ...(() => { try { return readdirSync(d) } catch { return [] } })().filter(n => !kept.has(n))])].map(n => `${d}/${n}`))
  const deny = (f: string) => [`Edit(/${f})`]
  const logins = [`${home}/Library/LaunchAgents`, `${home}/.config/systemd`]
  const core = appCore(codeDir)
  const permissions = { deny: [...core.flatMap(d => deny(`${d}/**`)), ...dirs.flatMap(d => [`Read(/${d}/secrets.json)`, `Read(/${d}/oauth-apps.json)`, `Read(/${d}/owner.key)`, `Read(/${d}/env*)`, `Read(/${d}/session.env)`, `Read(/${d}/waha/.env)`, ...['secrets.json', 'oauth-apps.json', 'owner.key', 'env*', 'config.json', 'session.env', 'waha/.env', 'phones.json*', 'phones.on*'].flatMap(f => deny(`${d}/${f}`))]),
    ...sandbox === 'kagelet' ? [...new Set([codeDir, realish(codeDir), ...logins])].flatMap(d => deny(`${d}/**`)) : []] }
  if (!sandbox) return { permissions }
  const shut = mine ? othersClosed(dirs, mine) : { open: [], closed: [] }
  return {
    permissions,
    sandbox: {
      enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false,
      network: { allowedDomains: ['*'], allowLocalBinding: !dirs.some(phonesMayBeReachable), allowAllUnixSockets: sandbox !== 'kagelet',
        ...sandbox === 'kagelet' && { allowUnixSockets: [process.env.GNUPGHOME ?? `${home}/.gnupg`, process.env.SSH_AUTH_SOCK].filter((s): s is string => !!s) } },
      filesystem: {
        allowWrite: ['/'], allowRead: [...sandbox === 'kagelet' ? [] : [`${home}/.ssh`, `${home}/.aws`], ...shut.open], denyRead: [...tokens, ...shut.closed],
        denyWrite: [...new Set([...tokens, ...folder, ...[codeDir, realish(codeDir)], ...core, ...logins])],
      },
    },
  }
}
export function certFileEnv(platform = process.platform, env: NodeJS.ProcessEnv = process.env, exists = existsSync): Record<string, string> {
  const file = '/etc/ssl/cert.pem'
  return platform === 'darwin' && !env.SSL_CERT_FILE && exists(file) ? { SSL_CERT_FILE: file } : {}
}
const CLOSED_WRITE = `Settings and token files are closed to every session: only the owner's own terminal changes them (kage config set). Say what you wanted changed, and the owner runs it.`
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob'])
export function ownerMemoryRefusal(
  tool: string, input: { file_path?: string; notebook_path?: string; path?: string; pattern?: string }, ownerMemory: string, sender?: string,
  home = process.env.HOME ?? '', cwd = process.cwd(), side = false,
): string | undefined {
  const write = WRITE_TOOLS.has(tool)
  const read = READ_TOOLS.has(tool) && sender !== 'owner'
  if (!write && !read) return
  const dir = realish(ownerMemory).toLowerCase()
  const tilde = (p: string) => p.replace(/^~(?=\/|$)/, home)
  const raw = tool === 'Glob' ? resolve(tilde(input.path ?? cwd), tilde((input.pattern ?? '').split(/[*?[{]/)[0]!))
    : input.file_path ?? input.notebook_path ?? input.path ?? (read && tool !== 'Read' ? cwd : undefined)
  if (!raw) return
  const real = realish(raw.replace(/^~(?=\/)/, home)).replace(/\/$/, '')
  const file = real.toLowerCase()
  if (read && tool !== 'Read' && dir.startsWith(`${file}/`)) return `This search would reach the owner's memory. Search a folder outside it, with its path.`
  if (file !== dir && !file.startsWith(`${dir}/`)) return
  const name = file.slice(dir.length + 1)
  if (/^user_[\w-]+\.md$/.test(name) || (write && name === 'memory.md' && tool !== 'Write')) return
  if (sender === 'owner' && !side && (tool === 'Edit' || tool === 'MultiEdit' || tool === 'Write') && existsSync(real)) return
  const refusal = `The owner's memory gives you only people notes (user_<name>.md). Save your own lessons in your own memory folder.`
  return sender === 'owner' && !side && tool === 'Write' ? `${refusal} A new note that is not about a person belongs in Kage's memory.` : refusal
}

function realish(p: string): string {
  const rest: string[] = []
  for (let cur = resolve(p); ; cur = dirname(cur)) {
    try { return join(realpathSync(cur), ...rest) } catch {}
    if (dirname(cur) === cur) return resolve(p)
    rest.unshift(basename(cur))
  }
}
const DREAM_REFUSAL = 'A new lesson goes through dream_lessons, which checks it against the threads first. Here you only tidy notes that exist, with the Write and Edit tools.'
export function dreamNoteRefusal(tool: string, input: { file_path?: string; notebook_path?: string; command?: string }, ownMemory: string, home = process.env.HOME ?? ''): string | undefined {
  const dir = realish(ownMemory)
  if (tool === 'Bash') {
    const command = String(input.command ?? '')
    const names = [ownMemory, dir, ...home && dir.startsWith(`${realish(home)}/`) ? [`~${dir.slice(realish(home).length)}`, `$HOME${dir.slice(realish(home).length)}`] : []]
    return names.some(n => command.includes(n)) ? DREAM_REFUSAL : undefined
  }
  const raw = WRITE_TOOLS.has(tool) ? input.file_path ?? input.notebook_path : undefined
  if (!raw) return
  const file = realish(raw)
  if (!file.startsWith(`${dir}/`) || existsSync(file)) return
  const name = file.slice(dir.length + 1)
  if (name === 'MEMORY.md' || name === '.dream-ledger.tsv' || name.startsWith('.archive/')) return
  return DREAM_REFUSAL
}
export function agentReadRefusal(tool: string, input: { file_path?: string; path?: string; pattern?: string }, sender: string | undefined, home = process.env.HOME ?? ''): string | undefined {
  const target = sender !== 'agent' ? undefined : tool === 'Read' ? input.file_path : tool === 'Grep' || tool === 'Glob' ? (input.path ?? home) : undefined
  if (!target) return undefined
  const base = realish(home), full = realish(resolve(home, target)), glob = tool === 'Glob' ? String(input.pattern ?? '') : ''
  const secret = SECRET_DIRS.some(d => { const dir = join(base, d); return full === dir || full.startsWith(dir + '/') || (full === base && glob.includes(d)) })
    || SECRET_FILE.test(full) || SECRET_GLOB.test(glob)
  return secret ? `${target} may hold secrets, and an agent's task does not read them.` : undefined
}
const KEY_DIRS = ['.ssh', '.aws', '.gnupg']
const KEY_INSIDE = /(^|[/{,])\.(ssh|aws|gnupg)(\/|$)/i
const NO_SECRET = /(^|\/)(config|known_hosts|[^/]+\.pub)$|\/config\.d\//i
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const WILD = /[*?[{]/
const WITH_KEY = /^(\s*(?:cd\s+[^\s'"\\$`;&|<>()]+\s*(?:&&|;)\s*)?(?:GIT_SSH_COMMAND=['"])?(?:ssh|scp|sftp|ssh-add)(?=\s)[^|;&\n$`()<>'"\\]*?)\s-i\s*(?:"[^"$`\\]*"|'[^']*'|[^\s'"$`()<>;&|\\]+)/
export type Own = { folders?: readonly string[]; session?: string; past?: readonly string[] }
type Place = Own & { filesDir: string; home?: string; cwd?: string }

const segments = (p: string) => p.toLowerCase().split('/').filter(Boolean)
const asRule = (glob: string) => new RegExp(`^${glob.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\{([^}]*)\}/g, (_, any: string) => `(?:${any.replaceAll(',', '|')})`)}$`)
const fits = (glob: string, name: string) => { if (!WILD.test(glob)) return glob === name; if (name.startsWith('.') && /^[*?]/.test(glob)) return false; try { return asRule(glob).test(name) } catch { return false } }

function inside(path: string, root: string, home: string): string[] | undefined {
  const asked = segments(path), at = segments(root), from = segments(home).length
  for (const [i, name] of at.entries()) {
    if (asked[i] === undefined) return undefined
    if (asked[i] === '**') return i > from ? [] : undefined
    if (!fits(asked[i], name)) return undefined
  }
  return asked.slice(at.length)
}

function othersChat([, name]: string[], o: Own): boolean {
  if (!name) return true
  const id = name.replace(/\.jsonl$/, '')
  return WILD.test(name) || SESSION_ID.test(id) && id !== o.session && !o.past?.includes(id)
}

function isPrivate(full: string, home: string, o: Place, writes: boolean): boolean {
  const under = (root: string) => inside(full, root, home)
  if (KEY_DIRS.some(d => under(join(home, d)))) return writes || !NO_SECRET.test(full)
  const saved = under(realish(o.filesDir)), chats = under(join(home, '.claude/projects'))
  if (saved) return ![...o.folders ?? [], 'shots'].some(f => f.toLowerCase() === saved[0])
  return chats ? othersChat(chats, o) : full.toLowerCase() === join(home, '.claude').toLowerCase()
}

const takesAllHidden = (command: string) => /(?:^|[\s<])\.\*(?=\s|$|[;&|()<>])/.test(command.replace(/"[^"]*"|'[^']*'/g, '""'))
function namesPath(word: string, cwd: string): boolean {
  if (!word || word.startsWith('/') || KEY_INSIDE.test(word)) return !!word
  if (word.startsWith('.*')) return /^\.\*\/(id|\*)/.test(word)
  return word.includes('/') || word.startsWith('*') || WILD.test(word) && KEY_DIRS.some(d => fits(word.toLowerCase(), d)) || existsSync(resolve(cwd, word))
}
const wordsIn = (command: string) => [...new Set(command.replace(WITH_KEY, '$1').split(/[\s'"=:;&|<>()@`]+|,(?![^{}\s]*\})/).map(w => w.replace(/^-\w(?=\/)/, '')))]

export function privateReadRefusal(tool: string, input: Record<string, unknown>, sender: string | undefined, o: Place): string | undefined {
  if (sender === 'owner' || !CONFIG_TOOLS.has(tool)) return undefined
  const home = o.home ?? process.env.HOME ?? '', base = realish(home), cwd = o.cwd ?? home, writes = CONFIG_WRITES.has(tool)
  const text = (v: unknown) => typeof v === 'string' ? v.replace(/(?<![\w./~])~(?=\/|$)|(?<=\s-\w)~(?=\/)/g, home).replace(/\$\{?HOME\}?/g, home) : ''
  const at = text(input.file_path ?? input.notebook_path ?? input.path), searches = READ_TOOLS.has(tool) && tool !== 'Read'
  const asked = tool === 'Bash' ? wordsIn(text(input.command)).filter(w => namesPath(w, cwd)) : [at || (searches ? cwd : ''), ...tool === 'Glob' ? [resolve(cwd, at, text(input.pattern))] : []].filter(Boolean)
  const upward = (p: string) => !p.startsWith('/') && p.includes('/') && KEY_INSIDE.test(p) && !NO_SECRET.test(p)
  const above = (p: string) => searches && realish(resolve(cwd, p)).toLowerCase() === join(base, '.config').toLowerCase()
  const hidden = tool === 'Bash' && realish(cwd) === base && takesAllHidden(text(input.command)) ? '.*' : undefined
  const hit = hidden ?? asked.find(p => upward(p) || above(p) || isPrivate(realish(resolve(cwd, p)), base, o, writes)) ?? [input.pattern].map(text).find(p => tool === 'Glob' && KEY_INSIDE.test(p))
  return hit ? `${hit} is private to the owner, and this task did not come from the owner. Do the task without it, or reply that this part needs the owner.` : undefined
}

export function toolRefusal(tool: string, input: Record<string, unknown>, sender: string | undefined, o: { ownerMemory: string; envFile: string; sharedTools?: readonly string[]; side?: boolean; cwd?: string ; home?: string } & Own): string | undefined {
  return guestToolRefusal(tool, sender) ?? agentToolRefusal(tool, sender) ?? agentReadRefusal(tool, input as { file_path?: string }, sender) ?? privateToolRefusal(tool, sender) ?? voiceToolRefusal(tool, sender) ?? mcpToolRefusal(tool, sender, o.sharedTools) ?? slackSendRefusal(tool)
    ?? ownerMemoryRefusal(tool, input as { file_path?: string }, o.ownerMemory, sender, undefined, undefined, o.side) ?? kageWriteRefusal(tool, input) ?? coreRefusal(tool, input) ?? secretCommandRefusal(tool, input, o.envFile) ?? configRefusal(tool, input, sender, o.envFile, undefined, o.cwd) ?? privateReadRefusal(tool, input, sender, { ...o, filesDir: join(dirname(o.envFile), 'files') })
}
