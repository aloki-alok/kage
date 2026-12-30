import { DatabaseSync } from 'node:sqlite'

const BUSY_WAIT_MS = 5000

export function openDb(path: string) {
  const db = new DatabaseSync(path, { timeout: BUSY_WAIT_MS })
  db.exec('pragma journal_mode = wal')
  return db
}

export const openReadOnly = (path: string) => new DatabaseSync(path, { readOnly: true, timeout: BUSY_WAIT_MS })

export function readDb<T>(path: string, empty: T, read: (db: DatabaseSync) => T): T {
  try {
    const db = openReadOnly(path)
    try { return read(db) } finally { db.close() }
  } catch { return empty }
}
