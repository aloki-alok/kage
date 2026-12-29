import { floorOf, stepOf } from './step.ts'

const SENDS: [RegExp, string][] = [
  [/\b(nc|ncat|socat|telnet|scp|sftp|rsync|sendmail|mailx?|osascript)\s+[-\w"'$~/.]/, 'a command that sends something out'],
  [/\bgit\b(\s+-\S+(\s+[^-\s]\S*)?)*\s+(push|commit|merge|rebase|reset|checkout|switch|clean|restore|stash|tag|rm|mv|am|apply|cherry-pick|revert)\b/, 'a change to a git repo'],
  [/\bgh\s+(?:-R\s+\S+\s+|--repo[ =]\S+\s+)?\S+\s+(comment|create|edit|close|reopen|merge|delete|review|ready|lock|unlock|pin|transfer|run|rerun|cancel|enable|disable|upload|set|add|remove|sync|fork|archive|rename|develop)\b|\bgh\s+api\b[^\n;|]*\s(-[XfF]|--method|--field|--raw-field|--input)|\bgraphql\b[\s\S]*\bmutation\b/, 'a change on GitHub'],
  [/\b(curl|wget)\b[^\n;|]*(\$\(|`)|\bwget\b[^\n;|]*--(post|method|body)/, 'a web request that sends or changes'],
  [/\.(post|put|patch|delete|postMessage|chat_\w+|send_\w+|sendmail|send|request)\(|\bsmtplib\b|\bnodemailer\b|\bmethod['"]?\s*[:=]\s*['"](post|put|patch|delete)\b|\burlopen\([^)\n]*,|\bdata\s*=\s*\w[^\n]*\bRequest\(|\bRequest\([^)\n]*\bdata\s*=/i, 'a web request or message that sends something'],
  [/\b(insert\s+into|merge\s+into|update\s+(only\s+)?[\w."]+\s+(as\s+)?(\w+\s+)?set\b|create\s+(or\s+replace\s+)?(table|index|view|function|trigger|role|user)|copy\s+\S+\s+from)\b/i, 'a database write'],
  [/\b(launchctl|crontab|systemctl\s+(start|stop|restart|reload|enable|disable)|docker\s+(rm|run|exec|stop|restart|kill|compose)|kubectl\s+(apply|delete|scale|patch|rollout)|terraform|aws\s+\S+\s+(put|create|delete|update|send|start|stop|run|terminate|modify)\S*|npm\s+publish|pip\s+install)\b/, 'a change to a running system'],
  [/\b(messages|completions|responses|calls|campaigns|refunds|charges|payouts)\.create\(|(?<![.\w])(post|put|patch)\(\s*(url|f?['"])|\bupload_?\w*\(|\bimport\s+(post|put|patch|delete)\b/i, 'a request that sends or spends'],
  [/\]\.(sudo\(\)\.)?(create|write|unlink)\(|\.write\(\s*\{|\.commit\(\)|\.executemany\(|\.(insert|update|delete|replace)_(one|many)\(|\.to_sql\(|\.(create|update|delete|upsert)(Many)?\(\s*\{|\.(set|hset|lpush|rpush|publish|zadd|sadd|incr|expire)\(\s*f?['"][^'"\n]*['"]\s*,/, 'a database write'],
  [/(?:^|[;|&(`])[ \t]*(make|just|npm\s+run|yarn|pnpm|kage\s+(?!help|status|doctor)\w+\s+(add|rm|pause|resume|tune|run|send|start|stop|set)|kage\s+(stop|restart|update))\b|(?<![/\w.])(bash|sh|zsh|source)[ \t]+(?!-)["']?[\w/~.-]*\b(?!\.\w)(?=["']?(?:$|[\s;|&)]))|\bssh\b[^\n]*\s["']?\.?\/|\bpython3?\s+-m\s+(?!json\.tool\b)|\brequire\(\s*['"]\.|\bfrom\s+['"]\./m, 'code Kage does not read'],
  [/\.ssh\/|\.aws\/|\.netrc\b|owner\.key|secrets\.json|id_(rsa|ed25519)\b/, 'a read of a saved login or key'],
  [/\b(writeFile|appendFile|createWriteStream|write_text|write_bytes|copyfile|shutil\.move|os\.(rename|replace|chmod))\w*\(|\bopen\([^)\n]*,\s*(mode\s*=\s*)?['"][rb]*[wax+]/, 'a write to a file'],
]
const OWN_FILES = /(?:\d|&)?>>?\s*(?:&\d|"?(?:\/dev\/(?:null|stderr|stdout)|\/tmp\/|\/private\/tmp\/|\$\{?(?:KAGE_JOB_STATE_DIR|TMPDIR)\b)[^\s;|&)]*)/g
const SHELL_WRITE = /(^|[^<>=\-0-9])(\d|&)?>>?\s*["'$~/\w.]|\b(tee|touch|cp|ln|install|truncate)\s+[^\s|]/m
const SHELL_LINE = /^#!\s*\S*[/ ](ba|z|da|k)?sh\b/
const withoutNotes = (text: string) => text.replace(/^[ \t]*#(?!!)[^\n]*/gm, '')

const isShell = (file: string, text: string) => SHELL_LINE.test(text) || (!text.startsWith('#!') && !/\.(py|js|mjs|ts|rb|sql|pl)$/.test(file))

function oneWayText(file: string, text: string): string | undefined {
  const code = withoutNotes(text), shell = isShell(file, text)
  const floor = floorOf(shell ? stepOf(code, () => undefined) : { ...stepOf('', () => undefined), bodies: [{ path: file, text: code }] }, false)
  const asLine = code.replace(/['"]\s*,\s*\[?\s*['"]/g, ' ').replace(/\[\s*['"]/g, ' ')
  const reason = floor?.replace(/ \([^()]*\)$/, '') ?? SENDS.find(([rule]) => rule.test(code) || rule.test(asLine))?.[1]
  if (reason || !shell) return reason
  const quoted = code.replace(OWN_FILES, '').replace(/'[^']*'/g, "''").replace(/"(?:[^"\\$`]|\\[\s\S]|\$(?!\())*"/g, '""')
  return SHELL_WRITE.test(quoted) ? 'a write to a file' : undefined
}

const HELPER = /(?:^|[\s"'=(;|&])((?:~|\.{0,2}|\$\{?\w[^\s"'}]*\}?)?\/?[\w@%+./-]*\.(?:sh|bash|zsh|py|js|mjs|ts|rb|sql))(?=$|[\s"');|&])/gm

const BY_PATH = /(?:^|[;|&({`]|\b(?:do|then|else|exec|if|while|sudo|command|env))[ \t]*((?:~|\.{1,2}|\$\{?\w[^\s"'}\/]*\}?)?\/[\w@%+.\/-]+)(?=$|[\s;|&)`])/gm
const SYSTEM_TOOL = /^(\/usr)?(\/local)?\/s?bin\/[\w.-]+$|^\/opt\/homebrew\/bin\/[\w.-]+$/

export function oneWayIn(file: string, text: string, read: (path: string, from: string) => string | undefined, depth = 0, seen = new Set<string>()): string | undefined {
  if (seen.has(file)) return
  seen.add(file)
  const reason = oneWayText(file, text)
  if (reason) return reason
  const code = withoutNotes(text)
  const helpers = new Set([...code.matchAll(HELPER), ...isShell(file, text) ? code.matchAll(BY_PATH) : []].map(m => m[1]!).filter(h => !SYSTEM_TOOL.test(h)))
  if (!isShell(file, text)) for (const [, a, b] of code.matchAll(/^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import|import[ \t]+([\w.]+))/gm)) { const near = `./${(a ?? b)!.replace(/^\.+/, '').replaceAll('.', '/')}.py`; if (read(near, file) !== undefined) helpers.add(near) }
  for (const helper of helpers) {
    const body = depth < 3 ? read(helper, file) : undefined
    if (body === undefined) return 'a helper file Kage cannot read'
    const inside = oneWayIn(helper, body, read, depth + 1, seen)
    if (inside) return inside
  }
}
