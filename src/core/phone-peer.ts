const loopbackHex = (port: number) => `0100007F:${port.toString(16).toUpperCase().padStart(4, '0')}`
const PID = /:(\d+)\s+[0-9a-f]{5}\s+[0-9a-f]{8}\s/

export function procUid(table: string, from: number, to: number): number | undefined {
  const rows = table.split('\n').map(line => line.trim().split(/\s+/))
  const row = rows.find(f => f[1] === loopbackHex(from) && f[2] === loopbackHex(to) && f[3] === '01')
  return row?.[7] === undefined ? undefined : Number(row[7])
}

export function netstatPid(output: string, from: number, to: number): number | undefined {
  const line = output.split('\n').find(l => {
    const [proto, , , local, foreign] = l.split(/\s+/)
    return proto === 'tcp4' && local === `127.0.0.1.${from}` && foreign === `127.0.0.1.${to}`
  })
  const pid = PID.exec(line ?? '')?.[1]
  return pid === undefined ? undefined : Number(pid)
}
