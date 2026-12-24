import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HostSnapshot, Metric } from '../host.ts'
import type { ResourceGroup } from '../host-groups.ts'
import { memArgs, memLines, ranked } from '../mem-view.ts'

const group = (name: string, residentBytes: number, cpu?: number): ResourceGroup => ({
  kind: 'app', name, evidence: [], processes: [{ pid: 100, startedAt: 's' }], residentBytes, ...(cpu !== undefined && { cpuPercentOfOneCpu: cpu }),
  startedAt: 's', listening: [], clients: 0, activity: { state: 'observed', windowMs: 1000, text: 'busy' },
})
const GiB = 1024 ** 3

test('mem takes --sort memory or cpu, --limit from 1 to 100, and --interval only on watch', () => {
  assert.deepEqual(memArgs([], 'show'), { sort: 'memory', limit: 8, intervalMs: 5000 })
  assert.deepEqual(memArgs(['--sort', 'cpu', '--limit', '3'], 'show'), { sort: 'cpu', limit: 3, intervalMs: 5000 })
  assert.deepEqual(memArgs(['--interval', '2s'], 'watch'), { sort: 'memory', limit: 8, intervalMs: 2000 })
  assert.deepEqual(memArgs(['--interval', '1m'], 'watch'), { sort: 'memory', limit: 8, intervalMs: 60_000 })
  for (const bad of [['--sort', 'disk'], ['--limit', '0'], ['--limit', '101'], ['--limit', 'x'], ['--sort'], ['--interval', '2s'], ['--what']])
    assert.ok('error' in memArgs(bad, 'show'), JSON.stringify(bad))
  for (const bad of [['--interval', '500ms'], ['--interval', '0s'], ['--interval', '2h'], ['--interval']])
    assert.ok('error' in memArgs(bad, 'watch'), JSON.stringify(bad))
})

test('groups rank by memory or by cpu, an unknown cpu last, and stop at the limit', () => {
  const all = [group('small', 1 * GiB, 90), group('big', 3 * GiB, 5), group('mid', 2 * GiB), group('busy', 1 * GiB, 120)]
  assert.deepEqual(ranked(all, 'memory', 2).map(g => g.name), ['big', 'mid'])
  assert.deepEqual(ranked(all, 'cpu', 10).map(g => g.name), ['busy', 'small', 'big', 'mid'])
  assert.deepEqual(all.map(g => g.name), ['small', 'big', 'mid', 'busy'])
})

const metric = (value: number): Metric => ({ value, unit: 'bytes', source: 'fixture' })
const snap: HostSnapshot = {
  schema: 1, host: 'box', boot: undefined, sampledAt: '2026-12-07T00:00:00Z', intervalMs: 1000, dataVolume: '/', status: 'ok',
  pressure: { level: 'normal', because: [] }, processes: [], probes: [], collectionMs: 5,
  metrics: { totalRam: metric(8 * GiB), availableRam: metric(4 * GiB), compressedRam: metric(0), osPressure: metric(0), swapUsed: metric(0), load1: metric(1), logicalCpus: metric(4), freeDisk: metric(50 * GiB), swapInRate: metric(0), swapOutRate: metric(0), diskReadRate: metric(0), diskWriteRate: metric(0), cpuBusy: metric(10) },
}

test('the screen opens with the verdict, lists groups in the asked order, and fits a narrow terminal', () => {
  const groups = [group('editor', 1 * GiB, 80), group('browser', 3 * GiB, 2)]
  const wide = memLines({ snap, groups, containers: [], failed: [], home: '/home/me', width: 200, sort: 'cpu', limit: 8 })
  assert.match(wide[0]!, /^No pressure observed on box, over 1\.0 s\./)
  const names = wide.filter(l => /editor|browser/.test(l)).map(l => /editor|browser/.exec(l)![0])
  assert.deepEqual(names, ['editor', 'browser'])
  assert.ok(wide.some(l => /by CPU/.test(l)))
  const narrow = memLines({ snap, groups, containers: [], failed: [], home: '/home/me', width: 40, sort: 'memory', limit: 1 })
  assert.ok(narrow.every(l => l.length <= 40), narrow.find(l => l.length > 40) ?? '')
  assert.ok(narrow.some(l => l.includes('browser')) && !narrow.some(l => l.includes('editor')))
  const deep = { ...group('vite', 1 * GiB), folder: `/home/me/${'nested/'.repeat(30)}app`, listening: [5173] }
  const piped = memLines({ snap, groups: [deep], containers: [], failed: [], home: '/home/me', width: Infinity, sort: 'memory', limit: 8 })
  assert.ok(piped.some(l => l.endsWith('port 5173')))
})
