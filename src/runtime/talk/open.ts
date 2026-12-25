import { execFile } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { OpenTarget } from '../../core/talk-open.ts'

type Run = (command: string, args: string[]) => Promise<string>
const OPEN_MS = 8_000
const runHere: Run = async (command, args) => (await promisify(execFile)(command, args, { timeout: OPEN_MS })).stdout

export function macOpener({ run = runHere, everyMs = 150, mostMs = 3_000 }: { run?: Run; everyMs?: number; mostMs?: number } = {}) {
  const front = async () => /^"([^"]+)"/.exec(await run('lsappinfo', ['info', '-only', 'name', (await run('lsappinfo', ['front'])).trim()]))?.[1]

  return async ({ app, url }: OpenTarget): Promise<string> => {
    await run('open', [...app ? ['-a', app] : [], ...url ? [url] : []])
    if (!app) return `${url} was opened in the browser on the Mac.`
    const until = Date.now() + mostMs
    let now = await front()
    while (now?.toLowerCase() !== app.toLowerCase() && Date.now() < until) { await sleep(everyMs); now = await front() }
    if (now?.toLowerCase() === app.toLowerCase()) return url ? `${url} is open in ${now}, in front on the Mac.` : `${now} is open and in front on the Mac.`
    return `${app} was opened.${now ? ` The app in front on the Mac now is ${now}.` : ''}`
  }
}
