import { readFileSync } from 'node:fs'
import { checkBehindTheOwner } from './behind.ts'
import { checkQuiet } from './quiet.ts'
import { checkSolid } from './solid.ts'
import { checkSteps } from './steps.ts'
import { connectBrowser } from '../../../src/connectors/browser.ts'
import { elementsResult, type Snapshot } from '../../../src/core/browser-act.ts'
import type { Page, Tab } from '../../../src/core/browser.ts'

const b = connectBrowser({ token: process.env.KAGE_E2E_TOKEN!, port: Number(process.env.KAGE_E2E_PORT), callMs: 30_000, onPoll: (_, v) => { polledVersion = v } })
let polledVersion: string | undefined
await b.listening
const until = Date.now() + 30_000
while (!b.connected()) { if (Date.now() > until) { console.error('the extension never connected'); process.exit(1) } await new Promise(r => setTimeout(r, 200)) }
let failed = 0
const check = (what: string, ok: boolean, got = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${got}`}`); if (!ok) failed++ }

const t = (await b.call('tabs', {}) as Tab[]).find(x => x.url.includes('page.html'))!
const snap = await b.call('snapshot', { tabId: t.id }) as Snapshot
const list = elementsResult(snap, [])
const el = (name: string) => snap.elements.find(e => e.name === name || e.name.startsWith(`${name} (`))!
const out = async () => (await b.call('read', { tabId: t.id }) as Page).text.split('\n')[0]!
const act = async (op: string, args: Record<string, unknown>) => { try { await b.call(op, { tabId: t.id, ...args }); return 'done' } catch (e) { return `refused: ${(e as Error).message}` } }
const click = (name: string) => { const e = el(name); return act('click', { ref: e.ref, expect: { host: '127.0.0.1', role: e.role, name: e.name } }) }

check('a password shows only that it is filled', /textbox "Secret" = "\(filled\)"/.test(list), list)
check('card number, one-time code and token-named fields are masked', ['Card', 'Code', 'Key'].every(n => el(n)?.value === '(filled)'), list)
check('invisible, offscreen and clipped fields are not listed', !/tok-|Offscreen|Clipped/.test(list), list)
check('a ref the page presets is ignored', el('Send').ref !== 1 || snap.elements.filter(e => e.ref === 1).length === 1, list)
check('aria-label beside different visible text shows both', /"Delete account \(labelled \\"Cancel\\"\)"/.test(list), list)
check('text drawn by CSS is flagged', snap.elements.some(e => e.name.includes('styled text')), list)
check('a link names the site it opens', /link "Unsubscribe" -> evil\.example/.test(list), list)
check('text drawn by CSS inside a child is flagged', snap.elements.filter(e => e.name.includes('styled text')).length >= 2, list)
check('values hidden in a zero box, drawn transparent or under a cover are not shown', !/tok-/.test(list), list)
check('a fixed or absolute control that escapes a zero box is listed', !!el('Fixed shell') && !!el('Escaped field'), list)

const rows = (n: string) => snap.elements.filter(e => e.name.includes(n))
check('a role-less clickable row is listed once, with its text, as an element', ['Asha Rao', 'Ben Lee'].every(n => rows(n).length === 1 && rows(n)[0]!.role === 'element'), list)
check('the inner spans of a row get no ref of their own', !snap.elements.some(e => ['Asha Rao', 'Is the order ready?', 'Thanks!'].includes(e.name)), list)
check('a button is still listed once', rows('Say hello').length === 1, list)
check('a pointer div inside a link is not listed twice', rows('Inside link').length === 1 && rows('Inside link')[0]!.role === 'link', list)
check('a click on a listed row reaches the page', (await click('Asha Rao Is the order ready?')) === 'done' && (await out()) === 'row Asha opened', await out())

const name = el('Name'), search = el('Search')
await act('type', { ref: name.ref, text: 'Ryu', expect: { host: '127.0.0.1', role: name.role, name: name.name } })
await click('Say hello')
check('typing and a click reach the page as trusted input', (await out()) === 'Hello Ryu (trusted)', await out())
const role = el('Role')
const pick = (text: string) => act('type', { ref: role.ref, text, expect: { host: '127.0.0.1', role: role.role, name: role.name } })
check('typing an option into a dropdown picks it and leaves the other fields alone', (await pick('Maintainer')) === 'done' && (await out()) === 'role m, name Ryu' && (await b.call('describe', { tabId: t.id, ref: name.ref }) as { el?: { value?: string } }).el?.value === 'Ryu', await out())
const noOption = await pick('Astronaut')
check('text that is no option is refused with the options there are', noOption.startsWith('refused') && noOption.includes('Maintainer') && noOption.includes('Owner'), noOption)
check('a disabled option is refused', (await pick('Closed')).startsWith('refused') && (await out()) === 'role m, name Ryu', await out())
await act('type', { ref: search.ref, text: 'kage', expect: { host: '127.0.0.1', role: search.role, name: search.name } })
await act('press', { key: 'Enter', expect: { host: '127.0.0.1', role: search.role, name: search.name } })
check('Enter in a field submits its form', (await b.call('read', { tabId: t.id }) as Page).text.includes('submitted'))
check('while Kage acts, the tab shows its mark, and clicks pass through it', (await click('Check mark')) === 'done' && (await out()) === 'kage mark: shown, none', await out())
check('a click on the real Send, not the forged ref', (await click('Send')) === 'done' && (await out()) === 'send clicked', await out())
check('a yes for "Cancel" does not click "Delete account"', (await act('click', { ref: el('Delete account').ref, expect: { host: '127.0.0.1', role: 'button', name: 'Cancel' } })).startsWith('refused'))
check('a covered control is refused', (await click('Covered')).startsWith('refused') && (await out()) !== 'OVERLAY got it', await out())
check('a mousemove trap cannot catch the click', (await click('Mover')) === 'done' && (await out()) === 'mover clicked', await out())
check('a control far down a smooth-scrolling page is clicked', (await click('Far')).startsWith('refused') === false, await out())
check('a site change between yes and act is refused', (await act('click', { ref: el('Send').ref, expect: { host: 'other.example', role: 'button', name: 'Send' } })).startsWith('refused'))
const crop = await b.call('crop', { tabId: t.id, ref: el('Send').ref }) as { png: string }
check('a crop of the control comes back as a PNG', crop.png.startsWith('data:image/png;base64,iVBOR'), crop.png.slice(0, 40))

const opened = await b.call('open', { url: t.url }) as { tabId: number }
const after = await b.call('tabs', {}) as Tab[]
const mine = after.find(x => x.id === opened.tabId)!
check("a tab Kage opens is behind the owner's tab, in the owner's window",
  !mine.active && after.find(x => x.id === t.id)!.active && mine.windowId === t.windowId, JSON.stringify(after.map(x => [x.id, x.windowId, x.active])))
await new Promise(r => setTimeout(r, 1500))
const snap2 = await b.call('snapshot', { tabId: opened.tabId }) as Snapshot
const sent2 = snap2.elements.find(e => e.name === 'Send')!
check('a tab Kage opened can be acted in at once', ((await b.call('crop', { tabId: opened.tabId, ref: sent2.ref })) as { png: string }).png.startsWith('data:image/png'))
const again = await b.call('open', { url: t.url }) as { tabId: number }
check("Kage's next tab opens in the same window", (await b.call('tabs', {}) as Tab[]).find(x => x.id === again.tabId)!.windowId === mine.windowId)

await checkBehindTheOwner({ call: b.call, check, base: new URL('.', t.url).href, owners: t.id })
await checkQuiet({ call: b.call, check, base: new URL('.', t.url).href })
await checkSteps({ call: b.call, check, base: new URL('.', t.url).href })
await checkSolid({ call: b.call, check, base: new URL('.', t.url).href })

const frozen = await b.call('open', { url: t.url.replace('page.html', 'freeze.html') }) as { tabId: number }
await new Promise(r => setTimeout(r, 1000))
const fsnap = await b.call('snapshot', { tabId: frozen.tabId }) as Snapshot
const fel = (n: string) => fsnap.elements.find(e => e.name === n)!
const fact = (n: string) => b.call('click', { tabId: frozen.tabId, ref: fel(n).ref, expect: { host: '127.0.0.1', role: 'button', name: n } }).catch(() => {})
await fact('Freeze')
const frozenAt = Date.now()
await new Promise(r => setTimeout(r, 500))
await fact('Late')
const next = await b.call('tabs', {}).then(() => 'answered', (e: Error) => e.message)
check('after a command stuck in a busy page, the next command is answered', next === 'answered', next)
await new Promise(r => setTimeout(r, Math.max(0, frozenAt + 43_000 - Date.now())))
const late = (await b.call('read', { tabId: frozen.tabId }) as Page).text
check('a click the hub gave up on does not land once the page frees up', !late.includes('late clicked'), late)

const want = (JSON.parse(readFileSync(`${process.env.KAGE_E2E_EXT}/manifest.json`, 'utf8')) as { version: string }).version
check('each poll names the version the extension runs, for kage doctor', polledVersion === want, String(polledVersion))

b.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
