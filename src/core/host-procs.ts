export type Kind = 'language-server' | 'dev-server' | 'kage' | 'claude' | 'container-engine' | 'app' | 'process'
export type Label = { kind: Kind; name: string; evidence: string }
export type Proc = { pid: number; ppid: number; startedAt: string; residentBytes: number; label: Label }
export type Socket = { pid: number; local: string; remote?: string; state: 'LISTEN' | 'ESTABLISHED' }

const NAME_LIMIT = 40
const ARG_RULES: [RegExp, Kind, string][] = [
  [/\btsserver(\.js)?\b/, 'language-server', 'TypeScript server'],
  [/\btypescript-language-server\b/, 'language-server', 'TypeScript language server'],
  [/\b(based)?pyright(-langserver)?\b/, 'language-server', 'Pyright'],
  [/\brust-analyzer\b/, 'language-server', 'rust-analyzer'],
  [/\bgopls\b/, 'language-server', 'gopls'],
  [/\beslintServer\b|\bvscode-eslint-language-server\b/, 'language-server', 'ESLint server'],
  [/(^|[\s/])vite(\.js)?(\s|$)/, 'dev-server', 'Vite'],
  [/\bnext(-server|\s+dev|\s+start)\b|\/next\/dist\/server\b/, 'dev-server', 'Next.js'],
  [/\bwebpack(-dev-server|\s+serve)\b/, 'dev-server', 'webpack dev server'],
  [/\bastro\s+dev\b/, 'dev-server', 'Astro'],
  [/\bwrangler(\.js)?\s+dev\b/, 'dev-server', 'Wrangler'],
  [/\bnodemon\b/, 'dev-server', 'nodemon'],
  [/\btsx\s+watch\b/, 'dev-server', 'tsx watch'],
  [/\buvicorn\b/, 'dev-server', 'uvicorn'],
  [/\bgunicorn\b/, 'dev-server', 'gunicorn'],
  [/\bflask\s+run\b/, 'dev-server', 'Flask'],
  [/\bmanage\.py\s+runserver\b/, 'dev-server', 'Django'],
  [/\brails\s+(s|server)\b/, 'dev-server', 'Rails'],
  [/\bhugo\s+server\b/, 'dev-server', 'Hugo'],
  [/(^|[\s/])hub\.ts(\s|$)/, 'kage', 'Kage hub'],
  [/@anthropic-ai\/claude-code\b/, 'claude', 'Claude Code session'],
]
const ENGINE_COMMS: [RegExp, string][] = [
  [/^(dockerd|containerd|containerd-shim.*|docker-proxy|com\.docker\..*|Docker Desktop.*)$/, 'Docker engine'],
  [/^(podman|conmon|gvproxy|podman-machine.*)$/, 'Podman'],
  [/^(qemu-system-.*|vfkit|krunkit|limactl|colima|OrbStack.*|com\.apple\.Virtualization\.VirtualMachine)$/, 'container VM'],
]

const INTERPRETER = /^(node|nodejs|bun|deno|python[\d.]*|ruby)$/

function programHead(args: string): string {
  const t = args.trim().split(/\s+/)
  if (!INTERPRETER.test(t[0]?.split('/').pop() ?? '')) return `${t[0] ?? ''} ${t[1] ?? ''}`
  let i = 1
  for (; t[i]?.startsWith('-'); i++) if (t[i] === '-m') return `${t[i + 1] ?? ''} ${t[i + 2] ?? ''}`
  return `${t[i] ?? ''} ${t[i + 1] ?? ''}`
}

export function safeName(comm: string): string {
  if (comm.includes('://')) return 'renamed process'
  const base = comm.split('/').filter(Boolean).pop() ?? ''
  const word = base.split(/\s/)[0]!
  if (!word || /[=:@]/.test(word)) return 'renamed process'
  return word.slice(0, NAME_LIMIT)
}

const appOf = (comm: string) => /^\/(?:[^/]+\/)*?([^/]+)\.app\/Contents\//.exec(comm)?.[1]

export function labelOf(comm: string, args: string): Label {
  const base = safeName(comm)
  if (base === 'claude') return { kind: 'claude', name: 'Claude Code session', evidence: 'its process name is claude' }
  const head = programHead(args)
  for (const [re, kind, name] of ARG_RULES) if (re.test(head)) return { kind, name, evidence: `its program is ${name}` }
  const last = comm.split('/').pop() ?? ''
  for (const [re, name] of ENGINE_COMMS) if (re.test(base) || re.test(last)) return { kind: 'container-engine', name, evidence: `its process name is ${base}` }
  const app = appOf(comm)
  if (app) { const name = app.replace(/[^\w .+-]/g, '').slice(0, NAME_LIMIT); return { kind: 'app', name, evidence: `it runs from ${name}.app` } }
  return { kind: 'process', name: base, evidence: 'grouped by process name only' }
}

export function lsofSockets(text: string): Socket[] {
  const out: Socket[] = []
  let pid = 0, addr: string | undefined
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n')) addr = line.slice(1)
    else if (line.startsWith('TST=') && addr && pid) {
      const state = line.slice(4)
      if (state !== 'LISTEN' && state !== 'ESTABLISHED') continue
      const [local, remote] = addr.split('->')
      out.push({ pid, local: local!, ...remote && { remote }, state })
      addr = undefined
    }
  }
  return out
}

export const portOf = (addr: string) => Number(addr.slice(addr.lastIndexOf(':') + 1))

export function cpuSeconds(time: string): number | undefined {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(time.trim())
  if (!m) return undefined
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3]) * 60 + Number(m[4])
}

export function procStatTicks(stat: string): number | undefined {
  const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const utime = Number(rest[11]), stime = Number(rest[12])
  return Number.isFinite(utime) && Number.isFinite(stime) ? utime + stime : undefined
}
