import { INTERPRETERS, SHELLS, SSH_VALUED, after, base, positional, type Cmd } from './shell-words.ts'

export const SQL_TOOL = /^(psql|mysql|mariadb|sqlite3|mongo|mongosh|clickhouse-client|cqlsh|[\w-]*sql)$/
const EXEC_VALUED = ['-u', '--user', '-w', '--workdir', '-e', '--env', '--env-file', '--detach-keys', '--index', '--name', '--entrypoint', '-v', '--volume', '-p', '--publish', '-l', '--label']
const SCRIPT_FILE = /\.(py|sql|sh|js|rb)$/
const QUERY_FLAG: Record<string, string> = { mysql: 'e', mariadb: 'e', cqlsh: 'e', 'clickhouse-client': 'q' }

const redirected = (c: Cmd, token: string) => c.argv.some((a, i) => a === token && c.argv[i + 1] !== '/dev/null')
export const fedFromOutside = (c: Cmd) => c.piped || redirected(c, '<<<')

export function inherit(c: Cmd, from: Cmd | undefined): Cmd {
  if (!from) return c
  const token = ['<<<', '<'].find(t => redirected(from, t) && !c.argv.includes(t))
  return { ...c, ...from.openHeredoc && { openHeredoc: true as const }, piped: c.piped || from.piped, heredoc: c.heredoc ?? from.heredoc, argv: token ? [...c.argv, token, ''] : c.argv }
}

export function sqlValues(tool: string, args: string[]): string[] {
  const letter = QUERY_FLAG[tool] ?? 'c'
  return args.flatMap((a, i) => {
    const long = /^--(command|execute|query|eval)=(.*)$/s.exec(a)
    if (long) return [long[2]!]
    if (/^--(command|execute|query|eval)$/.test(args[i - 1] ?? '') || ['-c', '-e'].includes(args[i - 1] ?? '')) return [a]
    if (new RegExp(`^-[a-zA-Z]*${letter}$`).test(args[i - 1] ?? '')) return [a]
    const attached = new RegExp(`^-[a-zA-Z]*?${letter}=?(.*\\s.*)$`, 's').exec(a)?.[1]
    return attached ? [attached] : []
  })
}

const INLINE_OPTION: [RegExp, RegExp][] = [[/^python/, /^-[a-zA-Z]*c$/], [/^(node|bun|deno)$/, /^(-e|-p|-pe|--eval|--print)$/], [/^(ruby|perl)$/, /^-[a-zA-Z0-9]*[eE]$/]]
const VALUED_OPTION: [RegExp, RegExp][] = [[/^python/, /^-[WX]$/], [/^(node|bun|deno)$/, /^(-r|--require|--import|--loader)$/], [/^(ruby|perl)$/, /^-I$/], [/sh$/, /^-[a-zA-Z]*[oO]$/]]
const valued = (tool: string, a: string) => !!VALUED_OPTION.find(([name]) => name.test(tool))?.[1].test(a)

function scriptAt(tool: string, args: string[]): number {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-' || !args[i]!.startsWith('-')) return i
    if (valued(tool, args[i]!)) i++
  }
  return args.length
}

export function inlineCode(tool: string, args: string[]): string[] {
  const option = INLINE_OPTION.find(([name]) => name.test(tool))?.[1]
  if (!option) return []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (option.test(a)) return args[i + 1] === undefined ? [] : [args[i + 1]!]
    const attached = /^(?:-c|--eval=|--print=)(.+)$/s.exec(a)?.[1]
    if (attached && (a.startsWith('--') || /^python/.test(tool))) return [attached]
    if (a === '-' || !a.startsWith('-')) return []
    if (valued(tool, a)) i++
  }
  return []
}

export const isShellTool = (tool: string, args: string[]) => tool.endsWith('-shell') || (tool === 'odoo' && args[0] === 'shell')

export function readsCode(tool: string, args: string[]): boolean {
  const script = args[scriptAt(tool, args)], fromStdin = script === undefined || script === '-' || script === '/dev/stdin'
  if (SHELLS.has(tool)) return !args.some(a => /^-[a-z]*c[a-z]*$/.test(a)) && (fromStdin || args.some(a => /^-[a-z]*s[a-z]*$/.test(a)))
  if (INTERPRETERS.has(tool)) return fromStdin && !inlineCode(tool, args).length && !args.includes('-m')
  if (isShellTool(tool, args)) return !args.some(a => SCRIPT_FILE.test(a))
  if (!SQL_TOOL.test(tool)) return false
  if (tool === 'sqlite3' && positional(args, ['-cmd', '-separator']).length > 1) return false
  return !sqlValues(tool, args).length && !args.some(a => a === '-f' || a.startsWith('--file'))
}

export function sshCommand(args: string[]): string[] {
  const r = after(after(args, SSH_VALUED).slice(1), SSH_VALUED)
  return r[0] === '--' ? r.slice(1) : r
}

export function execCommand(tool: string, args: string[]): string[] | undefined {
  if (tool === 'kubectl' || tool === 'k') {
    const dash = args.indexOf('--')
    return dash >= 0 && args.slice(0, dash).includes('exec') ? args.slice(dash + 1) : undefined
  }
  if (!/^(docker|podman|docker-compose)$/.test(tool)) return undefined
  const [sub = '', ...more] = tool === 'docker-compose' ? ['compose', ...args] : after(args, ['-H', '--host', '--context', '-c', '--config', '-l', '--log-level'])
  const [cs = '', ...cm] = sub === 'compose' ? after(more, ['-f', '--file', '-p', '--project-name', '--env-file', '--profile', '--project-directory']) : []
  if (sub !== 'exec' && cs !== 'exec' && cs !== 'run') return undefined
  const x = after(sub === 'exec' ? more : cm, EXEC_VALUED)
  return x.length > 1 && !base(x[1]!).startsWith('-') ? x.slice(1) : undefined
}
