import { execFile } from 'node:child_process'
import type { PullState } from '../core/handled.ts'

const STATES: Record<string, PullState> = { OPEN: 'open', CLOSED: 'closed', MERGED: 'merged' }

export const pullState = (url: string) => new Promise<PullState | undefined>(done => {
  execFile('gh', ['pr', 'view', url, '--json', 'state', '--jq', '.state'], { timeout: 30_000 }, (error, out) => done(error ? undefined : STATES[out.trim()]))
})
