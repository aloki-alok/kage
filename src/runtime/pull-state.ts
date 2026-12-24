import { execFile } from 'node:child_process'
import type { PullState } from '../core/handled.ts'
import { log } from './log.ts'

const STATES: Record<string, PullState> = { OPEN: 'open', CLOSED: 'closed', MERGED: 'merged' }
let toldFailing = false

export const pullState = (url: string) => new Promise<PullState | undefined>(done => {
  execFile('gh', ['pr', 'view', url, '--json', 'state', '--jq', '.state'], { timeout: 30_000 }, (error, out) => {
    if (error && !toldFailing) log('could not read a pull request with gh, so questions that wait on one stay open', error.code ?? '')
    toldFailing = error !== null
    done(error ? undefined : STATES[out.trim()])
  })
})
