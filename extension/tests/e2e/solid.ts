import type { Snapshot } from '../../../src/core/browser-act.ts'
import type { Page } from '../../../src/core/browser.ts'
import { ownerSession } from './steps.ts'

type Call = (op: string, args: unknown) => Promise<unknown>
type Kit = { call: Call; check: (what: string, ok: boolean, got?: string) => void; base: string }
type Opened = { tab: number; at: (name: string) => number }

export async function checkSolid({ call, check, base }: Kit) {
  const run = ownerSession(call)
  const open = async (): Promise<Opened> => {
    const { tabId: tab } = await call('open', { url: `${base}solid.html` }) as { tabId: number }
    await new Promise(r => setTimeout(r, 1000))
    const page = await call('snapshot', { tabId: tab }) as Snapshot
    await run('browser_snapshot', { tab })
    return { tab, at: name => page.elements.find(e => e.name === name)!.ref }
  }
  const out = async (tab: number) => (await call('read', { tabId: tab }) as Page).text.split('\n')[0]!.trim()
  const valueOf = async (p: Opened, name: string) => (await call('snapshot', { tabId: p.tab }) as Snapshot).elements.find(e => e.name === name)?.value
  const type = (target: number, text: string) => ({ do: 'type', target, text }), click = (target: number) => ({ do: 'click', target })
  const steps = (p: Opened, ...list: unknown[]) => run('browser_steps', { tab: p.tab, steps: list })

  const taken = await open()
  const spilled = await steps(taken, type(taken.at('Message'), 'see you at 5'), type(taken.at('Coupon'), 'SAVE50'))
  check('text for a field that turned off goes nowhere', spilled.isError === true && (await valueOf(taken, 'Message')) === 'see you at 5', `${spilled.text} | ${await valueOf(taken, 'Message')}`)

  const slow = await open()
  const stored = await steps(slow, type(slow.at('Title'), 'Notes'), click(slow.at('Store')))
  check('a button that is off for a moment is clicked once it is on', !stored.isError && (await out(slow.tab)) === 'stored', `${stored.text} | ${await out(slow.tab)}`)

  const shut = await open()
  const pressed = await run('browser_click', { tab: shut.tab, target: shut.at('Shut') }), kept = await run('browser_type', { tab: shut.tab, target: shut.at('Fixed'), text: 'new' })
  check('a button that is off is not reported as clicked', pressed.isError === true && (await out(shut.tab)) === 'ready', pressed.text)
  check('a read-only field is not reported as typed', kept.isError === true && (await valueOf(shut, 'Fixed')) === 'kept', kept.text)

  const leave = await open()
  const byField = await steps(leave, type(leave.at('Email'), 'asha@example.com'), { do: 'press', key: 'Enter' })
  check('Enter in a field waits for the owner when its form deletes something', byField.isError === true && /Delete account/.test(byField.text) && (await out(leave.tab)) === 'ready', byField.text)
  const byBox = await steps(leave, click(leave.at('Sure')), { do: 'press', key: 'Enter' })
  check('Enter on a checkbox waits for the owner too', byBox.isError === true && /Delete account/.test(byBox.text) && (await out(leave.tab)) === 'ready', byBox.text)

  const mail = await open()
  const sent = await steps(mail, type(mail.at('Write a message'), 'I quit'), type(mail.at('Subject'), 'Today'), click(mail.at('')))
  check('a button with no name after a message and a subject counts as a send', sent.isError === true && (await out(mail.tab)) === 'ready', sent.text)

  const ask = await open()
  const halfway = await run('browser_click', { tab: ask.tab, target: ask.at('Ask first') })
  check('a dialog halfway through a click is not reported as a finished click', halfway.isError === true && /did not finish/.test(halfway.text), halfway.text)
  await run('browser_press_key', { tab: ask.tab, key: 'Escape' })

  const late = await open()
  const both = await steps(late, click(late.at('Add member')), click(late.at('Continue')))
  check('what the page said after an earlier step is in the answer', /that member was not added/.test(both.text) && /continued/.test(both.text), both.text)

  const plan = await open(), start = Date.now()
  const picked = await run('browser_type', { tab: plan.tab, target: plan.at('Tier'), text: 'Pro' })
  check(`a dropdown that opens a dialog answers at once (${Date.now() - start} ms)`, !picked.isError && Date.now() - start < 8_000 && /Tier changed/.test(picked.text), picked.text)
  await run('browser_press_key', { tab: plan.tab, key: 'Enter' })

  const moved = await open(), old = moved.at('Store')
  await call('navigate', { tabId: moved.tab, url: `${base}solid.html?again` })
  await new Promise(r => setTimeout(r, 1000))
  await call('snapshot', { tabId: moved.tab })
  const stale = await run('browser_click', { tab: moved.tab, target: old })
  check('one click with a number from the page before is refused', stale.isError === true && /another page/.test(stale.text) && (await out(moved.tab)) === 'ready', stale.text)
}
