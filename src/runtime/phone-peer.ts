import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import type { Socket } from 'node:net'
import { netstatPid, procUid } from '../core/phone-peer.ts'

const ROOT = 0
const CHECK_MS = 3000
const OUTPUT_BYTES = 16 * 1024 * 1024

const output = (command: string, args: string[]) => new Promise<string>((done, fail) => {
  execFile(command, args, { encoding: 'utf8', timeout: CHECK_MS, maxBuffer: OUTPUT_BYTES }, (e, stdout) => e ? fail(e) : done(stdout))
})

async function ownerOf(from: number, to: number): Promise<number | undefined> {
  if (process.platform === 'linux') return procUid(await readFile('/proc/net/tcp', 'utf8'), from, to)
  if (process.platform !== 'darwin') return undefined
  const pid = netstatPid(await output('/usr/sbin/netstat', ['-anv', '-p', 'tcp']), from, to)
  if (pid === undefined) return undefined
  const uid = (await output('/bin/ps', ['-o', 'uid=', '-p', String(pid)])).trim()
  return uid ? Number(uid) : undefined
}

export async function fromTailscale(socket: Socket): Promise<boolean> {
  const { remoteAddress, remotePort, localPort } = socket
  if (remoteAddress !== '127.0.0.1' || !remotePort || !localPort) return false
  try {
    return await ownerOf(remotePort, localPort) === ROOT
  } catch (e) {
    console.error('kage phone: could not see who connected:', (e as Error).message)
    return false
  }
}
