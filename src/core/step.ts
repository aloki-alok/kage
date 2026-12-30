import { createHash } from 'node:crypto'
import { MAX_COMMAND, TOO_LONG, heldCommand } from './held.ts'
import { INTERPRETERS, commandWords, executedFiles } from './shell-words.ts'

export type Step = { command: string; scripts: { path: string; sha: string; dir: string | undefined; also?: true }[]; bodies: { path: string; text: string; inline?: true }[]; hidden: boolean; unread: string[]; decoded: string[]; ran: { ran: string; args: string[]; remote: boolean }[] }

const MAX_BODY = 64_000
const INLINE = 'inline code'
const asRead = (text: string) => text.replace(/^\t+/gm, '').trim()
const OPENER = /<<-?\s*(['"]?)([^\s'"<>;&|()]+)\1/g
function heredocs(text: string): string[] {
  const bodies: string[] = [], unclosed = new Set<string>()
  let kept = 0, eol = -1
  for (const m of text.matchAll(OPENER)) {
    const word = m[2]!, opened = m.index + m[0].length
    if (m.index < kept || unclosed.has(word)) continue
    if (eol < opened) eol = text.indexOf('\n', opened)
    if (eol < 0) break
    let end = text.indexOf(`\n${word}`, eol + 1)
    while (end >= 0 && (text[end + word.length + 1] ?? '\n') !== '\n') end = text.indexOf(`\n${word}`, end + 1)
    if (end < 0) { unclosed.add(word); continue }
    bodies.push(text.slice(eol + 1, end))
    kept = end + word.length + 1
  }
  return bodies
}
const DYNAMIC_SCRIPT = /(?:^|[\s;&|(])(?:[^\s;&|(]*\/)?(?:python3?|node|bash|sh|zsh|ruby|perl|deno|bun|[\w.-]*-shell|[\w-]*sql)\s+(?:-[\w-]+\s+)*["']?(?:`(?!\s*cat\s)|\$\((?!\s*(?:cat\s|<)))/
const BASE64_WORD = /^[A-Za-z0-9+/]{12,}={0,2}$/
const NAMED_FILE = /['"]([\w./~-]+\.(?:sql|sh|py))['"]/g
const sha12 = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12)
const scriptLike = (file: string) => /^\.\.?\//.test(file) || /\.(py|sql|sh|bash|zsh|js|mjs|ts|rb)$/.test(file)
const joinDir = (dir: string | undefined, file: string) => !dir || /^[/~]/.test(file) ? file : `${dir}/${file}`

export function stepOf(command: string, read: (path: string, dir: string | undefined) => string | undefined): Step {
  const step: Step = { command, scripts: [], bodies: [], hidden: false, unread: [], decoded: [], ran: [] }
  const seen = new Set<string>()
  const add = (path: string, text: string, dir: string | undefined, also?: true) => { seen.add(asRead(text)); if (step.bodies.some(b => b.path === path && b.text === text)) return; step.bodies.push({ path, text }); step.scripts.push({ path, sha: sha12(text), dir, ...also && { also } }) }
  const addNamed = (text: string, at: string | undefined, also?: true) => { for (const [, named] of text.matchAll(NAMED_FILE)) { const body = read(named!, at); if (body !== undefined && body.length <= MAX_BODY) add(named!, body, at, also) } }
  const addInline = (code: string) => {
    seen.add(asRead(code))
    if (code.length > MAX_BODY) { step.unread.push(INLINE); return }
    if (!step.bodies.some(b => b.inline && b.text === code)) step.bodies.push({ path: INLINE, text: code, inline: true })
    addNamed(code, undefined, true)
  }
  if (command.length > MAX_COMMAND) return { ...step, unread: [TOO_LONG] }
  const written = new Map<string, string>()
  for (const e of executedFiles(command)) {
    if ('written' in e) { if (!e.also) written.set(joinDir(e.dir, e.written), e.text); continue }
    if ('ran' in e) { step.ran.push(e); continue }
    if ('unknown' in e) { step.unread.push(e.unknown); continue }
    if ('read' in e) { seen.add(asRead(e.read)); continue }
    if ('code' in e) { addInline(e.code); continue }
    if (e.remote) { step.unread.push(`${e.file} on another machine`); continue }
    const text = written.get(joinDir(e.dir, e.file)) ?? read(e.file, e.dir)
    if (text === undefined || text.length > MAX_BODY || text.includes('\0')) { if (e.how === 'runner' || scriptLike(e.file)) step.unread.push(e.file); continue }
    add(e.file, text, e.dir, e.also)
    addNamed(text, joinDir(e.dir, e.file).replace(/\/?[^/]*$/, '') || undefined, e.also)
  }
  step.hidden = heredocs(command).some(b => !seen.has(asRead(b)))
  if (DYNAMIC_SCRIPT.test(command)) step.unread.push('a script named by a command')
  if (/\bbase64\s+(-d|-D|--decode)\b/.test(command)) step.decoded = commandWords(command).filter(w => BASE64_WORD.test(w)).map(w => Buffer.from(w, 'base64').toString('utf8'))
  return step
}

const SQL_DESTROY = /\b(delete\s+from|drop\s+(table|materialized\s+view|schema|database|index|view|column|role|user|function|trigger|sequence|type|extension)|truncate\s+(table\s+)?\w+|alter\s+table\s+\S+\s+drop)\b/i
const SQL_PERMISSION = /\b(grant\s+[\s\S]+?\s+(on|to)\s|revoke\s+[\s\S]+?\s+(on|from)\s)/i
const UPDATE_EVERY_ROW = /^\s*(with\b[\s\S]*\)\s*)?update\s+(only\s+)?\S+(\s+(as\s+)?(?!set\b)\w+)?\s+set\b(?![\s\S]*\bwhere\b)/i
const SQL_ACCESS = /\bset\b[^;]*\bpassword\s*=|\bpg_(terminate|cancel)_backend\b|\bpg_drop_replication_slot\b|\blo_unlink\b/i
const SQL_HEAVY = /^\s*(vacuum\s+(full|\([^)]*\bfull\b)|reindex\s+(\([^)]*\)\s*)?(table|index|schema|database|system)|cluster\s+\w+\s+using|lock\s+table|alter\s+(table|index|type)|refresh\s+materialized\s+view(?!\s+concurrently)|create\s+(unique\s+)?index(?!\s+concurrently))\b/i
const HEAVY = 'heavy work that can lock or slow the production database'

function statementFloor(bare: string): string | undefined {
  if (SQL_DESTROY.test(bare)) return 'a database delete'
  if (SQL_PERMISSION.test(bare)) return 'a permission change'
  if (UPDATE_EVERY_ROW.test(bare)) return 'a database update of every row'
  if (SQL_HEAVY.test(bare)) return HEAVY
  return /password|pg_|lo_unlink/i.test(bare) && SQL_ACCESS.test(bare) ? 'a change to database access or sessions' : undefined
}

function sqlFloor(text: string): string | undefined {
  for (const statement of text.replace(/--[^\n]*/g, '').split(';')) {
    const uncommented = statement.replace(/^\s*(\/\*(?:(?!\*\/)[\s\S])*\*\/\s*)+/, '')
    const reason = [...new Set([statement, uncommented])].map(s => statementFloor(s.replace(/'[^']*'/g, "''"))).find(Boolean)
    if (reason) return reason
  }
  return undefined
}

const CODE_RULES: [RegExp, string][] = [
  [/\bbutton_(immediate_)?(install|upgrade|uninstall)\(/, HEAVY],
  [/(?=[\s\S]*\.write\(\s*(\{|dict\(|vals\b|values\b))\.search\(\s*(domain\s*=\s*)?\[\s*(\(\s*['"]id['"]\s*,\s*['"](>|!=)['"]\s*,\s*(0|False)\s*\)\s*,?\s*)?\]\s*(,(?![^)]*\blimit\b)[^)]*)?\)/, 'a change to every record in the script'],
  [/\.(unlink|delete)\(|\b(rmtree|rmSync|unlinkSync|rmdirSync)\b|\bos\.(remove|unlink|rmdir)\b/, 'a delete in the script'],
  [/['"]active['"]\s*:\s*False|\.(action_archive|toggle_active|button_cancel|action_cancel)\(|['"]state['"]\s*:\s*['"](suspended|cancel(led)?|blocked|disabled)['"]/, 'a deactivation in the script'],
  [/\b(stripe|razorpay)\.|(purchase|refund|payout|capture)(?:(?!purchase|refund|payout|capture)\w)*\s*\(|\b(payment\.transaction|account\.payment)\b|['"](balance|credit|credits|discount\w*|auto_renew|price|list_price|amount_total)['"]\s*:/, 'a money change in the script'],
  [/\bgroups?_\w+|res\.groups|res\.users\.apikeys|totp_secret|['"]password['"]\s*:|\.password\s*=|\bsudo\(\)\.write\(/, 'a permission change in the script'],
]

function literals(text: string): string[] {
  const found: string[] = [], open = new Set<string>()
  for (let i = 0; i < text.length; i++) {
    const quote = text[i]!
    if ((quote !== "'" && quote !== '"') || open.has(quote)) continue
    let j = i + 1
    while (j < text.length && text[j] !== quote) j += text[j] === '\\' ? 2 : 1
    if (j >= text.length) open.add(quote)
    else { found.push(text.slice(i + 1, j)); i = j }
  }
  return found
}
const listed = (text: string) => [...text.matchAll(/\[([^\]]*)(\]|$)/g)].flatMap(m => m[2] ? [literals(m[1]!).join(' ')] : [])
const literalFloor = (text: string) => [...literals(text), ...listed(text)].map(t => heldCommand(t) ?? sqlFloor(t)).find(Boolean)

function bodyFloor(path: string, text: string): string | undefined {
  if (/\.(sh|bash|zsh)$/.test(path)) return floorOf(stepOf(text, () => undefined), false)
  if (path.endsWith('.sql')) return sqlFloor(text)
  if (SQL_DESTROY.test(text)) return 'a database delete in the script'
  return CODE_RULES.find(([rule]) => rule.test(text))?.[1] ?? literalFloor(text)
}

const PIPED_TO_SHELL = /\|\s*(sh|bash|zsh)\b(?!\s+-c)/
const PATTERN_TOOLS = new Set(['grep', 'egrep', 'fgrep', 'zgrep', 'rg', 'ag', 'ack', 'git'])
const REMOTE_CHANGE = /^(rm|rmdir|unlink|shred|truncate|mv|chmod|chown|chgrp|usermod|useradd|userdel|groupadd|groupdel|gpasswd|passwd|chpasswd|visudo|iptables|ip6tables|ufw|nft|kill|pkill|killall|reboot|shutdown|dd)$/
const READ_FORM = (r: Step['ran'][number]) => (/^ip6?tables$/.test(r.ran) && /^(-L|-S|--list)$/.test(r.args[0] ?? '')) || (r.ran === 'ufw' && r.args[0] === 'status')
const TEMP_ONLY = (r: Step['ran'][number]) => /^(rm|unlink)$/.test(r.ran) && r.args.filter(x => !x.startsWith('-')).every(x => /^\/tmp\//.test(x) && !x.includes('..'))
const ACCESS_FILE = />>?\s*[^\s>]*(authorized_keys|sudoers)\b/
const SUDO_READ = /\bsudo\s+(-\S+\s+)*(?=(journalctl|cat|tail|head|less|grep|zgrep|zcat|ls|du|df|ss|lsof|ps|find|docker\s+(ps|logs|inspect|stats|images)|systemctl\s+(status|show|list-units|list-timers|is-active))\b(?![^;&|\n]*(--vacuum|--rotate|--flush|--relinquish|\s-K\b|--kill|-delete|-exec|-ok\b)))/g
const UPGRADE_FLAG = /^(-[ui]|--(init|update)(=|$))/
function upgradesModule(command: string): boolean {
  return command.replace(/\\\n/g, ' ').split(/[;|&\n]/).some(part => {
    const words = part.split(/[\s'"]+/).filter(Boolean)
    if (words.some(w => /^(git|grep|rg|journalctl|find|ls)$/.test(w))) return false
    return words.some((w, at) => {
      if (!/(^|\/)odoo(-bin|\.py)?$/.test(w) || /^(-u|-l|--user)$/.test(words[at - 1] ?? '')) return false
      for (let k = at + 1; k < words.length; k++) {
        if (UPGRADE_FLAG.test(words[k]!)) return true
        if (!words[k]!.startsWith('-') && !words[k - 1]!.startsWith('-') && words[k] !== 'server') return false
      }
      return false
    })
  })
}

function ranFloor(r: Step['ran'][number]): string | undefined {
  if (r.remote && (REMOTE_CHANGE.test(r.ran) || (r.ran === 'sed' && r.args.some(a => /^-[a-zA-Z]*i/.test(a)))) && !READ_FORM(r) && !TEMP_ONLY(r)) return `a change on another machine (${r.ran})`
  if (r.ran === 'vacuumdb' && r.args.some(a => /^(-f|--full)$/.test(a))) return HEAVY
  if (r.ran === 'nginx' && r.args.some(a => /^(stop|quit)$/.test(a))) return 'a service stop'
  return PATTERN_TOOLS.has(r.ran) ? undefined : r.args.map(a => sqlFloor(a) ?? (INTERPRETERS.has(r.ran) ? literalFloor(a) : undefined)).find(Boolean)
}

export const heldStep = (command: string) => heldCommand(command.replace(SUDO_READ, ''))

export function floorOf(step: Step, unreadAsks = true): string | undefined {
  if (step.command.length > MAX_COMMAND) return TOO_LONG
  if (unreadAsks && step.unread.length) return `a script Kage cannot read (${step.unread.join(', ')})`
  if (upgradesModule(step.command)) return HEAVY
  if (ACCESS_FILE.test(step.command)) return 'a change to who can log in'
  const held = heldStep(step.command) ?? (PIPED_TO_SHELL.test(step.command) ? 'running code piped into a shell' : undefined)
  const reason = held ?? step.ran.map(ranFloor).find(Boolean) ?? step.decoded.map(t => heldCommand(t) ?? sqlFloor(t)).find(Boolean)
  if (reason) return reason
  for (const b of step.bodies) { const r = bodyFloor(b.path, b.text); if (r) return `${r} (${b.path})` }
  return undefined
}

const GLUE = new Set(['echo', 'printf', 'cat', 'ls', 'head', 'tail', 'grep', 'wc', 'mkdir', 'date', 'sleep', 'tee', 'jq', 'awk', 'sort', 'uniq', 'cut', 'tr', 'test', 'true', 'pwd'])
const globOf = (pattern: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`)

export const runsFrom = (step: Step, pattern: string, at: (path: string, dir: string | undefined) => string) => step.scripts.some(x => globOf(pattern).test(at(x.path, x.dir)))

export function folderCovers(step: Step, pattern: string, at: (path: string, dir: string | undefined) => string): boolean {
  const glob = globOf(pattern), own = step.scripts.filter(x => !x.also), paths = new Set(own.map(x => x.path))
  if (step.unread.length || step.decoded.length || !own.length || !step.scripts.every(x => glob.test(at(x.path, x.dir)))) return false
  return step.ran.every(r => (GLUE.has(r.ran) && !r.args.includes('-i')) || r.args.some(a => paths.has(a)))
}

export function stepReach(step: Step): string {
  const label = step.scripts[0]?.path ?? commandWords(step.command)[0] ?? 'step'
  const pinned = [step.command.trim(), ...step.bodies.filter(b => !b.inline).map(b => `${b.path}\n${b.text}`)].join('\n')
  return `${label.slice(-150)}@${sha12(pinned)}`
}
