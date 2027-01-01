import { DEPTH, INTERPRETERS, SHELLS, after, base, commands, mostFilled, positional, readings, unwrap, type Cmd, type Filled } from './shell-words.ts'
import { execCommand, fedFromOutside, inlineCode, isShellTool, readsCode, sqlValues, sshCommand } from './shell-stdin.ts'

const PROTECTED = new Set(['main', 'master', 'production', 'prod', 'release', 'stable'])
const WRITE_METHODS = /^(POST|PUT|PATCH|DELETE)$/i
const SYSTEM_DIR = /^\/+(etc|usr|bin|sbin|System|Library|root|opt|boot|lib|lib64|private\/etc)(\/|$)|^\/+(private\/)?var\/(?!tmp\/|folders\/)/

const short = (args: string[], letter: string) => args.some(a => /^-[a-zA-Z]+$/.test(a) && a.includes(letter))
const valuesOf = (args: string[], names: string[]) => args.flatMap((a, i) => names.includes(args[i - 1] ?? '') ? [a] : names.flatMap(n => a.startsWith(`${n}=`) ? [a.slice(n.length + 1)] : []))

export const MAX_COMMAND = 64_000
export const TOO_LONG = `a command over ${MAX_COMMAND / 1000},000 characters, which Kage does not read`
const DELETE_CODE = /\b(rmtree|rmSync|rm_r|rm_rf|unlinkSync|rmdirSync)\b|\bos\.(remove|unlink|rmdir|removedirs)\b|\bfs\.(promises\.)?(rm|rmdir|unlink)\b/
const WEB_CODE = /\b(requests|httpx|session|axios)\.(post|put|patch|delete)\b|method\s*[:=]\s*['"](POST|PUT|PATCH|DELETE)['"]|urlopen\((?:(?!urlopen\()[^)])*data=/i
const RUNS_CODE = /\b(os\.system|os\.popen|subprocess|child_process|execSync|spawn\w*|system)\s*\(|\bsubprocess\b|`/
const DB = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'clickhouse-client', 'cqlsh', 'usql', 'pgsql'])
const MONGO_WRITE = /\.(delete\w*|drop\w*|insert\w*|update\w*|replace\w*|remove|rename\w*|bulkWrite|create\w*)\s*\(/
const REDIS_READ = /^(get|mget|keys|scan|sscan|hscan|zscan|ttl|pttl|type|exists|hget|hmget|hgetall|hkeys|hvals|hlen|lrange|llen|lindex|smembers|scard|sismember|zrange|zrangebyscore|zscore|zcard|zcount|info|ping|dbsize|strlen|xrange|xrevrange|xlen|xinfo|memory|slowlog|latency|time|echo|randomkey|getrange|bitcount|pfcount|geopos|monitor|subscribe|psubscribe)$/i

const bareSql = (sql: string) => sql.replace(/('(?:[^']|'')*'|"[^"]*")|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (_, quoted?: string) => quoted ? "''" : ' ')
const ANALYZED = /^explain\s+(\([^)]*\banalyze\b[^)]*\)|analyze(\s+verbose)?)\s*/

const writes = (bare: string) => bare.split(';').some(st => {
  const s = st.trim().toLowerCase().replace(ANALYZED, '')
  return /^(insert|update|delete|drop|alter|truncate|create|grant|revoke|vacuum|reindex|replace|merge|call|lock|cluster|refresh|comment|reassign|load)\b/.test(s)
    || (/^\\?copy\b/.test(s) && !/\bto\s+stdout\b/.test(s)) || (/^with\b/.test(s) && /\b(insert|update|delete)\b/.test(s))
})

function sqlWrites(sql: string): boolean {
  const bare = bareSql(sql)
  if (/\bdo\b[^;$]{0,40}\$\w*\$/i.test(bare) && /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke)\b/i.test(bare)) return true
  return writes(sql.replace(/'[^']*'|"[^"]*"/g, '').replace(/--[^\n]*/g, '')) || writes(bare)
}

const v = (words: string) => new RegExp(`^(?:${words})(?: |$)`)
const anywhere = (words: string) => new RegExp(`(?:^| )(?:${words})(?: |$)`)
const TOOLS: [string[], string[], RegExp, string][] = [
  [['kubectl', 'k', 'helm'], ['-n', '--namespace', '--context', '--kubeconfig', '--cluster', '--user'], v('apply|delete|rollout|scale|patch|replace|uninstall|install|upgrade|create|edit|drain|cordon|set|label|annotate|taint|rollback'), 'a deploy'],
  [['terraform', 'tofu'], ['-chdir'], v('apply|destroy|import|taint|untaint|force-unlock|state (rm|mv|push|replace-provider)|workspace delete'), 'an infrastructure change'],
  [['pulumi'], ['-s', '--stack', '-C', '--cwd'], v('up|destroy|import|refresh|cancel|state (delete|unprotect)|stack rm'), 'an infrastructure change'],
  [['systemctl', 'service', 'launchctl'], [], anywhere('stop|restart|disable|enable|kill|unload|bootout|reload|start|mask|isolate'), 'a service restart'],
  [['supervisorctl'], ['-c', '-s', '-u', '-p'], v('stop|restart|shutdown|reload|update|remove'), 'a service restart'],
  [['pm2'], [], v('stop|restart|reload|delete|kill'), 'a service restart'],
  [['npm', 'pnpm', 'yarn', 'bun'], ['-w', '--workspace', '--filter', '--registry', '--prefix', '-C', '--cwd'], v('publish|unpublish|deprecate|npm publish|dist-tag (add|rm)|owner (add|rm)|run (deploy|release|publish)\\S*'), 'a package publish'],
  [['twine'], [], v('upload'), 'a package publish'], [['gem'], [], v('push|yank|owner'), 'a package publish'], [['cargo'], [], v('publish|yank|owner'), 'a package publish'],
  [['poetry', 'changeset', 'lerna'], [], v('publish'), 'a package publish'],
  [['fly', 'flyctl'], ['-a', '--app'], v('deploy|destroy|apps (destroy|restart)|scale|secrets|releases|machines? (stop|destroy|restart|kill|start)|volumes destroy'), 'a deploy'],
  [['vercel', 'netlify'], [], v('deploy|rm|remove|promote|rollback|env (add|rm)|domains (add|rm)'), 'a deploy'],
  [['wrangler'], [], v('deploy|publish|delete|rollback|secret (put|delete|bulk)|pages deploy|d1 (execute|migrations apply)|r2 (object|bucket) (put|delete)|kv (key )?(put|delete)|versions deploy'), 'a deploy'],
  [['heroku'], ['-a', '--app'], v('restart|ps:restart|ps:scale|ps:stop|pg:reset|pg:promote|releases:rollback|config:(set|unset)|apps:destroy|maintenance:on|run'), 'a deploy'],
  [['firebase'], [], v('deploy|hosting:disable|functions:delete|database:(set|update|remove|push)|firestore:delete'), 'a deploy'],
  [['serverless', 'sls'], [], v('deploy|remove|rollback'), 'a deploy'], [['cdk'], [], v('deploy|destroy'), 'a deploy'], [['sam'], [], v('deploy|delete|sync'), 'a deploy'],
  [['railway'], [], v('up|down|delete|redeploy|variables (set|delete)'), 'a deploy'], [['ansible-playbook'], [], /.?/, 'a deploy'],
  [['gcloud'], [], anywhere('deploy|delete|create|update|reset|stop|start|resize|set-iam-policy|add-iam-policy-binding|remove-iam-policy-binding|import|rollback|cancel|patch'), 'a cloud change'],
  [['gsutil'], [], v('rm|mv|rb|cp|rsync|acl ch|iam ch|setmeta'), 'a cloud change'],
  [['az'], [], anywhere('delete|create|update|set|deploy|restart|stop|start|purge|add|remove|import|swap'), 'a cloud change'],
  [['alembic'], [], v('upgrade|downgrade|stamp'), 'a database write'], [['prisma'], [], v('migrate (deploy|reset|dev|resolve)|db (push|execute|seed)'), 'a database write'],
  [['supabase'], [], v('db (push|reset)|migration (up|repair)|functions deploy|secrets (set|unset)|projects delete'), 'a database write'],
  [['dropdb', 'dropuser', 'createdb', 'createuser', 'pg_restore', 'reindexdb', 'clusterdb'], [], /.?/, 'a database write'],
  [['reboot', 'shutdown', 'halt', 'poweroff'], [], /.?/, 'a shutdown'], [['shred', 'dd'], [], /.?/, 'erasing a disk or file'],
]
const BY_TOOL = new Map(TOOLS.flatMap(([names, valued, held, kind]) => names.map(n => [n, { valued, held, kind }] as const)))

function gitStep(args: string[]): string | undefined {
  const [sub = '', ...rest] = after(args, ['-C', '-c', '--git-dir', '--work-tree', '--namespace'])
  if (sub === 'push') {
    if (rest.includes('--dry-run') || short(rest, 'n')) return undefined
    if (rest.includes('--all') || rest.includes('--branches')) return 'a push to a protected branch'
    const forced = short(rest, 'f') || short(rest, 'd') || rest.some(a => /^--(force|delete|mirror|prune)/.test(a))
    const refs = positional(rest, ['-o', '--push-option', '--repo', '--receive-pack', '--exec']).slice(1)
    const dest = (r: string) => r.slice(r.indexOf(':') + 1).replace(/^\+/, '').replace(/^(refs\/)?heads\//, '')
    if (refs.some(r => PROTECTED.has(dest(r))) || (forced && !refs.slice(1).length && ['', 'HEAD', '@'].includes(dest(refs[0] ?? '')))) return 'a push to a protected branch'
    return forced || refs.some(r => r.startsWith('+') || r.startsWith(':')) ? 'a forced push or a branch delete' : undefined
  }
  const drops = (sub === 'reset' && rest.includes('--hard')) || (sub === 'clean' && (short(rest, 'f') || rest.includes('--force')))
    || (sub === 'branch' && (short(rest, 'D') || (short(rest, 'd') && short(rest, 'f')) || (rest.includes('--delete') && rest.includes('--force'))))
    || (sub === 'checkout' && (rest.includes('--') || short(rest, 'f') || rest.includes('--force') || positional(rest).includes('.')))
    || (sub === 'restore' && (!(rest.includes('--staged') || short(rest, 'S')) || rest.includes('--worktree') || short(rest, 'W')))
    || (sub === 'stash' && ['drop', 'clear'].includes(rest[0] ?? ''))
  return drops ? 'a git step that drops work' : undefined
}

function ghStep(args: string[]): string | undefined {
  const [a = '', b = '', ...rest] = after(args, ['-R', '--repo'])
  const changes = ([x = '', y = '']: string[]) => (x === 'pr' && y === 'merge') || (x === 'release' && /^(create|delete|edit|upload)$/.test(y)) || (x === 'repo' && /^(delete|edit|archive|rename)$/.test(y))
    || x === 'secret' || (x === 'variable' && /^(set|delete)$/.test(y)) || (x === 'workflow' && y === 'run')
  if (changes([a, b]) || changes(positional(args, ['-R', '--repo']))) return 'a GitHub merge, release, setting or workflow run'
  if (a !== 'api') return undefined
  const all = [b, ...rest]
  const method = [...valuesOf(all, ['-X', '--method']), ...all.flatMap(x => /^-X(.+)/.exec(x)?.slice(1, 2) ?? [])]
  if (method.some(m => WRITE_METHODS.test(m))) return 'a GitHub API change'
  const fields = valuesOf(all, ['-f', '-F', '--field', '--raw-field', '--input'])
  if (!fields.length || method.some(m => /^GET$/i.test(m))) return undefined
  return b !== 'graphql' || fields.some(f => /mutation/i.test(f) || f.includes('=@') || f.startsWith('@')) ? 'a GitHub API change' : undefined
}

const LOCAL_QUERY = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/(loki\/)?api\/v1\/(query|query_range|labels|series)$/
function readsLocalMetrics(args: string[]): boolean {
  let urls = 0
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (LOCAL_QUERY.test(a)) urls++
    else if (/^(-d|--data-urlencode)$/.test(a)) { if (!/^\w+=/.test(args[++i] ?? '') || /[$`]/.test(args[i]!)) return false }
    else if (!/^(-[sSG]+|--get)$/.test(a)) return false
  }
  return urls === 1
}

function webStep(tool: string, args: string[]): string | undefined {
  const SENDS = 'a web request that sends or changes'
  if (tool === 'curl') {
    if (readsLocalMetrics(args)) return undefined
    const method = [...valuesOf(args, ['--request']), ...args.flatMap((x, i) => /^-[a-zA-Z]*X$/.test(x) ? [args[i + 1] ?? ''] : /^-[a-zA-Z]*X(.+)/.exec(x)?.slice(1, 2) ?? [])]
    return method.some(m => WRITE_METHODS.test(m)) || args.some(a => /^-[a-zA-Z]*[dFT]/.test(a) || /^--(data|form|upload-file|json)/.test(a)) ? SENDS : undefined
  }
  if (tool === 'wget') return valuesOf(args, ['--method']).some(m => WRITE_METHODS.test(m)) || args.some(a => /^--(post-data|post-file|body-data|body-file)/.test(a)) ? SENDS : undefined
  const p = positional(args)
  return WRITE_METHODS.test(p[0] ?? '') || p.some(a => /^[\w.-]+:?=[^=]/.test(a)) ? SENDS : undefined
}

const WRITE = 'a database write'
const UNSEEN = 'running code piped into a shell'

function dbStep(tool: string, rest: string[], c: Cmd): string | undefined {
  const { argv, piped, heredoc } = c, input = piped || argv.includes('<') || argv.includes('<<<')
  if (tool === 'redis-cli') {
    const writing = (words: string[]) => { const [cmd = '', next = ''] = words; return !!cmd && !REDIS_READ.test(cmd) && !(/^config$/i.test(cmd) && /^get$/i.test(next)) }
    const given = positional(rest, ['-h', '-p', '-a', '-n', '-u', '--user', '--pass', '-s'])
    if (writing(given)) return WRITE
    return !given.length && (input || (heredoc ?? '').split('\n').some(l => writing(l.trim().split(/\s+/)))) ? WRITE : undefined
  }
  if (tool === 'mongo' || tool === 'mongosh') return valuesOf(rest, ['--eval']).some(e => MONGO_WRITE.test(e)) || input || MONGO_WRITE.test(heredoc ?? '') ? WRITE : undefined
  const sql = [...valuesOf(rest, ['-c', '--command', '-e', '--execute']), ...tool === 'sqlite3' ? positional(rest, ['-cmd', '-separator']).slice(1) : [], heredoc ?? '']
  return sqlWrites(sql.join(';')) || sqlValues(tool, rest).some(sqlWrites) || input || rest.some(a => /^(-f|--file)$/.test(a) || a.startsWith('--file=')) ? WRITE : undefined
}

const sys = (f: string) => SYSTEM_DIR.test(f)

function dockerStep(tool: string, rest: string[]): string | undefined {
  const [sub = '', ...more] = tool === 'docker-compose' ? ['compose', ...rest] : after(rest, ['-H', '--host', '--context', '-c', '--config', '-l', '--log-level'])
  const [cs = ''] = sub === 'compose' ? after(more, ['-f', '--file', '-p', '--project-name', '--env-file', '--profile', '--project-directory']) : []
  const changes = /^(rm|rmi|stop|kill|restart|push|prune)$/.test(sub) || /^(down|up|restart|rm|stop|kill|push)$/.test(cs)
    || (/^(system|volume|image|container|network)$/.test(sub) && /^(rm|prune)$/.test(more[0] ?? '')) || (/^(stack|service)$/.test(sub) && /^(deploy|rm|update|scale|rollback)$/.test(more[0] ?? ''))
  return changes ? 'a container change' : undefined
}

function codeStep(code: string, inner: (line: string) => string | undefined): string | undefined {
  if (DELETE_CODE.test(code)) return 'a forced or recursive delete'
  if (WEB_CODE.test(code)) return 'a web request that sends or changes'
  if (RUNS_CODE.test(code)) for (const m of code.matchAll(/'([^']*)'|"([^"]*)"/g)) { const held = inner(m[1] ?? m[2] ?? ''); if (held) return held }
  return undefined
}

const FILLS = /[$`]/
const asSent = (openHeredoc: string) => openHeredoc.replace(/\\([\\$`\n])/g, (_, c: string) => c === '\n' ? '' : c)
const hiding = (f?: Filled) => f === 'lost' || f === 'masked' ? f : undefined
const filledBy = (filled?: Filled): Cmd | undefined => filled && { argv: [], piped: false, filled }
function runnerStep(tool: string, rest: string[], c: Cmd, depth: number, rootRead: RootRead): string | undefined {
  const { argv, piped, heredoc } = c
  const inner = (x: string, from?: Cmd) => depth >= DEPTH ? DEEP : check(x, depth + 1, rootRead, from)
  const fed = (x: string) => inner(x, filledBy(hiding(c.filled))) ?? (c.openHeredoc ? inner(asSent(x), filledBy(hiding(c.filled) ?? 'one value')) : undefined)
  const unseen = heredoc === undefined && fedFromOutside(c) && !argv.some(a => base(a) === 'xargs')
  if (tool === 'ssh') {
    const r = sshCommand(rest)
    if (!r.length || (SHELLS.has(base(r[0]!)) && !r.some(a => /^-[a-z]*c[a-z]*$/.test(a)))) {
      if (heredoc !== undefined) return fed(heredoc) ?? (r.length ? inner(r.join(' '), c) : undefined)
      return r.length ? piped || argv.includes('<') || argv.includes('<<<') ? 'a script run on another machine' : undefined : unseen ? UNSEEN : undefined
    }
    return inner(r.join(' '), c)
  }
  if (tool === 'eval') return inner(rest.join(' '), c)
  if (unseen && readsCode(tool, rest)) return UNSEEN
  if (SHELLS.has(tool)) {
    const i = rest.findIndex(a => /^-[a-z]*c[a-z]*$/.test(a))
    return i >= 0 && rest[i + 1] ? inner(rest[i + 1]!, c) : heredoc !== undefined ? fed(heredoc) : undefined
  }
  if (INTERPRETERS.has(tool) && /(^|\/)manage\.py$/.test(rest[0] ?? '') && /^(migrate|flush|loaddata|sqlflush)$/.test(rest[1] ?? '')) return WRITE
  const typed = [valuesOf(rest, ['-c', '-e', '--eval']).join('\n'), ...inlineCode(tool, rest), heredoc !== undefined && readsCode(tool, rest) ? heredoc : '']
  return typed.map(code => codeStep(code, line => depth >= DEPTH ? DEEP : check(line, depth + 1, () => false))).find(Boolean)
}

type RootRead = (c: Cmd) => boolean
const DEEP = 'a command nested too deep to read'
function judge(c: Cmd, from: Cmd | undefined, depth: number, rootRead: RootRead): string | undefined {
  const unseen = hiding(from?.filled) ?? (from?.filled && [...c.argv, c.heredoc ?? '', c.own ?? ''].some(a => FILLS.test(a)) ? 'lost' : undefined)
  const all = readings(unseen ? { ...c, filled: mostFilled(c.filled, unseen) } : c, from)
  if (!all) return DEEP
  for (const r of all) { const held = step(r, depth, rootRead); if (held) return held }
  return undefined
}

function step(c: Cmd, depth: number, rootRead: RootRead): string | undefined {
  const { argv } = c
  if (argv.some((_, i) => argv[i - 1] === '>' && sys(argv[i]!))) return 'a write to a system folder'
  const { tool, rest } = unwrap(argv)
  if (tool === 'sudo' || tool === 'doas') return rootRead(c) ? undefined : 'a command as root'
  if (/^(cp|mv|install|ln|rsync)$/.test(tool) && positional(rest).length > 1 && sys(positional(rest).at(-1)!)) return 'a write to a system folder'
  if ((/^(rm|rmdir|unlink|truncate|touch|mkdir|tee|chmod|chown)$/.test(tool) || (tool === 'sed' && rest.some(a => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place')))) && positional(rest).some(sys)) return 'a write to a system folder'
  if (tool === 'ssh' || tool === 'eval' || SHELLS.has(tool) || INTERPRETERS.has(tool) || isShellTool(tool, rest)) return runnerStep(tool, rest, c, depth, rootRead)
  const words = execCommand(tool, rest)
  const within = words && (depth >= DEPTH ? DEEP : judge({ argv: words, piped: false, filled: c.filled }, c, depth + 1, rootRead))
  if (within) return within
  if (tool === 'rm') return rest.some(a => /^-[a-zA-Z]*[rRf]/.test(a) || a === '--recursive' || a === '--force') ? 'a forced or recursive delete' : undefined
  if (tool === 'find') return rest.includes('-delete') || rest.some((a, i) => (a === '-exec' || a === '-execdir') && base(rest[i + 1] ?? '') === 'rm') ? 'a forced or recursive delete' : undefined
  if (tool === 'rsync') return rest.some(a => a.startsWith('--delete')) ? 'a forced or recursive delete' : undefined
  if (tool.startsWith('mkfs')) return 'erasing a disk or file'
  if (tool === 'git') return gitStep(rest)
  if (tool === 'gh') return ghStep(rest)
  if (tool === 'docker' || tool === 'podman' || tool === 'docker-compose') return dockerStep(tool, rest)
  const rule = BY_TOOL.get(tool)
  if (rule) return rule.held.test(positional(after(rest, rule.valued), rule.valued).join(' ')) || (tool === 'vercel' && (rest.includes('--prod') || !positional(rest).length)) ? rule.kind : undefined
  if (tool === 'aws') {
    const valued = ['--profile', '--region', '--output', '--endpoint-url', '--query', '--color', '--ca-bundle', '--cli-read-timeout', '--cli-connect-timeout']
    const [service = '', op = ''] = positional(after(rest, valued), valued)
    if ((/^(describe|get|list)-/.test(op) || (service === 'logs' && op === 'start-query')) && rest[rest.indexOf(service) + 1] === op) return undefined
    return /^(rm|mv|cp|sync|rb)$|delete|terminate|put|update|create|modify|remove|attach|detach|stop|start|reboot|run|send|publish|invoke|register|revoke|authorize|restore|rotate|deploy|purge|change|batch-write|schedule|execute/.test(op) ? 'an AWS change' : undefined
  }
  if (tool === 'kill') return rest.some(a => /^(%?\d+|\$\S+)$/.test(a)) && !rest.includes('-0') && !rest.includes('-l') ? 'stopping a process' : undefined
  if (tool === 'pkill' || tool === 'killall') return !rest.includes('-0') && positional(rest).length ? 'stopping a process' : undefined
  if (DB.has(tool) || tool === 'redis-cli' || tool === 'mongo' || tool === 'mongosh') return dbStep(tool, rest, c)
  if (/^(curl|wget|http|https|xh|xhs)$/.test(tool)) return webStep(tool, rest)
  if (/^(sendmail|mailx|mutt|mail|msmtp)$/.test(tool)) return positional(rest).some(a => a.includes('@')) ? 'an email' : undefined
  if (tool === 'stripe') return positional(rest).slice(1).some(a => /^(create|update|delete|cancel|refund|capture|pay)$/.test(a)) ? 'a money step' : undefined
  if (tool === 'chmod' || tool === 'chown') return short(rest, 'R') || rest.includes('--recursive') ? 'a recursive permission change' : undefined
  if (tool === 'crontab') return rest.some(a => a === '-r' || a === '-e') || positional(rest).length ? 'a cron change' : undefined
  return undefined
}

function check(line: string, depth: number, rootRead: RootRead, from?: Cmd): string | undefined {
  const subs: string[] = []
  for (const c of commands(line, subs)) { const held = judge(c, from, depth, rootRead); if (held) return held }
  for (const s of subs) { const held = depth < DEPTH ? check(s, depth + 1, rootRead, filledBy(from?.filled)) : DEEP; if (held) return held }
  return undefined
}

export const heldCommand = (command: string, rootRead: RootRead = () => false): string | undefined => command.length > MAX_COMMAND ? TOO_LONG : check(command, 0, rootRead)
