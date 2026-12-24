import { test } from 'node:test'
import assert from 'node:assert/strict'
import { netstatPid, procUid } from '../phone-peer.ts'

const PROC = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:225F 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 111 1 0 100 0 0 10 0
   1: 0100007F:C36F 0100007F:225F 01 00000000:00000000 00:00000000 00000000     0        0 222 1 0 20 4 30 10 -1
   2: 0100007F:225F 0100007F:C36F 01 00000000:00000000 00:00000000 00000000  1000        0 333 1 0 20 4 30 10 -1
   3: 0100007F:C370 0100007F:225F 01 00000000:00000000 00:00000000 00000000  1000        0 444 1 0 20 4 30 10 -1
`

test('on Linux the far end of a connection is owned by whoever /proc says opened it', () => {
  assert.equal(procUid(PROC, 50031, 8799), 0)
  assert.equal(procUid(PROC, 50032, 8799), 1000)
  assert.equal(procUid(PROC, 50033, 8799), undefined)
  assert.equal(procUid(PROC, 8799, 50033), undefined)
})

const NETSTAT = `Active Internet connections (including servers)
Proto Recv-Q Send-Q  Local Address          Foreign Address        (state)          rxbytes      txbytes  rhiwat  shiwat          process:pid    state  options           gencnt    flags   flags1 usecnt rtncnt fltrs
tcp4       0      0  127.0.0.1.8799         127.0.0.1.50031        ESTABLISHED        28604          111  394368  146988             node:86164  00102 00000104 0000000001db3076 00000081 01000800      2      0 000000
tcp4       0      0  127.0.0.1.50031        127.0.0.1.8799         ESTABLISHED          274        14146  408256  146988 io.tailscale.ipn:1358   00182 00000008 0000000001db3075 00000080 04000900      2      0 000000
tcp4       0      0  127.0.0.1.50032        127.0.0.1.8799         ESTABLISHED          274        14146  408256  146988  Some App Helper:77   00182 00000008 0000000001db3075 00000080 04000900      2      0 000000
`

test('on a Mac the far end of a connection is the process netstat names', () => {
  assert.equal(netstatPid(NETSTAT, 50031, 8799), 1358)
  assert.equal(netstatPid(NETSTAT, 50032, 8799), 77)
  assert.equal(netstatPid(NETSTAT, 50033, 8799), undefined)
  assert.equal(netstatPid(NETSTAT, 8799, 50033), undefined)
})
