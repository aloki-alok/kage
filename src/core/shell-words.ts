import { SQL_TOOL, execCommand, fedFromOutside, inherit, inlineCode, isShellTool, readsCode, sshCommand } from './shell-stdin.ts'

export const DEPTH = 4
const FILLED = ['one value', 'shown', 'lost', 'masked'] as const
export type Filled = typeof FILLED[number]
export const mostFilled = (a?: Filled, b?: Filled) => FILLED.findLast(f => f === a || f === b)
export type Cmd = { argv: string[]; piped: boolean; heredoc?: string; bg?: true; own?: string; filled?: Filled; openHeredoc?: true }

const REDIRECTS = new Set(['>', '<', '<<', '<<<'])
const TAKES_WORD = new Set(['>', '<', '<<<'])

type Lex = { line: string; subs: string[]; out: Cmd[]; argv: string[]; w: string | undefined; piped: boolean; filled?: Filled; delims: { word: string; strip: boolean; quoted: boolean; into?: Cmd }[] }

const fill = (x: Lex, how: Filled) => { x.filled = mostFilled(x.filled, how) }
const word = (x: Lex) => { if (x.w !== undefined) x.argv.push(x.w); if (REDIRECTS.has(x.w ?? '')) fill(x, 'masked'); x.w = undefined }
function end(x: Lex, pipe: boolean, bg = false) {
  word(x)
  if (x.argv.length) {
    const c: Cmd = { argv: x.argv, piped: x.piped, ...bg && { bg: true as const }, ...x.filled && { filled: x.filled } }
    x.out.push(c)
    for (const d of x.delims) d.into ??= c
  } else if (bg && x.out.length) x.out[x.out.length - 1]!.bg = true
  x.argv = []
  x.piped = pipe
  x.filled = undefined
}
function sub(x: Lex, open: number): number {
  const { line } = x
  let depth = 0
  for (let j = open; j < line.length; j++) { if (line[j] === '(') depth++; else if (line[j] === ')' && --depth === 0) { x.subs.push(line.slice(open + 1, j)); return j } }
  x.subs.push(line.slice(open + 1))
  return line.length
}

function doubleQuoted(x: Lex, i: number): number {
  const { line } = x
  let s = ''
  for (i++; i < line.length && line[i] !== '"'; i++) {
    if (line[i] === '$') fill(x, /^\$(@|\{(!|[^}]*@))/.test(line.slice(i, i + 200)) ? 'shown' : 'one value')
    if (line[i] === '\\' && line[i + 1] === '\n') i++
    else if (line[i] === '\\' && i + 1 < line.length) s += line[++i]
    else if (line[i] === '$' && line[i + 1] === '(') { const j = sub(x, i + 1); s += line.slice(i, j + 1); i = j }
    else if (line[i] === '`') { const j = line.indexOf('`', i + 1); x.subs.push(line.slice(i + 1, j < 0 ? undefined : j)); i = j < 0 ? line.length : j; fill(x, 'lost') }
    else s += line[i]
  }
  x.w = (x.w ?? '') + s
  return i
}

function expansions(subs: string[], body: string) {
  let read = 0
  for (const m of body.matchAll(/\\.|\$\((?!\()|`([^`]*)`/gs)) {
    if (m.index < read) continue
    if (m[1] !== undefined) subs.push(m[1])
    else if (m[0] === '$(') read = sub({ line: body, subs } as Lex, m.index + 1)
  }
}

function lineEnd(line: string, from: number, joins: boolean): number {
  for (let j = from; j < line.length; j++) {
    if (line[j] === '\n') return j
    if (joins && line[j] === '\\') j++
  }
  return line.length
}

const markOpen = (c?: Cmd) => { if (c) c.openHeredoc = true }
function newline(x: Lex, i: number): number {
  const { line } = x
  let at = i + 1
  const ending = x.argv.length > 0 || x.w !== undefined
  end(x, !ending && x.piped)
  for (const d of x.delims) {
    const lines: string[] = []
    while (at < line.length) {
      const end = lineEnd(line, at, !d.quoted), l = line.slice(at, end)
      at = end + 1
      if ((d.strip ? l.replace(/^\t+/, '') : l) === d.word) break
      lines.push(l)
    }
    const body = lines.join('\n'), last = ending ? x.out.at(-1) : undefined
    if (!d.quoted) { expansions(x.subs, body); markOpen(last); markOpen(d.into) }
    if (last) last.heredoc = last.heredoc === undefined ? body : `${last.heredoc}\n${body}`
    if (d.into && d.into !== last) d.into.own = d.into.own === undefined ? body : `${d.into.own}\n${body}`
  }
  const fed = x.delims.length > 0
  x.delims.length = 0
  return fed ? at - 1 : i
}

function heredocStart(x: Lex, i: number): number {
  const { line } = x
  word(x); i += 2
  const strip = line[i] === '-'
  if (strip) i++
  while (line[i] === ' ') i++
  let d = '', quoted = false
  for (; i < line.length && !/[\s;&|<>()]/.test(line[i]!); i++) if (`'"\\`.includes(line[i]!)) quoted = true; else d += line[i]
  i--
  x.delims.push({ word: d, strip, quoted }); x.argv.push('<<')
  return i
}

export function commands(line: string, subs: string[]): Cmd[] {
  const x: Lex = { line, subs, out: [], argv: [], w: undefined, piped: false, delims: [] }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (c === "'") { const j = line.indexOf("'", i + 1); x.w = (x.w ?? '') + line.slice(i + 1, j < 0 ? undefined : j); i = j < 0 ? line.length : j }
    else if (c === '"') i = doubleQuoted(x, i)
    else if (c === '\\') { if (line[i + 1] === '\n') i++; else x.w = (x.w ?? '') + (line[++i] ?? '') }
    else if (c === '#' && x.w === undefined) { const j = line.indexOf('\n', i); i = j < 0 ? line.length : j - 1 }
    else if (c === '\n') i = newline(x, i)
    else if (c === ' ' || c === '\t') word(x)
    else if (c === '$' && line.startsWith('((', i + 1)) { fill(x, 'lost'); const j = line.indexOf('))', i); x.w = (x.w ?? '') + line.slice(i, j < 0 ? undefined : j + 2); i = j < 0 ? line.length : j + 1 }
    else if (c === '|' && line[i + 1] !== '|') { end(x, true); if (line[i + 1] === '&') i++ }
    else if (';&|()`'.includes(c) || (c === '$' && line[i + 1] === '(')) { const bg = c === '&' && line[i + 1] !== '&' && line[i + 1] !== '>' && !'<>|'.includes(line[i - 1] ?? ''); if ('$`'.includes(c) || (c === '(' && x.argv.length) || (c === '&' && line[i + 1] === '>')) fill(x, 'lost'); if (c === '$' || ((c === '&' || c === '|') && line[i + 1] === c)) i++; end(x, false, bg) }
    else if (line.startsWith('<<<', i)) { word(x); x.argv.push('<<<'); i += 2 }
    else if (c === '<' && line[i + 1] === '<') i = heredocStart(x, i)
    else if ((c === '>' || c === '<') && line[i + 1] === '&') { if (/^\d$/.test(x.w ?? '')) x.w = undefined; word(x); i++; while (/[0-9-]/.test(line[i + 1] ?? '')) i++ }
    else if (c === '>' || c === '<') {
      if (/^\d$/.test(x.w ?? '')) x.w = undefined
      word(x)
      if (line[i + 1] === c || (c === '>' && line[i + 1] === '|')) i += c === '<' ? 2 : 1
      x.argv.push(c)
    }
    else { if (c === '$') fill(x, 'shown'); x.w = (x.w ?? '') + c }
  }
  end(x, false)
  return x.out
}

export const base = (word: string) => word.slice(word.lastIndexOf('/') + 1)
const flag = (a: string) => a.startsWith('-')
function skip(args: string[], from = 0, valued: string[] = []): number {
  let i = from
  while (i < args.length && flag(args[i]!)) i += valued.includes(args[i]!) ? 2 : 1
  return i
}
export const after = (args: string[], valued: string[] = []) => args.slice(skip(args, 0, valued))
export const positional = (args: string[], valued: string[] = []) => args.filter((a, i) => !flag(a) && !valued.includes(args[i - 1] ?? ''))
const WRAPPERS: Record<string, string[]> = { env: ['-u', '-C', '-S'], nohup: [], time: [], command: [], exec: [], nice: ['-n'], busybox: [], stdbuf: [], npx: ['-p', '--package'],
  xargs: ['-n', '-I', '-P', '-L', '-s', '-d', '-E', '-a'], timeout: ['-s', '-k'], then: [], do: [], else: [], elif: [], if: [], while: [], until: [], '!': [], '{': [] }
export const SSH_VALUED = ['-i', '-p', '-l', '-o', '-F', '-J', '-L', '-R', '-D', '-b', '-c', '-E', '-e', '-m', '-O', '-Q', '-S', '-W', '-w', '-B']
export const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])
export const INTERPRETERS = new Set(['python', 'python3', 'node', 'ruby', 'perl', 'deno', 'bun'])
export function unwrap(argv: string[]): { tool: string; rest: string[]; path: string } {
  const args = argv.filter((a, i) => !REDIRECTS.has(a) && !TAKES_WORD.has(argv[i - 1] ?? ''))
  let at = 0
  while (at < args.length && /^\w+=/.test(args[at]!)) at++
  for (let t = base(args[at] ?? ''); t in WRAPPERS && !(t === 'command' && /^-[vV]$/.test(args[at + 1] ?? '')); t = base(args[at] ?? '')) {
    at = skip(args, at + 1, WRAPPERS[t])
    if (t === 'env') while (at < args.length && /^\w+=/.test(args[at]!)) at++
    if (t === 'timeout') at++
  }
  return { tool: base(args[at] ?? ''), rest: args.slice(at + 1), path: args[at] ?? '' }
}

const UNDER: Record<string, string[]> = { setsid: [], flock: ['-w', '-E', '--timeout'], parallel: ['-j', '-n', '--jobs'], ionice: ['-c', '-n', '-p'] }
const MOST_WRAPPERS = 8
const runsCode = (word: string) => SHELLS.has(word) || INTERPRETERS.has(word)
function unversioned(name: string): string {
  const bare = name.replace(/-?\d+(\.\d+)*$/, '')
  return !runsCode(name) && (runsCode(bare) || bare === 'psql') ? bare : name
}
function under({ argv }: Cmd): string[] | undefined {
  const { tool, rest } = unwrap(argv)
  if (tool in UNDER) {
    const left = rest.slice(skip(rest, 0, UNDER[tool]) + (tool === 'flock' ? 1 : 0))
    return left[0] === '-c' ? ['sh', ...left] : left.length ? left : undefined
  }
  if (unversioned(tool) !== tool) return [unversioned(tool), ...rest]
  const run = argv.findIndex(a => a === 'run' || a === 'exec')
  const at = run > 0 ? argv.findIndex((a, i) => i > run && runsCode(unversioned(base(a)))) : -1
  return at > 0 ? argv.slice(at) : undefined
}
export function readings(c: Cmd, from?: Cmd): Cmd[] | undefined {
  const fed = inherit(c, from), found = fed === c ? [c] : [c, fed]
  if (fed.own !== undefined) found.push({ ...fed, heredoc: fed.own, own: undefined })
  for (let i = 0; i < found.length; i++) {
    const next = under(found[i]!), { argv } = found[i]!
    if (!next) continue
    if (found.length >= MOST_WRAPPERS) return undefined
    const redirects = argv.flatMap((a, j) => REDIRECTS.has(a) && !next.includes(a) ? TAKES_WORD.has(a) ? [a, argv[j + 1] ?? ''] : [a] : [])
    found.push({ ...found[i]!, argv: [...next, ...redirects] })
  }
  return found
}

export function commandWords(line: string, depth = 0): string[] {
  const subs: string[] = []
  const words = commands(line, subs).flatMap(c => [...c.argv, ...c.heredoc === undefined ? [] : [c.heredoc]])
  return depth >= DEPTH ? words : [...words, ...subs.flatMap(x => [x, ...commandWords(x, depth + 1)])]
}

export const TOO_DEEP = 'a command nested too deep to read'
type Executed = { also?: true } & ({ file: string; dir: string | undefined; remote: boolean; how: 'runner' | 'command' } | { unknown: string } | { written: string; dir: string | undefined; text: string } | { ran: string; args: string[]; remote: boolean; background: boolean; typed: string[] } | { code: string } | { read: string })
type At = { remote: boolean; depth: number; dir: string | undefined; vars: Map<string, string>; fromText: boolean }

const SOURCES = new Set(['source', '.'])
const READERS = new Set(['cat', 'grep', 'rg', 'wc', 'head', 'tail', 'sort', 'uniq', 'cut', 'tr', 'jq', 'awk', 'sed', 'read', 'while', 'diff', 'base64', 'shasum', 'md5', 'xxd', 'column', 'less', 'more', 'tee', 'paste', 'comm', 'join'])
const CODE_FLAG = /^-(c|e|m|p|-eval|-print|-command)$/
const DETACHERS = new Set(['nohup', 'setsid', 'disown', 'systemd-run', 'at', 'batch'])
function detaches(argv: string[]): boolean {
  const words = argv.filter(a => !/^\w+=/.test(a)), [first = '', ...rest] = words.map(base)
  if (DETACHERS.has(first)) return true
  if (first === 'screen') return rest.some(a => /^-\w*d/.test(a))
  if (first === 'tmux') return rest.some(a => a.startsWith('new')) && rest.includes('-d')
  if (first === 'launchctl') return /^(load|bootstrap|submit|start|kickstart)$/.test(rest[0] ?? '')
  return first === 'crontab' && !rest.some(a => /^-[lr]$/.test(a)) && rest.length > 0
}
const TEXT_SOURCES = new Set(['echo', 'printf'])
const expand = (word: string, vars: Map<string, string>) => word.replace(/\$\{?(\w+)\}?/g, (m, name: string) => vars.get(name) ?? m)

export function executedFiles(line: string, remote = false, depth = 0, vars = new Map<string, string>(), from?: Cmd): Executed[] {
  if (depth >= DEPTH) return [{ unknown: TOO_DEEP }]
  const subs: string[] = []
  let dir: string | undefined, before = ''
  const found = commands(line, subs).flatMap(c => {
    const { tool, rest } = unwrap(c.argv), fromText = c.piped && TEXT_SOURCES.has(before)
    before = tool
    for (const a of tool === 'export' ? rest : tool ? [] : c.argv) { const m = /^(\w+)=(.*)$/s.exec(a); if (m) vars.set(m[1]!, expand(m[2]!, vars)) }
    if (tool === 'cd') { dir = expand(positional(rest)[0] ?? '', vars) || undefined; return [] }
    const out = c.argv.indexOf('>'), target = out >= 0 ? c.argv[out + 1] : tool === 'tee' ? positional(rest)[0] : undefined
    const at = { remote, depth, dir, vars, fromText }
    if (c.heredoc !== undefined && target) return [{ written: expand(target, vars), dir, text: c.heredoc }, ...alsoBy(c, at, from)]
    return [...typedBy(c, at, inherit(c, from)), ...alsoBy(c, at, from)]
  })
  const readIn = (x: string): Executed[] => { const f = /^\s*(?:cat\s+|<\s*)([^\s;&|]+)\s*$/.exec(x)?.[1]; if (!f) return []; const e = expand(f, vars); return [/[$`*?]/.test(e) ? { unknown: 'a file named by a variable' } : { file: e, dir, remote, how: 'runner' }] }
  return [...found, ...subs.filter(x => !x.startsWith('(')).flatMap(x => [...readIn(x), ...executedFiles(x, remote, depth + 1, vars)])]
}

function typedBy(c: Cmd, at: At, fed: Cmd): Executed[] {
  const { tool, rest } = unwrap(c.argv)
  const nests = tool === 'ssh' || tool === 'eval' || (SHELLS.has(tool) && (c.heredoc !== undefined || rest.some(a => /^-[a-z]*c[a-z]*$/.test(a))))
  return [{ ran: tool, args: nests ? [] : [...rest, ...c.heredoc === undefined ? [] : [c.heredoc]], remote: at.remote, background: !!c.bg || detaches(c.argv), typed: rest }, ...filesBy(c, at, fed)]
}

function alsoBy(c: Cmd, at: At, from: Cmd | undefined): Executed[] {
  const all = readings(c, from)
  if (!all) return [{ unknown: TOO_DEEP }]
  return all.flatMap((r, i) => [...i ? typedBy(r, at, r) : [], ...unseenBy(r, at.fromText), ...typedIn(r), ...insideExec(r, at)]).map(e => ({ ...e, also: true as const }))
}

function unseenBy(c: Cmd, fromText: boolean): Executed[] {
  const { tool, rest } = unwrap(c.argv)
  const code = SHELLS.has(tool) || INTERPRETERS.has(tool) || isShellTool(tool, rest) || (SQL_TOOL.test(tool) && !fromText)
  const unseen = c.heredoc === undefined && fedFromOutside(c) && (tool === 'ssh' ? !sshCommand(rest).length : code && readsCode(tool, rest))
  return unseen && !c.argv.some(a => base(a) === 'xargs') ? [{ unknown: 'code piped into a runner' }] : []
}

function typedIn({ argv, heredoc }: Cmd): Executed[] {
  const { tool, rest } = unwrap(argv), fed = heredoc !== undefined && readsCode(tool, rest) ? [heredoc] : []
  if (INTERPRETERS.has(tool) || isShellTool(tool, rest)) return [...inlineCode(tool, rest), ...fed].map(code => ({ code }))
  const bare = tool === 'ssh' && !sshCommand(rest).length
  return (bare ? heredoc === undefined ? [] : [heredoc] : SHELLS.has(tool) || SQL_TOOL.test(tool) ? fed : []).map(read => ({ read }))
}

function filesBy(c: Cmd, at: At, from: Cmd): Executed[] {
  const { argv, heredoc, piped } = c
  const file = (word: string, how: 'runner' | 'command' = 'runner'): Executed => { const e = expand(word, at.vars); return /[$`*?]/.test(e) ? { unknown: 'a script named by a variable or a command' } : { file: e, dir: at.dir, remote: at.remote, how } }
  const nested = (text: string, remote = at.remote, into?: Cmd) => executedFiles(text, remote, at.depth + 1, at.vars, into)
  const { tool, rest, path } = unwrap(argv)
  const fed = READERS.has(tool) ? [] : argv.flatMap((a, i) => (argv[i - 1] === '<' || argv[i - 1] === '<<<') && a ? [file(a)] : [])
  const runner = SHELLS.has(tool) || INTERPRETERS.has(tool) || SQL_TOOL.test(tool) || tool.endsWith('-shell') || tool === 'ssh'
  if (runner && argv.some(a => base(a) === 'xargs')) return [...fed, { unknown: 'arguments read at run time by xargs' }]
  if (runner && tool !== 'ssh' && piped && !at.fromText && !rest.some(a => CODE_FLAG.test(a)) && !positional(rest).length) fed.push({ unknown: 'code piped into a runner' })
  if (tool === 'ssh') {
    let r = after(after(rest, SSH_VALUED).slice(1), SSH_VALUED)
    if (r[0] === '--') r = r.slice(1)
    const fedRemote: Executed[] = heredoc !== undefined && r.length && !SHELLS.has(base(r[0]!)) ? [{ ran: unwrap(r).tool, args: [heredoc], remote: true, background: false, typed: [] }] : []
    return [...fed, ...fedRemote, ...r.length ? nested(r.join(' '), true, from) : [], ...heredoc === undefined ? [] : nested(heredoc, true)]
  }
  if (tool === 'eval') return [...fed, ...nested(rest.join(' '), at.remote, from)]
  if (SOURCES.has(tool)) return [...fed, ...rest.slice(0, 1).map(f => file(f))]
  if (SHELLS.has(tool)) {
    const i = rest.findIndex(a => /^-[a-z]*c[a-z]*$/.test(a))
    if (i >= 0) return [...fed, ...rest[i + 1] ? nested(rest[i + 1]!, at.remote, from) : []]
    return [...fed, ...positional(rest).slice(0, 1).map(f => file(f)), ...heredoc === undefined ? [] : nested(heredoc)]
  }
  if (INTERPRETERS.has(tool) || tool.endsWith('-shell')) return rest.some(a => CODE_FLAG.test(a)) ? fed : [...fed, ...positional(rest).slice(0, 1).map(f => file(f))]
  if (SQL_TOOL.test(tool)) return [...fed, ...rest.flatMap((a, i) => /^(-f|--file)$/.test(rest[i - 1] ?? '') ? [file(a)] : a.startsWith('--file=') ? [file(a.slice(7))] : [])]
  if (/^(docker|podman|kubectl)$/.test(tool) && rest.includes('exec') && rest.some(a => /\.(py|sh|sql|js|rb)$/.test(a))) return [...fed, { unknown: 'a script inside a container' }]
  return path.includes('/') ? [...fed, file(path, 'command')] : fed
}

function insideExec(c: Cmd, at: At): Executed[] {
  const { tool, rest } = unwrap(c.argv), words = execCommand(tool, rest)
  if (!words || at.depth >= DEPTH) return []
  const inner = inherit({ argv: words, piped: false }, c), deeper = { ...at, depth: at.depth + 1 }
  return [...filesBy(inner, deeper, inner), ...unseenBy(inner, at.fromText), ...typedIn(inner)].filter(e => 'code' in e || 'read' in e || ('unknown' in e && e.unknown === 'code piped into a runner'))
}
