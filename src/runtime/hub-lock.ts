import { closeSync, openSync, statSync, unlinkSync } from 'node:fs'
import { connect, createServer, type Server, type Socket } from 'node:net'

const listen = (path: string, onClient: (c: Socket) => void) => new Promise<NodeJS.ErrnoException | Server>(r => {
  const s = createServer(onClient)
  s.once('error', r).listen(path, () => { s.unref(); r(s) })
})
export const lockHeld = (path: string) => new Promise<boolean>(r => {
  const c = connect(path)
  c.once('connect', () => { c.destroy(); r(true) }).once('error', () => r(false))
})

export const hubLock = async (path: string): Promise<boolean> => !!await takeLock(path)

export async function takeLock(path: string, onClient: (c: Socket) => void = c => c.end()): Promise<Server | undefined> {
  const taking = `${path}.taking`
  let mine = false
  try {
    for (let i = 0; i < 50; i++) {
      const e = await listen(path, onClient)
      if ('listening' in e) return e
      if (e.code !== 'EADDRINUSE' && e.code !== 'EEXIST') throw e
      if (await lockHeld(path)) return undefined
      try { closeSync(openSync(taking, 'wx')); mine = true } catch {
        try { if (Date.now() - statSync(taking).mtimeMs > 5000) unlinkSync(taking) } catch {}
        await new Promise(r => setTimeout(r, 100))
        continue
      }
      if (await lockHeld(path)) return undefined
      try { unlinkSync(path) } catch {}
    }
    throw new Error(`could not take the hub lock ${path}`)
  } finally {
    if (mine) try { unlinkSync(taking) } catch {}
  }
}
