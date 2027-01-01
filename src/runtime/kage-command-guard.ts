import { after, base, commands, executedFiles, positional, SHELLS, TOO_DEEP } from '../core/shell-words.ts'

export const AT_COMMAND = String.raw`(?:^|[;&|(\x60]|\$\(|\b(?:sh|bash|zsh|eval|exec|env|xargs|sudo|command|nohup|time)\s+(?:-\S+\s+)*)\s*(?:\w+=\S*\s+)*`
export const plainShell = (s: string) => s.replace(/\\\n/g, ' ').replace(/['"]/g, '').replace(/\s+/g, ' ').trim()
const unless = (verb: string, reads: string) => String.raw`${verb}(?!\s+(?:${reads})(?![\w-]))`
const WRITTEN_VERBS = ['tell', 'relay', 'stop', 'attach', 'call', 'reload', 'restart', 'add', 'remove', 'post', 'away', String.raw`config\s+reload`, String.raw`thread\s+(?:start|send|read|search|attach|stop)`, String.raw`start\s+[a-z0-9][\w-]*`,
  unless('trust', 'list|asks'), unless('person', 'list'), unless('schedule', 'list|view'), unless('kagelet', 'list|logs|archive|restore')].join('|')
const WRITTEN_FILES = [String.raw`(?:tell|thread-start|thread-read|relay|stop|attach|call|reload|quiet|registry|post|away|schedule)\.ts`, unless(String.raw`trust\.ts`, 'list|asks'), unless(String.raw`kagelet-act\.ts`, 'archive|restore')].join('|')
const AS_WRITTEN = new RegExp(AT_COMMAND + String.raw`(?:(?:-u|--unset)\s+\S+\s+|\w+=\S*\s+|-\S+\s+)*(?:(?:\S*\/)?(?:kage|setup\.sh)\s+(?:${WRITTEN_VERBS})|(?:\S*\/)?node\s+(?:-\S+\s+)*\S*src\/cli\/(?:${WRITTEN_FILES}))(?=$|[\s;&|)\x60])`)
const ASKS_A_YES = /(?:trust|trust\.ts)\s+(?:\S+\s+)*?add(?![\w-])/
const NAMES_KAGE = /(?<![\w-])(?:kage|setup\.sh|src\/cli)(?![\w-])/
const ONE_PLAIN_LINE = /^[^\n\r;&|()<>`$\\{}#!]*$/

type Gate = (args: string[]) => boolean
const always: Gate = () => true
const action = (args: string[]) => positional(args, ['--jq'])[0]
const only = (...writes: string[]): Gate => args => writes.includes(action(args) ?? '')
const allBut = (...reads: string[]): Gate => args => !reads.includes(action(args) ?? reads[0]!)
const setsAKey: Gate = args => args[0] === 'set' && args.length > 2
const connector: Gate = args => {
  const [verb = '', ...named] = positional(args, ['--jq'])
  return verb === 'on' || verb === 'off' || (verb === 'list' && named.length > 0)
}
const VERBS = new Map<string, Gate>([
  ...['tell', 'relay', 'stop', 'attach', 'call', 'reload', 'restart', 'add', 'remove', 'post', 'away', 'login'].map(verb => [verb, always] as const),
  ['slack', only('save')], ['connector', connector], ['config', args => args[0] === 'reload' || setsAKey(args)],
  ['thread', only('start', 'send', 'read', 'search', 'attach', 'stop')], ['start', args => action(args) !== undefined],
  ['trust', allBut('list', 'asks')], ['person', allBut('list')], ['schedule', allBut('list', 'view')], ['kagelet', allBut('list', 'logs', 'archive', 'restore')],
])
const FILES = new Map<string, Gate>([
  ...['tell', 'thread-start', 'thread-read', 'relay', 'stop', 'attach', 'call', 'reload', 'quiet', 'registry', 'post', 'away', 'schedule'].map(name => [`${name}.ts`, always] as const),
  ['trust.ts', allBut('list', 'asks')], ['kagelet-act.ts', allBut('archive', 'restore')],
  ['config.ts', args => args[0] === 'save' || args[0] === 'save-claude' || setsAKey(args)], ['connect.ts', args => action(args) !== undefined],
])
const NODE_VALUED = ['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '--conditions', '-C']
const isKage = (word: string) => word === 'kage' || word === 'setup.sh'

function asOwner(tool: string, args: string[]): boolean {
  if (SHELLS.has(tool)) {
    const [script = '', ...rest] = after(args)
    return isKage(base(script)) && asOwner('kage', rest)
  }
  if (tool === 'node') {
    const at = args.findIndex(a => /src\/cli\/[\w-]+\.ts$/.test(a)), before = args.slice(0, at)
    const onlyChecked = before.length === 1 && (before[0] === '--check' || before[0] === '-c')
    if (at < 0 || onlyChecked || positional(before, NODE_VALUED).length) return false
    return FILES.get(base(args[at]!))?.(args.slice(at + 1)) ?? false
  }
  const [verb = '', ...rest] = args
  if (!isKage(tool) || args.includes('-h') || args.includes('--help')) return false
  return VERBS.get(verb)?.(rest) ?? false
}

const HOW_TO_ASK = ' For a standing yes, post your reply with waiting, waiting_on "owner", kind and reach: the owner\'s yes saves it.'
const OWNER_ONLY_COMMAND = "The kage commands that act as the owner (thread start, thread send, thread read, thread search, thread attach, thread stop, kagelet add, start, stop, run, pause and resume, person add, person rm, config reload, config set with a value, login, slack save, connector on and off, post, away, schedule add, rm, pause, resume and tune, relay, stop, call, restart, trust add, trust revoke, and their old names) run only in the owner's own terminal. Say what you wanted done, and the owner runs it."

const SPACE_NO_SHELL_SPLITS_AT = /[^\S \t\n]/
function onePlainCommand(command: string) {
  const line = command.trim()
  if (SPACE_NO_SHELL_SPLITS_AT.test(command) || !ONE_PLAIN_LINE.test(line)) return
  const [only, ...more] = commands(line, [])
  const [first = '', ...args] = only?.argv ?? [], tool = base(first)
  return !more.length && (isKage(tool) || tool === 'node') ? { tool, args } : undefined
}

function lexedAsOwner(command: string) {
  const line = command.replace(/\bsudo\b(?:\s+-[CDghprtTuU]\s+\S+|\s+-\S+)*(?=\s)/g, '').replace(/--unset(?=[\s=])/g, '-u')
  const runs = executedFiles(line)
  return runs.some(run => 'unknown' in run && run.unknown === TOO_DEEP) && NAMES_KAGE.test(command)
    || runs.some(run => 'ran' in run && asOwner(run.ran, run.typed))
}

function refuses(command: string) {
  try {
    const alone = onePlainCommand(command)
    if (alone) return asOwner(alone.tool, alone.args)
    return AS_WRITTEN.test(plainShell(command)) || lexedAsOwner(command)
  } catch { return NAMES_KAGE.test(command) }
}

export function kageWriteRefusal(tool: string, input: Record<string, unknown>): string | undefined {
  if (tool !== 'Bash' || typeof input.command !== 'string' || !refuses(input.command)) return
  return ASKS_A_YES.test(plainShell(input.command)) ? OWNER_ONLY_COMMAND + HOW_TO_ASK : OWNER_ONLY_COMMAND
}
