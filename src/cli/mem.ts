#!/usr/bin/env node
import { homedir } from 'node:os'
import type { Probe } from '../core/host.ts'
import { memArgs, memLines, ranked, type MemArgs, type MemMode } from '../core/mem-view.ts'
import { hostSampler } from '../runtime/host.ts'
import { containers, resourceSampler } from '../runtime/host-groups.ts'
import { outputFlags, printJson } from './output.ts'

const OBSERVE_MS = 1000

const [modeArg = 'show', ...rest] = process.argv.slice(2)
const mode: MemMode = modeArg === 'watch' ? 'watch' : 'show'
const out = outputFlags(rest)
if (mode === 'watch' && out.json) usage('kage mem watch draws a live screen. For JSON, run: kage mem show --json')
const parsed = memArgs(out.args, mode)
if ('error' in parsed) usage(parsed.error)
const view: MemArgs = parsed
if (mode === 'watch' && (!process.stdout.isTTY || !process.stdin.isTTY)) { console.error('kage mem watch needs a terminal. For one reading, run: kage mem show'); process.exit(1) }

function usage(text: string): never {
  console.error(text)
  process.exit(2)
}

const host = hostSampler(), groups = resourceSampler()

async function reading() {
  const probes: Probe[] = []
  const [snap, found, inside] = await Promise.all([host.sample({ footprints: out.json }), groups.sample(probes), containers(probes)])
  const failed = [...snap.probes, ...probes].filter(p => !p.ok && !/is not installed/.test(p.error ?? ''))
  return { snap, found, inside, probes, failed }
}

const screen = (r: Awaited<ReturnType<typeof reading>>) =>
  memLines({ snap: r.snap, groups: r.found, containers: r.inside, failed: r.failed, home: homedir(), width: process.stdout.isTTY ? process.stdout.columns : Infinity, sort: view.sort, limit: view.limit })

await Promise.all([host.sample(), groups.sample([])])
await new Promise(r => setTimeout(r, OBSERVE_MS))

if (mode === 'show') {
  const r = await reading()
  if (out.json) {
    const shownGroups = ranked(r.found, view.sort, out.args.includes('--limit') ? view.limit : r.found.length)
    await printJson({ ...r.snap, resources: { windowMs: r.found[0]?.activity.windowMs ?? 0, groups: shownGroups, containers: r.inside, probes: r.probes } }, out.jq)
  } else console.log(screen(r).join('\n'))
  process.exit(0)
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => { process.stdout.write('\x1b[?25h\n'); process.exit(0) })
process.stdout.write('\x1b[?25l')
for (;;) {
  const started = Date.now()
  const lines = screen(await reading())
  const footer = `  Every ${view.intervalMs / 1000} s. Ctrl-C to stop.`
  process.stdout.write(`\x1b[H\x1b[2J${[...lines, '', footer].slice(0, Math.max(1, process.stdout.rows || lines.length + 2)).join('\n')}`)
  await new Promise(r => setTimeout(r, Math.max(0, view.intervalMs - (Date.now() - started))))
}
