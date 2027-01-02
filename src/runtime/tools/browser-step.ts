import { blockedSite } from '../../core/browser.ts'
import { fromThePageItself, actCard, majorAct, parseAct, type Act, type Element, type Snapshot } from '../../core/browser-act.ts'
import { actAnswer, type KnownPage } from '../../core/browser-change.ts'
import { isSecret, sendAct, type Draft } from '../../core/browser-send.ts'
import type { Result, ToolContext } from '../kage-tools.ts'
import type { z } from 'zod'
import type { sendMemory } from './browser-send.ts'
import { loadedPage } from './browser-settle.ts'

type Browser = NonNullable<ToolContext['o']['browser']>
export type Kit = { c: ToolContext; browser: Browser; typedIn: Typed; sends: ReturnType<typeof sendMemory>; pages: Map<string, KnownPage>; where: { channel: z.ZodString; thread_ts: z.ZodString } }
type Seen = { url: string; doc?: number; el?: Element; focused?: Element }
type Look = { now: Seen; offPlan: (v: Seen) => boolean; look: () => Promise<Seen>; target: (v: Seen) => Element | undefined }
type Typed = Map<string, Draft[]>
type Args = Record<string, unknown>
type Refusal = { isError: true; text: string }
export type Done = { tab: unknown; opened?: number; before?: Snapshot; loads: boolean; leaving?: string }
type Planned = { doc: number; url: string; control?: Element; focus: (on: Element) => string | undefined }

const TOOL_OF: Record<Act['action'], string> = { click: 'browser_click', type: 'browser_type', press: 'browser_press_key', navigate: 'browser_navigate', open: 'browser_tabs new' }

export const hostOf = (url: string) => { try { return new URL(url).hostname } catch { return 'unknown' } }
export const failed = (e: unknown) => ({ isError: true as const, text: `browser: ${e instanceof Error ? e.message : String(e)}` })
export const seen = (c: ToolContext, tool: string, outcome: string) => c.o.event?.('tool', `${tool} ${outcome}`)

export async function runAct(kit: Kit, raw: Args, args: Args): Promise<Result> {
  const act = parseAct(raw)
  if ('error' in act) return { isError: true, text: act.error }
  if (act.action !== 'open' && typeof args.tab !== 'number') return { isError: true, text: `${TOOL_OF[act.action]} needs tab, from browser_tabs` }
  const done = await takeStep(kit, act, args)
  return 'isError' in done ? done : { text: `done${done.opened ? `: opened as tab ${done.opened}` : ''}. ${await pageAfter(kit, args, done)}` }
}

export async function takeStep(kit: Kit, act: Act, args: Args, planned?: Planned): Promise<Done | Refusal> {
  try { return await actOnTab(kit, act, args, planned) } catch (e) { seen(kit.c, TOOL_OF[act.action], 'failed'); return failed(e) }
}

const snapshotOf = async (browser: Browser, tab: unknown) => await browser.call('snapshot', { tabId: tab }) as Snapshot

const MOST_MS = 3_000
const FULL = { patience: 1_000, still: 600 }
export const SHORT = { patience: 150, still: 150 }
type Quiet = { left?: boolean; moving?: boolean; said?: string[] }

const quiet = async ({ browser }: Kit, tab: unknown, pace: typeof FULL): Promise<Quiet> =>
  await browser.call('quiet', { tabId: tab, most: MOST_MS, ...pace }).catch(() => ({ left: true })) as Quiet

export async function settled(kit: Kit, { tab, before, loads, leaving }: Done, pace = FULL): Promise<Omit<Parameters<typeof actAnswer>[0], 'block'> | undefined> {
  const { browser } = kit, look = () => snapshotOf(browser, tab)
  const { left, moving, said } = loads ? { left: true } as Quiet : await quiet(kit, tab, pace)
  const page = left ? undefined : await look().catch(unreadPage)
  return page ? { page, moving, said } : loadedPage({ look, before, clock: browser.clock, leaving })
}

export async function pageAfter(kit: Kit, args: Args, done: Done, heard: string[] = []): Promise<string> {
  const { browser, pages } = kit, key = tabKeyOf(args, done.tab)
  const after = await settled(kit, done)
  if (!after) { pages.delete(key); return 'The page could not be read yet: take a new snapshot to see it.' }
  const answer = actAnswer({ ...after, said: [...new Set([...heard, ...after.said ?? []])], block: browser.block, known: pages.get(key) })
  remember(pages, key, answer.known)
  return answer.text
}

function offPlan(act: Act, now: Seen, { doc, url, control, focus }: Planned): string | undefined {
  if (now.focused && fromThePageItself(now.focused)) return 'a dialog is open on the page'
  if (now.doc !== doc) return 'the tab is now on another page'
  if (now.url !== url) return 'the tab is now at another address'
  if (act.action === 'press') return now.focused && focus(now.focused)
  if (!now.el) return 'that control is no longer on the page'
  if (now.el.role !== control?.role || now.el.name !== control.name) return `that control now reads ${JSON.stringify(now.el.name.slice(0, 200))}`
  return now.el.to === control.to ? undefined : `that link now opens ${now.el.to ?? 'no site'}`
}

function unseenPage(known: KnownPage | undefined, now: Seen): string | undefined {
  if (now.doc === undefined || known?.doc === now.doc) return undefined
  return known ? 'the tab is now on another page than the one you last saw: take a new snapshot' : 'you have not seen that page yet: take a snapshot first'
}

async function actOnTab({ c, browser, sends, typedIn, pages }: Kit, act: Act, args: Args, planned?: Planned): Promise<Done | Refusal> {
  const step = TOOL_OF[act.action], tabId = args.tab
  const look = async () => act.action === 'open' ? { url: act.url } as Seen : await browser.call('describe', { tabId, ref: 'ref' in act ? act.ref : 0 }) as Seen
  const target = (v: Seen) => act.action === 'press' ? v.focused : v.el
  const now = await look()
  if (blockedSite(now.url, browser.block) || (('url' in act) && blockedSite(act.url, browser.block))) {
    seen(c, step, 'refused: a blocked site')
    return { isError: true, text: 'refused: that is a site the owner blocked, or not a web page' }
  }
  const moved = planned ? offPlan(act, now, planned) : 'ref' in act ? unseenPage(pages.get(tabKeyOf(args, tabId)), now) : undefined
  if (moved) { seen(c, step, 'refused: the page changed'); return { isError: true, text: moved } }
  if ('ref' in act && !now.el) return { isError: true, text: 'that control is no longer on the page: take a new snapshot' }
  const tabKey = tabKeyOf(args, tabId)
  const drafts = typedIn.get(tabKey) ?? []
  const typed = drafts.slice(-5).map(d => `${d.field} = "${d.text.slice(0, 80)}"`)
  const major = majorAct(act, target(now), { typed })
  const sending = !major && sendAct(act, target(now), drafts) ? { url: now.url, control: target(now), key: tabKey, drafts, snapshot: () => snapshotOf(browser, tabId) } : undefined
  const before = act.action === 'navigate' ? await snapshotOf(browser, tabId).catch(unreadPage) : undefined
  const why = major ?? (sending && !await sends.asked(sending) ? `"${target(now)?.name}" sends or posts, and your task did not clearly ask for that` : undefined)
  if (why && !c.o.approve) return { isError: true, text: `refused: ${why}, which needs the owner's yes, and this session cannot ask them` }
  if (why) {
    const no = await ownerYes({ c, browser }, act, tabId, typed, { now, look, target, offPlan: v => !!planned && !!offPlan(act, v, planned) })
    if (no) return no
    if (sending) sends.went(sending)
  }
  const t = target(now)
  const expect = act.action === 'open' || act.action === 'navigate' ? undefined : { host: hostOf(now.url), ...now.doc !== undefined && { doc: now.doc }, role: t?.role, name: t?.name, ...act.action === 'press' && { submits: t?.submits ?? '' }, ...t && fromThePageItself(t) && { ref: t.ref } }
  const r = await browser.call(act.action, { ...act, tabId, expect }) as { tabId?: number }
  if (act.action === 'type') typedIn.set(tabKey, [...drafts, { field: t?.name || 'a field', text: isSecret(t) || await masked(look) ? '(hidden)' : act.text }].slice(-20))
  else if ((major || sending) && !(t && fromThePageItself(t))) typedIn.delete(tabKey)
  seen(c, step, `${hostOf(act.action === 'open' || act.action === 'navigate' ? act.url : now.url)} ok`)
  return { tab: r?.tabId ?? tabId, opened: r?.tabId, before, loads: act.action === 'open' || act.action === 'navigate' || r?.tabId !== undefined, leaving: act.action === 'navigate' && act.url !== now.url ? now.url : undefined }
}

const unreadPage = () => undefined
const MOST_PAGES = 20
export const tabKeyOf = (args: Record<string, unknown>, tab: unknown) => `${args.channel}:${args.thread_ts}:${tab ?? 'new'}`
export function remember(pages: Map<string, KnownPage>, key: string, page: KnownPage | undefined) {
  pages.delete(key)
  if (page) pages.set(key, page)
  const [oldest] = pages.keys()
  if (oldest !== undefined && pages.size > MOST_PAGES) pages.delete(oldest)
}

const masked = async (look: () => Promise<Seen>) => (await look().catch(() => ({ el: { value: '(filled)' } }))).el?.value === '(filled)'

async function ownerYes({ c, browser }: Pick<Kit, 'c' | 'browser'>, act: Act, tabId: unknown, typed: string[], { now, look, target, offPlan }: Look): Promise<Refusal | undefined> {
  const step = TOOL_OF[act.action]
  const pictured = act.action === 'open' || await sendPicture({ c, browser }, act, tabId)
  const line = actCard(act, { url: now.url, el: target(now) }) + (typed.length ? `, after it typed ${typed.join('; ')}` : '') + (pictured ? '' : ' (no picture, so check the tab yourself before you say yes)')
  if (!await c.o.approve!(TOOL_OF[act.action].split(' ')[0]!, line, { site: hostOf(now.url), ...act })) {
    seen(c, step, 'refused: the owner said no')
    return { isError: true, text: 'the owner said no, so nothing was done. Ask them what to do instead.' }
  }
  if (act.action === 'open') return undefined
  const same = (a?: Element, b?: Element) => a?.role === b?.role && a?.name === b?.name && a?.submits === b?.submits
  const after = await look()
  if (hostOf(after.url) !== hostOf(now.url) || blockedSite(after.url, browser.block) || !same(target(after), target(now)) || offPlan(after)) {
    seen(c, step, 'refused: the page changed')
    return { isError: true, text: 'refused: the control or the site changed while the owner decided, so nothing was done. Take a new snapshot.' }
  }
  return undefined
}

async function sendPicture({ c, browser }: Pick<Kit, 'c' | 'browser'>, act: Act, tabId: unknown) {
  try {
    const shot = await browser.call('ref' in act ? 'crop' : 'screenshot', { tabId, ...'ref' in act && { ref: act.ref } }) as { url: string; png: string }
    const png = /^data:image\/png;base64,(.+)$/.exec(shot.png)?.[1]
    if (!png || blockedSite(shot.url, browser.block)) return false
    await c.bot.filesUploadV2({ channel_id: c.o.botDm(), file: Buffer.from(png, 'base64'), filename: `kage-before-${act.action}.png` })
    return true
  } catch { return false }
}
