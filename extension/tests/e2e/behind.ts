import type { Page, Tab } from '../../../src/core/browser.ts'
import type { Snapshot } from '../../../src/core/browser-act.ts'

type Kit = { call: (op: string, args: unknown) => Promise<unknown>; check: (what: string, ok: boolean, got?: string) => void; base: string; owners: number }
type Acted = { tabId?: number; error?: string }
const settle = (ms = 500) => new Promise(r => setTimeout(r, ms))

export async function checkBehindTheOwner({ call, check, base, owners }: Kit) {
  const tabs = async () => await call('tabs', {}) as Tab[]
  const ownerInFront = async () => (await tabs()).some(t => t.id === owners && t.active)
  const look = async (tabId: number) => await call('snapshot', { tabId }) as Snapshot
  const names = async (tabId: number) => (await look(tabId)).elements.map(e => e.name)
  const out = async (tabId: number) => (await call('read', { tabId }) as Page).text.split('\n')[0]!
  const tried = (op: string, args: Record<string, unknown>) => call(op, args).then(r => r as Acted, (e: Error): Acted => ({ error: e.message }))
  const click = async (tabId: number, name: string) => tried('click', { tabId, ref: (await look(tabId)).elements.find(e => e.name === name)!.ref })
  const open = async (query = '') => { const { tabId } = await call('open', { url: `${base}behind.html${query}` }) as { tabId: number }; await settle(); return tabId }

  const tab = await open()
  check('a tab behind the owner draws, so lazy content is there', (await names(tab)).includes('Lazy'), String(await names(tab)))
  await click(tab, 'Draw next'); await settle()
  check('a step the page draws after a click appears', (await names(tab)).includes('Next step'), String(await names(tab)))
  const shot = await call('screenshot', { tabId: tab }) as { url: string; png: string }
  check('a tab behind the owner can be pictured', shot.url.endsWith('behind.html') && shot.png.length > 5_000, shot.url)

  const began = Date.now(), asked = await click(tab, 'Ask first')
  check('a click that opens a dialog answers at once', !asked.error && Date.now() - began < 3_000, asked.error)
  const [box, ...rest] = (await look(tab)).elements
  check('the dialog is the only control', box?.role === 'dialog' && box.name === 'Really go?' && !rest.length, JSON.stringify(box))
  check('no other step runs under a dialog', /dialog is open/.test((await tried('click', { tabId: tab, ref: 1 })).error ?? ''))
  check('a yes for another dialog is refused', !!(await tried('press', { tabId: tab, key: 'Enter', expect: { host: '127.0.0.1', role: 'dialog', name: 'Delete all?' } })).error)
  await call('press', { tabId: tab, key: 'Enter' }); await settle()
  check('Enter accepts the dialog', await out(tab) === 'said true', await out(tab))
  await click(tab, 'Ask first'); await call('press', { tabId: tab, key: 'Escape' }); await settle()
  check('Escape dismisses the dialog', await out(tab) === 'said false', await out(tab))

  for (const [name, query] of [['Child', '?child'], ['Script tab', '?script']] as const) {
    const { tabId } = await click(tab, name); await settle()
    check(`${name}: the new tab is named, and the owner stays in front`, !!tabId && (await look(tabId)).url.endsWith(query) && await ownerInFront(), String(tabId))
  }
  const fading = await open('?fade')
  check('a cover that goes away is waited out', !(await click(fading, 'Fading')).error && await out(fading) === 'faded', await out(fading))
  check('a cover that stays is named', /Cookie wall/.test((await click(tab, 'Under wall')).error ?? ''))

  const ownersUrl = (await look(owners)).url, sent = await call('navigate', { tabId: owners, url: `${base}page.html?elsewhere` }) as Acted
  check("the owner's own tab is never sent elsewhere", !!sent.tabId && sent.tabId !== owners && (await look(owners)).url === ownersUrl && await ownerInFront())
  check("the owner's own tab is never closed", !!(await tried('close', { tabId: owners })).error && await ownerInFront())
  await call('close', { tabId: sent.tabId })
  check('a tab Kage opened can be closed', !(await tabs()).some(t => t.id === sent.tabId))

  const leaving = await open('?leave')
  await click(leaving, 'Plain')
  await call('navigate', { tabId: leaving, url: `${base}page.html?gone` }); await settle()
  check('a leave-page dialog is shown, and the owner stays in front', (await look(leaving)).elements[0]?.role === 'notice' && await ownerInFront())
  await call('press', { tabId: leaving, key: 'Enter' }); await settle(800)
  check('accepting it leaves the page', (await look(leaving)).url.endsWith('?gone'), (await look(leaving)).url)
}
