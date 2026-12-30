import { elementsResult, type Snapshot } from './browser-act.ts'
import { blockedSite } from './browser.ts'

export type KnownPage = { address: string; controls: string[] }

const MOST_CHARS = 4_000
const LONG_SHARE = 0.6
const sizeOf = (lines: string[]) => lines.reduce((sum, line) => sum + line.length + 1, 0)
const addressOf = (url: string) => url.split('#')[0] ?? url
const targetOf = (line: string) => /^\[\d+\]/.exec(line)?.[0]

export function knownPage(page: Snapshot, block: string[]): KnownPage | undefined {
  if (blockedSite(page.url, block)) return undefined
  return { address: addressOf(page.url), controls: elementsResult(page, block).split('\n').slice(1) }
}

function changedLines(known: KnownPage, now: KnownPage): string[] {
  const had = new Set(known.controls), targets = new Set(now.controls.map(targetOf))
  const gone = known.controls.map(targetOf).filter(target => target && !targets.has(target))
  return [...now.controls.filter(line => !had.has(line)), ...gone.length ? [`gone: ${gone.join(', ')}`] : []]
}

export function actAnswer({ page, block, known }: { page: Snapshot; block: string[]; known?: KnownPage }): { text: string; known?: KnownPage } {
  const now = knownPage(page, block)
  if (!now) return { text: 'The tab is now on a site the owner blocked, or not on a web page, so its controls are not shown.' }
  const changes = known?.address === now.address ? changedLines(known, now) : undefined
  if (changes && !changes.length) return { text: 'No control changed on the page. Its text may have (browser_read), or a new tab may have opened (browser_tabs).', known: now }
  const onlyChanges = changes && sizeOf(changes) < LONG_SHARE * sizeOf(now.controls) ? changes : undefined
  const [heading = ''] = elementsResult({ ...page, elements: [] }, block).split('\n')
  const { shown, missing } = wholeLines(onlyChanges ?? now.controls)
  const text = [
    onlyChanges ? `Only what changed since you last saw it. ${heading}` : heading,
    ...shown,
    ...missing ? [`(${missing} more ${missing === 1 ? 'line' : 'lines'} not shown: browser_snapshot lists them all)`] : [],
  ].join('\n')
  return missing ? { text } : { text, known: now }
}

function wholeLines(lines: string[]): { shown: string[]; missing: number } {
  let room = MOST_CHARS
  const end = lines.findIndex(line => (room -= line.length + 1) < 0)
  const shown = end < 0 ? lines : lines.slice(0, end)
  return { shown, missing: lines.length - shown.length }
}
