import { after, base, executedFiles, positional, SHELLS } from '../core/shell-words.ts'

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
  ['thread', only('send', 'attach', 'stop')], ['start', args => action(args) !== undefined],
  ['trust', allBut('list', 'asks')], ['person', allBut('list')], ['schedule', allBut('list', 'view')], ['kagelet', allBut('list', 'logs', 'archive', 'restore')],
])
const FILES = new Map<string, Gate>([
  ...['tell', 'relay', 'stop', 'attach', 'call', 'reload', 'quiet', 'registry', 'post', 'away', 'schedule'].map(name => [`${name}.ts`, always] as const),
  ['trust.ts', allBut('list', 'asks')], ['kagelet-act.ts', allBut('archive', 'restore')],
  ['config.ts', args => args[0] === 'save' || args[0] === 'save-claude' || setsAKey(args)], ['connect.ts', args => action(args) !== undefined],
])
const NODE_VALUED = ['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '--conditions', '-C']
const isKage = (word: string) => word === 'kage' || word === 'setup.sh'

function asOwner(tool: string, args: string[]): { verb: string; rest: string[] } | undefined {
  if (SHELLS.has(tool)) {
    const [script = '', ...rest] = after(args)
    return isKage(base(script)) ? asOwner('kage', rest) : undefined
  }
  if (tool === 'node') {
    const at = args.findIndex(a => /src\/cli\/[\w-]+\.ts$/.test(a)), before = args.slice(0, at)
    if (at < 0 || positional(before, NODE_VALUED).length || before.some(a => a === '--check' || a === '-c')) return
    const file = base(args[at]!), rest = args.slice(at + 1)
    return FILES.get(file)?.(rest) ? { verb: file.slice(0, -3), rest } : undefined
  }
  const [verb = '', ...rest] = args
  if (!isKage(tool) || args.includes('-h') || args.includes('--help')) return
  return VERBS.get(verb)?.(rest) ? { verb, rest } : undefined
}

const HOW_TO_ASK = ' For a standing yes, post your reply with waiting, waiting_on "owner", kind and reach: the owner\'s yes saves it.'
const OWNER_ONLY_COMMAND = "The kage commands that act as the owner (thread send, thread attach, thread stop, kagelet add, start, stop, run, pause and resume, person add, person rm, config reload, config set with a value, login, slack save, connector on and off, post, away, schedule add, rm, pause, resume and tune, relay, stop, call, restart, trust add, trust revoke, and their old names) run only in the owner's own terminal. Say what you wanted done, and the owner runs it."

export function kageWriteRefusal(tool: string, input: Record<string, unknown>): string | undefined {
  if (tool !== 'Bash' || typeof input.command !== 'string') return
  const line = input.command.replace(/\bsudo\b(?:\s+-[CDghprtTuU]\s+\S+|\s+-\S+)*(?=\s)/g, '').replace(/--unset(?=[\s=])/g, '-u')
  const found = executedFiles(line).flatMap(run => 'ran' in run ? asOwner(run.ran, run.args) ?? [] : [])
  if (!found.length) return
  return found.some(c => c.verb === 'trust' && action(c.rest) === 'add') ? OWNER_ONLY_COMMAND + HOW_TO_ASK : OWNER_ONLY_COMMAND
}
