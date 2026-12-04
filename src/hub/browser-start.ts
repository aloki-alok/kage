import { rmSync, writeFileSync } from 'node:fs'
import { connectBrowser } from '../connectors/browser.ts'
import { blockList, unreadableBlocks } from '../core/browser.ts'
import type { Config } from '../core/config.ts'
import { PORTS } from '../core/connect.ts'
import { log } from '../runtime/log.ts'
import { screenRecorder } from '../runtime/screen.ts'

export function startBrowser(o: { dir: string; code: string; token?: string | null; browser: NonNullable<Config['connectors']>['browser']; screen: Config['screen'] }) {
  rmSync(`${o.dir}/browser-seen`, { force: true })
  const browser = o.token ? connectBrowser({ token: o.token, port: o.browser?.port || PORTS.browser,
    onPoll: (at, v) => writeFileSync(`${o.dir}/browser-seen`, `${at} ${v ?? ''}`.trim(), { mode: 0o600 }) }) : undefined
  void browser?.listening.then(port => log(`browser on: 127.0.0.1:${port}/browser`), e => log('browser could not listen', e))
  const browserBlock = (o.browser?.block ?? []).join(',')
  for (const e of unreadableBlocks(browserBlock)) log(`connectors.browser.block: "${e}" is not a site, so it blocks nothing`)
  const SCREEN = process.platform === 'darwin' ? screenRecorder({ folder: `${o.dir}/screen`, code: o.code, longSide: o.screen?.shotLongSide || 1280, lookElements: o.screen?.lookElements || 60 }) : undefined
  return { browser, BROWSER_BLOCK: blockList(browserBlock), SCREEN }
}
