import { after, base, unwrap, type Cmd } from './shell-words.ts'

type Reads = (args: string[]) => boolean

const TRUSTED_PATH = /^((\/usr)?\/s?bin\/)?[\w-]+$/
const PLAIN_VALUE = /^[\w.,:/~-]+$/
const LOCAL_FILE = /^[\w-]+(\.[\w-]+)*$|^[./~][\w./~-]*$|^[\w-]+\/[\w./-]+\.ya?ml$/
const BRACES = /\{.*(,|\.\.).*\}/s
const XARGS_WORD = /^(xargs|-[0rt]+|-[nPL]?\d*|-I|(-I)?(\{\}|%))$/

const always: Reads = () => true
const without = (changes: RegExp): Reads => args => !args.some(a => changes.test(a))
const each = (allowed: RegExp): Reads => args => args.every(a => allowed.test(a))
const line = (allowed: RegExp): Reads => args => allowed.test(args.join(' '))

const CONTAINER_READ = /^(ps|logs|inspect|stats|images|top|port|version|info)$/
const containerReads: Reads = ([sub = '', ...rest]) => {
  if (sub === 'compose') return composeReads(rest)
  if (/^(container|image|volume|network)$/.test(sub)) return /^(ls|inspect|logs|top|stats)$/.test(rest[0] ?? '')
  return CONTAINER_READ.test(sub)
}
const COMPOSE_VALUED = ['-f', '--file', '-p', '--project-name', '--project-directory']
const composeReads: Reads = args => {
  const verb = after(args, COMPOSE_VALUED), before = args.slice(0, args.length - verb.length)
  return before.every((a, i) => i % 2 ? LOCAL_FILE.test(a) : COMPOSE_VALUED.includes(a)) && /^(ps|logs|top|images|ls)$/.test(verb[0] ?? '')
}
const serviceReads: Reads = args => {
  const verb = after(args), before = args.slice(0, args.length - verb.length)
  return before.every(a => /^(--no-pager|--all|-a|-l|--full|--user|--(type|state)=[\w,-]+)$/.test(a)) && /^(status|show|cat|list-[a-z-]+|is-[a-z-]+)$/.test(verb[0] ?? '')
}

function gitReads(args: string[]): boolean {
  let at = 0
  while (args[at]?.startsWith('-')) {
    if (args[at] === '--no-pager') at++
    else if (args[at] === '-C' || (args[at] === '-c' && args[at + 1]?.startsWith('safe.directory='))) at += 2
    else return false
  }
  const [sub = '', ...rest] = args.slice(at)
  if (sub === 'remote') return rest.join(' ') === '-v'
  if (sub === 'branch') return rest.every(a => /^(-a|-r|-v|-vv|--show-current)$/.test(a))
  return /^(log|show|rev-parse|rev-list|blame|ls-tree|shortlog)$/.test(sub) && !rest.some(a => /^--(o(?!neline$)|ext|textc|show-s|he)/.test(a))
}

const ANY_WORDS = new Map<string, Reads>([
  ...['cat', 'tail', 'head', 'grep', 'egrep', 'fgrep', 'zgrep', 'zcat', 'ls', 'du', 'df', 'ps', 'stat', 'wc', 'readlink', 'realpath', 'id', 'whoami', 'uptime', 'free', 'md5sum', 'sha256sum', 'netstat'].map(tool => [tool, always] as const),
  ['docker', containerReads], ['docker-compose', composeReads], ['systemctl', serviceReads],
])
const SEEN_WORDS = new Map<string, Reads>([
  ['git', gitReads],
  ['journalctl', without(/^--(va|rot|fl|rel|sm|se|up|cursor-|sy(n|$))/)],
  ['find', without(/^-(delete|exec|ok|fprint|fls)/)],
  ['ss', without(/^-\w*[KD]|^--(k|di)/)],
  ['lsof', without(/^-\w*D/)],
  ['less', each(/^-[MNSRFXEeIi]+$|^\+[FG]$|^[^-+]/)],
  ['dmesg', each(/^-[THxkuLwW]+$|^--(human|ctime|follow|decode|nopager|(color|level|facility|time-format|since|until)=.*)$|^[^-]/)],
  ['crontab', line(/^(-u [\w-]+ )?-l$|^-l -u [\w-]+$/)],
  ['nginx', line(/^-[tT]$/)],
  ['ufw', line(/^status( verbose| numbered)?$/)],
])

function afterSudoFlags(args: string[]): string[] {
  let at = 0
  while (/^-[nH]+$/.test(args[at] ?? '') || (/^-[ug]$/.test(args[at] ?? '') && PLAIN_VALUE.test(args[at + 1] ?? ''))) at += /^-[ug]$/.test(args[at]!) ? 2 : 1
  return args.slice(at)
}

const LOG_VALUED = /^(-[aefklmqrx]*[uSUtpgo]|--(unit|since|until|identifier|priority|grep|output))$/
const LOG_ALONE = /^(-[aefklmqrx]+|-n\d*|--[a-z-]+=.*|--(no-pager|utc|reverse|follow|all|quiet|merge|catalog|pager-end|no-tail|no-hostname))$/s
function fillsValuesOnly(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    if (LOG_VALUED.test(args[i]!)) i++
    else if (!LOG_ALONE.test(args[i]!) && /^-|[$`]/.test(args[i]!)) return false
  }
  return true
}

const fedIn = (c: Cmd) => c.piped || c.heredoc !== undefined || c.argv.some(a => /^<+$/.test(a))
const everyWordSeen = (c: Cmd, tool: string, args: string[]) => (!c.filled || (c.filled === 'one value' && tool === 'journalctl' && fillsValuesOnly(args))) && !fedIn(c) && !args.some(a => BRACES.test(a) || a.startsWith(':::'))

export function isRootRead(c: Cmd): boolean {
  const { path, rest } = unwrap(c.argv), [inner = '', ...args] = afterSudoFlags(rest)
  if (!/^sudo$/.test(base(path)) || !TRUSTED_PATH.test(path) || !TRUSTED_PATH.test(inner)) return false
  const before = c.argv.slice(0, c.argv.indexOf(path)), byXargs = before.some(a => base(a) === 'xargs')
  if (byXargs && !before.every(a => XARGS_WORD.test(a))) return false
  if (c.filled === 'masked') return false
  const tool = base(inner), seen = SEEN_WORDS.get(tool)
  return seen ? !byXargs && everyWordSeen(c, tool, args) && seen(args) : ANY_WORDS.get(tool)?.(args) ?? false
}
