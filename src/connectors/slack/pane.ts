import type { FetchFunction, WebClient } from '@slack/web-api'
import { readFileSync } from 'node:fs'
import { localClients, followingHub, type Keep } from './absent.ts'
import { mainChatIn } from '../../runtime/store.ts'
import { LOCAL_DM, type SlackSetup } from '../../core/slack-setup.ts'

type Options = { dir: string; db: string; setup: SlackSetup; keep: Keep; live: (fetch: FetchFunction) => { bot: WebClient; user: WebClient } }

function hubIsOff(dir: string): boolean {
  try { return /^(local|refused) /.test(readFileSync(`${dir}/status`, 'utf8')) } catch { return false }
}

export function paneSlack({ dir, db, setup, keep, live }: Options) {
  const off = () => setup.kind !== 'ready' || hubIsOff(dir)
  const dm = () => mainChatIn(db) ?? LOCAL_DM
  return { off, dm, ...setup.kind === 'ready' ? live(followingHub(off, dm, keep)) : localClients({ dm: dm(), keep }) }
}
