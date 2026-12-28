import type { openLedgers } from '../runtime/ledger.ts'
import { kageletListRows, kageletsDir, readKagelets } from '../runtime/kagelets/files.ts'

export type Shelves = { DIR: string; ledgers: ReturnType<typeof openLedgers> }

export function kageletShelves({ DIR, ledgers }: Shelves, now: number, running?: ReadonlySet<string>) {
  const files = readKagelets(kageletsDir(DIR))
  return { kagelets: kageletListRows(files, ledgers, now, false, running), archivedKagelets: kageletListRows(files, ledgers, now, true, running) }
}
