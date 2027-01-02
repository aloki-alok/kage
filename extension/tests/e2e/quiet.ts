import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Snapshot } from '../../../src/core/browser-act.ts'

type Call = (op: string, args: unknown) => Promise<unknown>
type Kit = { call: Call; check: (what: string, ok: boolean, got?: string) => void; base: string }
type Quiet = { left?: boolean; moving?: boolean; said?: string[] }

const SLOW_MS = 1_200

export async function checkQuiet({ call, check, base }: Kit) {
  const server = createServer((_req, res) => void setTimeout(() => res.writeHead(200, { 'access-control-allow-origin': '*' }).end('saved by the server'), SLOW_MS))
  await new Promise<void>(up => server.listen(0, '127.0.0.1', up))
  const slow = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const { tabId } = await call('open', { url: `${base}quiet.html?slow=${encodeURIComponent(slow)}` }) as { tabId: number }
  await new Promise(r => setTimeout(r, 1000))
  const click = async (name: string) => {
    const page = await call('snapshot', { tabId }) as Snapshot
    await call('click', { tabId, ref: page.elements.find(e => e.name === name)!.ref, expect: { host: '127.0.0.1', role: 'button', name } })
    const start = Date.now(), quiet = await call('quiet', { tabId, most: 3_000, patience: 1_000 }) as Quiet
    return { ...quiet, ms: Date.now() - start }
  }
  const says = (q: Quiet, words: string) => !!q.said?.includes(words) && !q.moving
  const now = await click('Now'), late = await click('Timer'), served = await click('Server'), faded = await click('Fade'), nothing = await click('Nothing')
  check(`new text is reported at once, beside a clock that never stops (${now.ms} ms)`, says(now, 'saved at once') && now.ms < 500, JSON.stringify(now))
  check(`text that a timer brings later is reported (${late.ms} ms)`, says(late, 'saved by a timer'), JSON.stringify(late))
  check(`text from a slow server is reported (${served.ms} ms)`, says(served, 'saved by the server') && served.ms >= SLOW_MS - 200, JSON.stringify(served))
  check(`a panel that fades in is there when the page is quiet (${faded.ms} ms)`, says(faded, 'In the panel'), JSON.stringify(faded))
  check(`a click that does nothing waits its patience and no longer (${nothing.ms} ms)`, !nothing.moving && nothing.ms >= 700 && nothing.ms < 1_500, JSON.stringify(nothing))
  await call('close', { tabId })
  server.close()
}
