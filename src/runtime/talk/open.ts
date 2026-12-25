import { execFile } from 'node:child_process'
import { basename } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { OpenTarget } from '../../core/talk-open.ts'

type Run = (command: string, args: string[]) => Promise<string>
type Front = { name: string; file: string }
const OPEN_MS = 8_000
const runHere: Run = async (command, args) => (await promisify(execFile)(command, args, { timeout: OPEN_MS })).stdout
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const unread = () => undefined

export function macOpener({ run = runHere, everyMs = 150, mostMs = 3_000 }: { run?: Run; everyMs?: number; mostMs?: number } = {}) {
  async function readFront(): Promise<Front | undefined> {
    const told = await run('lsappinfo', ['info', (await run('lsappinfo', ['front'])).trim()])
    const name = /^"([^"]+)"/.exec(told)?.[1]
    return name === undefined ? undefined : { name, file: basename(/bundle path="([^"]+)"/.exec(told)?.[1] ?? '', '.app') }
  }
  const front = () => readFront().catch(unread)

  return async ({ app, url }: OpenTarget): Promise<string> => {
    await run('open', [...app ? ['-a', app] : [], ...url ? [url] : []])
    if (!app) return `${url} was opened in the browser on the Mac.`
    const isIt = (now: Front | undefined) => now !== undefined && [now.name, now.file].some(n => plain(n) === plain(app))
    const until = Date.now() + mostMs
    let now = await front()
    while (!isIt(now) && Date.now() < until) { await sleep(everyMs); now = await front() }
    if (isIt(now)) return url ? `${url} was opened in ${app}, which is in front on the Mac.` : `${app} is open and in front on the Mac.`
    return `${app} was opened.${now ? ` The app in front on the Mac now is ${now.name}.` : ''}`
  }
}
