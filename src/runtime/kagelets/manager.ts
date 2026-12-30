import { readFileSync, unlinkSync } from 'node:fs'
import { DEFAULT_MODEL } from '../../core/config.ts'
import { chainErrors, onlyHanded, COST_FLAG, DB_READ, NAME, parseKagelet, resultLine, revokeTool, rowLine, kageletFile, kageletRows, type Kagelet, type Standing } from '../../core/kagelets/kagelet.ts'
import { chainLine, chainViews } from '../../core/events.ts'
import { ALL, kageletTier } from '../../core/access.ts'
import { objectiveOf } from '../../core/objective.ts'
import type { Store } from '../store.ts'
import type { Ledgers } from '../ledger.ts'
import { archiveKagelet, folderFree, hasKagelet, jobPath, pauseKagelet, readKagelets, writeJob } from './files.ts'

const READ_COMMANDS = 'db-read-commands'
const OLD_READ_COMMAND = 'db-read-command'
export const STANDING = 'standing-approvals'
const commands = (store: Pick<Store, 'load'>) => (store.load(READ_COMMANDS) ?? {}) as Record<string, string>
export const readCommand = (envCommand: string | undefined, store: Pick<Store, 'load'>, kagelet: string) =>
  commands(store)[kagelet] || envCommand || (store.load(OLD_READ_COMMAND) as string | undefined)
const standings = (store: Pick<Store, 'load'>) => (store.load(STANDING) ?? {}) as Standing

const OWNERS_HOME = 'owners'
const HOME_STANDIN = 'https://kage.slack.com/archives/C0HOME00/p1000000000000000'
export type AskOwner = (card: { kagelet: string; tools: string; job: string; measure?: string; people?: string; owners?: string }) => Promise<boolean>

export type Manage = { action: 'save' | 'pause' | 'resume' | 'run' | 'remove' | 'revoke'; name: string; thread?: string; schedule?: string; after?: string; takes?: string; tools?: string[]; job?: string; why?: string; model?: string; model_why?: string; read_command?: string; objective?: string; measure?: string; target?: string; people?: string[]; owners?: string[] }
type Options = { dir: string; max: number; ledgers: { text(name: 'runs' | 'costs' | 'reports'): string } & Pick<Ledgers, 'add' | 'events'>; sync: (now: number) => void; runNow: (id: string, now: number) => string | undefined; store: Pick<Store, 'load' | 'save'>; envCommand?: string; log: (line: string) => void
  measures?: { approved: (name: string) => string | undefined; approve: (name: string, command: string) => string | undefined; forget: (name: string) => void }
  openHome?: (owners: string[], name: string) => Promise<string>
  ownersMax?: number
  routes?: () => Record<string, string>
  hide: (s: string) => string
}
type Had = Kagelet | undefined
type Act = 'run' | 'archive' | 'restore'
type Acted = { text: string } | { refused: string }
type Refuse = (why: string) => string

export function kageletManager(o: Options) {
  if (typeof (o.store.load(STANDING) as { tool?: unknown } | undefined)?.tool === 'string') o.store.save(STANDING, undefined)
  return {
    list: (now: number) => list(o, now),
    manage: (a: Manage, now: number, ask?: AskOwner) => manage(o, a, now, ask),
    act: (action: Act, name: string, now: number) => act(o, action, name, now),
  }
}

const rows = (o: Options, now: number) => kageletRows(readKagelets(o.dir), { runs: o.ledgers.text('runs'), costs: o.ledgers.text('costs'), reports: o.ledgers.text('reports'), now })
const row = (o: Options, name: string, status: string, why: string, tools: string[]) => o.ledgers.add('grants', [name, status, why, tools.join(', ')])

function list(o: Options, now: number): string {
  const all = rows(o, now)
  if (!all.length) return 'No kagelets yet.'
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const flags = new Map(o.ledgers.text('reports').split('\n').map(l => l.split('\t')).filter(([at = '', n = '']) => n.startsWith(COST_FLAG) && Date.parse(at) >= midnight).map(([, n, line]) => [n!.slice(COST_FLAG.length), line!]))
  const chains = chainViews(o.ledgers.events(new Date(now).toISOString().slice(0, 10))).map(c => `  ${chainLine(c)}`)
  return [...all.map(r => `${rowLine(r, now)}\n  model ${r.model}${r.modelWhy ? `: ${r.modelWhy}` : ''}\n  made by ${r.by === 'kage' ? 'Kage' : 'the owner'}${r.why ? `: ${r.why}` : ''}${r.takes ? `\n  takes: ${r.takes}` : ''}\n  last report: ${resultLine(r, now)}${flags.has(r.name) ? `\n  cost flag today: ${flags.get(r.name)}` : ''}`),
    ...chains.length ? [`Chains today:\n${chains.join('\n')}`] : []].join('\n')
}

async function manage(o: Options, a: Manage, now: number, ask?: AskOwner): Promise<string> {
  if (a.action === 'revoke') return revoke(o, a.name, now)
  if (!NAME.test(a.name)) return `"${a.name}" is not a kagelet name: a short lowercase name, letters, digits, dashes.`
  const file = jobPath(o.dir, a.name)
  if (a.action === 'pause' || a.action === 'resume') {
    const said = pauseKagelet(o.dir, a.name, a.action === 'pause', now)
    o.sync(now)
    return said
  }
  if (!hasKagelet(o.dir, a.name) && a.action !== 'save') return `There is no kagelet named "${a.name}".`
  if (a.action === 'remove') {
    unlinkSync(file)
    o.measures?.forget(a.name)
    o.sync(now)
    return `removed ${a.name}: its file and its schedule are gone.`
  }
  if (a.action === 'run') { const r = act(o, 'run', a.name, now); return 'text' in r ? r.text : r.refused }
  return save(o, a, now, ask)
}

function act(o: Options, action: Act, name: string, now: number): Acted {
  if (!NAME.test(name) || !hasKagelet(o.dir, name)) return { refused: `There is no kagelet named "${name}".` }
  if (action !== 'run') {
    const text = archiveKagelet(o.dir, name, action === 'archive', now)
    o.sync(now)
    return { text }
  }
  const r = rows(o, now).find(x => x.name === name)
  if (!r) return { refused: `${name} is archived. Restore it first.` }
  if (r.state !== 'runs') return { refused: `${name} does not run now: it is ${r.state === 'paused' ? 'paused. Resume it first' : `broken (${r.error})`}.` }
  if (!r.cron && r.after) return { refused: `${name} runs only after ${r.after}: run ${r.after} now, and ${name} runs when it ends.` }
  if (!r.cron) return { refused: `${name} runs only when work is handed to it: hand it the work with tell_kagelet.` }
  o.sync(now)
  return { text: o.runNow(`kagelet-${name}`, now) ?? `${name} is running now. Its report shows in the list when it ends.` }
}

function revoke(o: Options, tool: string, now: number): string {
  const yes = standings(o.store)
  const out = kageletTier(tool) === 'write' || tool === DB_READ ? revokeTool(readKagelets(o.dir), tool) : []
  if (!out.length && yes[tool] === undefined) return `No kagelet holds ${tool}, and there is no standing approval for it.`
  for (const f of out) {
    writeJob(o.dir, f.name, f.text)
    row(o, f.name, 'revoked', 'the owner revoked it', [tool])
    o.log(`kagelet ${f.name}: ${tool} revoked`)
  }
  if (tool === DB_READ) {
    const left = Object.fromEntries(Object.entries(commands(o.store)).filter(([name]) => !out.some(f => f.name === name)))
    o.store.save(READ_COMMANDS, Object.keys(left).length ? left : undefined)
  }
  const { [tool]: _, ...rest } = yes
  o.store.save(STANDING, Object.keys(rest).length ? rest : undefined)
  o.sync(now)
  return `revoked ${tool}. ${out.length ? `It no longer grants it to ${out.map(f => f.name).join(', ')}.` : 'No kagelet held it.'}${tool === DB_READ ? '' : ' The next kagelet that asks for it asks the owner on a card.'}`
}

async function save(o: Options, a: Manage, now: number, ask?: AskOwner): Promise<string> {
  const file = jobPath(o.dir, a.name)
  const tools = a.tools ?? []
  const old = hasKagelet(o.dir, a.name) ? parseKagelet(a.name, readFileSync(file, 'utf8')) : undefined
  const had = old && !('error' in old) ? old : undefined
  const fresh = tools.filter(t => !had?.tools.includes(t))
  const refuse = (why: string) => {
    if (fresh.length) { row(o, a.name, 'refused', why, fresh); o.log(`kagelet ${a.name}: ${fresh.join(', ')} refused: ${why}`) }
    return `not saved: ${why}`
  }
  const checked = checkSave(o, a, tools, had, !!old, refuse)
  if (typeof checked === 'string') return checked
  const { homePending, by, model, modelWhy, goal, measure } = checked
  a = checked.a
  const read = readCommandOf(o, a, tools, refuse)
  if (typeof read === 'string') return read
  const { command } = read
  const { yes, card, stands, standing, newPeople, newOwners, extra, asked } = grantPlan(o, a, tools, had, fresh, measure)
  if (asked && !ask) return refuse(`only the owner grants ${asked}, and this session cannot ask them`)
  if ((card.length || extra.length) && !await ask!({ kagelet: a.name, tools: card.join(', '), job: o.hide(a.job ?? '').trim().split('\n')[0]!.slice(0, 300), ...measure && { measure }, ...newPeople && { people: newPeople }, ...newOwners && { owners: newOwners } })) return refuse(`the owner did not approve ${[...card, ...extra].join(', ')}`)
  const unpinned = measure && (o.measures ? o.measures.approve(a.name, measure) : 'this hub runs no measures')
  if (unpinned) return refuse(unpinned)
  if (homePending && typeof fileText(a, { by, model, modelWhy, goal, had }, true, standing) === 'string') {
    try { a = { ...a, thread: await o.openHome!(a.owners ?? had?.owners ?? [], a.name) } } catch (e) { return refuse(`could not open its home: ${(e as Error).message}`) }
  }
  const text = fileText(a, { by, model, modelWhy, goal, had }, true, standing)
  if (typeof text !== 'string') return refuse(text.error)
  if (stands.length) o.store.save(STANDING, { ...yes, ...Object.fromEntries(stands.map(t => [t, now])) })
  if (command) o.store.save(READ_COMMANDS, { ...commands(o.store), [a.name]: command })
  writeJob(o.dir, a.name, text)
  const reads = fresh.filter(t => kageletTier(t) === 'read')
  if (reads.length) row(o, a.name, 'read', 'read tools: Kage grants them with no card', reads)
  if (card.length) row(o, a.name, 'granted', 'the owner said yes on the card, and the yes stands for later kagelets', card)
  const covered = standing.filter(t => fresh.includes(t))
  if (covered.length) row(o, a.name, 'standing', `the owner's standing approval covers it`, covered)
  if (fresh.length) o.log(`kagelet ${a.name}: ${fresh.join(', ')} granted`)
  o.sync(now)
  return `saved ${a.name}: ${startsOn(a, had)}, tools ${tools.join(', ') || 'none'}. ${postsWhere(a, had)}`
}

const postsWhere = (a: Manage, had: Had) => onlyHanded({ takes: a.takes ?? had?.takes, cron: a.schedule, after: a.after }) ? 'It posts nowhere: its result goes back to the chat that asked.' : 'It posts in its thread.'
const startsOn = (a: Manage, had: Had) => a.schedule || (a.after ? `after ${a.after}` : `takes ${a.takes ?? had?.takes}`)

function checkSave(o: Options, a: Manage, tools: string[], had: Had, old: boolean, refuse: Refuse) {
  if (!folderFree(o.dir, a.name)) return refuse(`${o.dir}/${a.name} is not a plain folder, so no kagelet is written there`)
  if (!old && readKagelets(o.dir).length >= o.max) return refuse(`this install has at most ${o.max} kagelets (kagelets.max). Remove one first, or ask the owner to raise it.`)
  const ownersMax = o.ownersMax ?? 3
  if ((a.owners ?? had?.owners ?? []).length > ownersMax) return refuse(`this install lets a kagelet have at most ${ownersMax} owners (kagelets.ownersMax)`)
  const homePending = a.thread === OWNERS_HOME
  if (homePending && !o.openHome) return refuse('this hub cannot open a home: give a Slack thread link')
  if (homePending) a = { ...a, thread: HOME_STANDIN }
  const others = readKagelets(o.dir).filter(f => f.name !== a.name).map(f => parseKagelet(f.name, f.text)).filter((p): p is Kagelet => !('error' in p))
  const errors = chainErrors([...others, { name: a.name, after: a.after, takes: a.takes ?? had?.takes, cron: a.schedule, tools }])
  const chained = errors.get(a.name) ?? [...errors].find(([n]) => others.some(x => x.name === n && x.after === a.name))?.[1]
  if (chained) return refuse(chained)
  const by = had ? had.by : 'kage'
  const model = a.model ?? had?.model ?? DEFAULT_MODEL
  const modelWhy = a.model_why ?? (model === had?.model ? had.modelWhy : '')
  if (model !== DEFAULT_MODEL && model !== had?.model && !modelWhy.trim()) return refuse(`${model} needs a one-line model_why: the owner sees it in the panel`)
  const goal = a.objective || a.measure || a.target ? objectiveOf(new Map(Object.entries({ objective: a.objective ?? '', measure: a.measure ?? '', target: a.target ?? '' }))) : had?.objective
  if (goal && 'error' in goal) return refuse(goal.error)
  const measure = goal && o.measures?.approved(a.name) !== goal.measure ? goal.measure : undefined
  const valid = fileText(a, { by, model, modelWhy, goal, had }, true)
  if (typeof valid !== 'string') return refuse(valid.error)
  return { a, homePending, by, model, modelWhy, goal, measure }
}

type Shape = { by: Kagelet['by']; model: string; modelWhy: string; goal: Kagelet['objective']; had: Had }

function fileText(a: Manage, { by, model, modelWhy, goal, had }: Shape, approved: boolean, standing: string[] = []) {
  const tools = a.tools ?? []
  return kageletFile({ thread: a.thread ?? '', schedule: a.schedule ?? '', ...(a.after && { after: a.after }), takes: a.takes ?? had?.takes, tools, job: a.job ?? '', by, why: a.why ?? '', model, modelWhy, paused: !!had?.paused, ...(had?.resumed !== undefined && { resumed: had.resumed }), ...(had?.archived !== undefined && { archived: had.archived }), approved, standing, ...(goal && { objective: goal }), ...(had?.allow && { allow: had.allow }), ...((a.people ?? had?.people) && { people: a.people ?? had!.people }), ...((a.owners ?? had?.owners) && { owners: a.owners ?? had!.owners }) })
}

function readCommandOf(o: Options, a: Manage, tools: string[], refuse: Refuse): { command?: string } | string {
  if (!tools.includes(DB_READ)) return {}
  const routes = o.routes?.() ?? {}, own = commands(o.store)[a.name], named = a.read_command?.trim()
  const command = named && Object.hasOwn(routes, named) ? routes[named] : named
  const approved = [...Object.values(commands(o.store)), o.store.load(OLD_READ_COMMAND) as string | undefined].filter((c): c is string => !!c)
  const known = [...new Set([o.envCommand, ...Object.values(routes), ...approved].filter((c): c is string => !!c))]
  if (!known.length) return refuse(`${DB_READ} reads through the install's read command, and none is set: the owner sets kagelets.dbRead.command`)
  if (command) return known.includes(command) ? { command } : refuse(`a kagelet never gets a read command the install does not already have: the owner sets kagelets.dbRead.command or a dbRead.routes route`)
  if (own || o.envCommand) return {}
  const only = [...new Set(approved)]
  return only.length === 1 ? { command: only[0] } : refuse(`${DB_READ}: pass read_command, one of the install's read commands or a dbRead.routes name`)
}

function grantPlan(o: Options, a: Manage, tools: string[], had: Had, fresh: string[], measure: string | undefined) {
  const yes = standings(o.store)
  const writes = tools.filter(t => kageletTier(t) === 'write')
  const kept = writes.filter(t => had?.tools.includes(t) && !had.standing?.includes(t) && (t !== ALL || had.job.trim() === (a.job ?? '').trim()))
  const standing = writes.filter(t => t !== ALL && !kept.includes(t) && yes[t] !== undefined)
  const card = writes.filter(t => !kept.includes(t) && (t === ALL || yes[t] === undefined)), stands = card.filter(t => t !== ALL)
  const people = a.people ?? had?.people ?? [], moved = !!had && (a.thread ?? '') !== had.link
  const newPeople = people.filter(p => moved || !had?.people?.includes(p)).join(', ')
  const owners = a.owners ?? had?.owners ?? [], newOwners = owners.filter(p => moved || !had?.owners?.includes(p)).join(', ')
  const extra = [...measure ? [`the measure ${measure}`] : [], ...newPeople ? [`asks from ${newPeople}`] : [], ...newOwners ? [`owners ${newOwners}`] : []]
  const asked = [...card, ...standing.filter(t => fresh.includes(t)), ...extra].join(', ')
  return { yes, card, stands, standing, newPeople, newOwners, extra, asked }
}
