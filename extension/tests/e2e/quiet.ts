import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ownerSession } from './steps.ts'
import type { Snapshot } from '../../../src/core/browser-act.ts'

type Call = (op: string, args: unknown) => Promise<unknown>
type Kit = { call: Call; check: (what: string, ok: boolean, got?: string) => void; base: string }
type Quiet = { left?: boolean; moving?: boolean; said?: string[] }

const SLOW_MS = 1_200, PACE = { most: 3_000, patience: 1_000, still: 600 }

export async function checkQuiet({ call, check, base }: Kit) {
  const server = createServer((_req, res) => void setTimeout(() => res.writeHead(200, { 'access-control-allow-origin': '*' }).end('saved by the server'), SLOW_MS))
  await new Promise<void>(up => server.listen(0, '127.0.0.1', up))
  const slow = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const { tabId } = await call('open', { url: `${base}quiet.html?slow=${encodeURIComponent(slow)}` }) as { tabId: number }
  await new Promise(r => setTimeout(r, 1000))
  const refOf = async (name: string) => ((await call('snapshot', { tabId }) as Snapshot).elements.find(e => e.name === name)!.ref)
  const click = async (name: string) => {
    await call('click', { tabId, ref: await refOf(name), expect: { host: '127.0.0.1', role: 'button', name } })
    return waited()
  }
  const waited = async () => {
    const start = Date.now(), quiet = await call('quiet', { tabId, ...PACE }) as Quiet
    return { ...quiet, ms: Date.now() - start }
  }
  const says = (q: Quiet, words: string) => !!q.said?.includes(words) && !q.moving
  const now = await click('Now'), late = await click('Timer'), served = await click('Server'), faded = await click('Fade'), nothing = await click('Nothing')
  check(`new text is reported at once, beside a clock that never stops (${now.ms} ms)`, says(now, 'saved at once') && now.ms < 1_000, JSON.stringify(now))
  check(`text that a timer brings later is reported (${late.ms} ms)`, says(late, 'saved by a timer'), JSON.stringify(late))
  check(`text from a slow server is reported (${served.ms} ms)`, says(served, 'saved by the server') && served.ms >= SLOW_MS - 200, JSON.stringify(served))
  check(`a panel that fades in is there when the page is quiet (${faded.ms} ms)`, says(faded, 'In the panel'), JSON.stringify(faded))
  check(`a click that does nothing waits its patience and no longer (${nothing.ms} ms)`, !nothing.moving && nothing.ms >= 700 && nothing.ms < 1_500, JSON.stringify(nothing))
  await click('Now')
  const paused = await click('Late')
  check(`a save that starts after a pause and then asks a server is reported (${paused.ms} ms)`, says(paused, 'saved by the server'), JSON.stringify(paused))
  await call('close', { tabId })

  const run = ownerSession(call)
  await checkOneTab({ call, check, base, run, slow })
  await checkPagesThatMove({ call, check, base, run })
  await checkOldText({ call, check, base, run })
  server.close()
}

type Run = ReturnType<typeof ownerSession>
async function refsOn(call: Call, tabId: number) {
  const { elements } = await call('snapshot', { tabId }) as Snapshot
  return (name: string) => elements.find(e => e.name === name)!.ref
}

async function checkOneTab({ call, check, base, run, slow }: Kit & { run: Run; slow: string }) {
  const fresh = await call('open', { url: `${base}quiet.html?slow=${encodeURIComponent(slow)}` }) as { tabId: number }
  await new Promise(r => setTimeout(r, 1000))
  const at = await refsOn(call, fresh.tabId)
  await run('browser_snapshot', { tab: fresh.tabId })
  const first = Date.now()
  await run('browser_type', { tab: fresh.tabId, target: at('Size'), text: 'Large' })
  const firstMs = Date.now() - first, start = Date.now()
  check(`a dropdown pick that changes nothing else answers soon (${firstMs} ms)`, firstMs < 2_000)
  const picked = await run('browser_type', { tab: fresh.tabId, target: at('Plan'), text: 'Max' }), pickMs = Date.now() - start
  check(`a dropdown pick answers with what it brought up (${pickMs} ms)`, picked.text.includes('saved by the server') && pickMs < 4_000, picked.text)
  const moved = await run('browser_steps', { tab: fresh.tabId, steps: [{ do: 'click', target: at('Record') }, { do: 'click', target: at('Now') }] })
  check('an app that moves to another # address stops the steps', moved.isError === true && /another address/.test(moved.text), moved.text)
  const away = await run('browser_steps', { tab: fresh.tabId, steps: [{ do: 'click', target: at('Away') }, { do: 'click', target: at('Now') }] })
  check('a button that opens another page a moment later stops the steps', away.isError === true && /another page/.test(away.text), away.text)
  await call('close', { tabId: fresh.tabId })
}

async function checkPagesThatMove({ call, check, base, run }: Kit & { run: Run }) {
  const go = async () => {
    const { tabId: id } = await call('open', { url: `${base}quiet.html` }) as { tabId: number }
    await new Promise(r => setTimeout(r, 1000))
    await run('browser_snapshot', { tab: id })
    return id
  }
  const [jump, ...saves] = await Promise.all([go(), go(), go(), go()]), at = await refsOn(call, jump)
  const jumped = await run('browser_steps', { tab: jump, steps: [{ do: 'type', target: at('Jump'), text: 'There' }, { do: 'click', target: at('Now') }] })
  check('a dropdown that opens another page a moment later stops the steps', jumped.isError === true && /another page/.test(jumped.text), jumped.text)
  const times: number[] = []
  for (const id of saves) {
    const from = Date.now(), { text } = await run('browser_click', { tab: id, target: at('Save and go') })
    times.push(/"City"/.test(text) ? Date.now() - from : Infinity)
  }
  check(`a page that says it saves and then opens the next one answers with the next one (${times.join(', ')} ms)`, times.every(ms => ms < 5_000))
  const shared = await go()
  const two = ownerSession(call)
  await two('browser_snapshot', { tab: shared })
  const both = await Promise.all([run('browser_click', { tab: shared, target: at('Now') }), two('browser_click', { tab: shared, target: at('Nothing') })])
  check('a session still gets its new text when another session acts on the same tab', /saved at once/.test(both[0].text), both[0].text)
  for (const id of [jump, ...saves, shared]) await call('close', { tabId: id })
}

async function checkOldText({ call, check, base, run }: Kit & { run: Run }) {
  const { tabId: tab } = await call('open', { url: `${base}quiet.html` }) as { tabId: number }
  await new Promise(r => setTimeout(r, 1000))
  await run('browser_snapshot', { tab })
  const at = await refsOn(call, tab)
  const soon = { tabId: tab, ref: at('Soon'), expect: { host: '127.0.0.1', role: 'button', name: 'Soon' } }
  await call('click', soon)
  const covered = await run('browser_click', { tab, target: at('Covered') })
  await new Promise(r => setTimeout(r, 3_500))
  const { text } = await run('browser_click', { tab, target: at('Nothing') })
  check('text that came after a refused click is not credited to a later one', covered.isError === true && !text.includes('Payment failed'), `${covered.text} | ${text}`)
  const frozen = await run('browser_click', { tab, target: at('Freeze') })
  check('a page that freezes for 5 seconds still reports what it says after', frozen.text.includes('done after a freeze'), frozen.text)
  await call('close', { tabId: tab })
}
