#!/usr/bin/env node
import { homedir } from 'node:os'
import type { HostSnapshot, Metric, Probe } from '../core/host.ts'
import type { ResourceGroup } from '../core/host-groups.ts'
import { hostSampler } from '../runtime/host.ts'
import { containers, resourceSampler } from '../runtime/host-groups.ts'
import { outputFlags, printJson } from './output.ts'

const OBSERVE_MS = 1000
const TOP_GROUPS = 8
const TOP_CONTAINERS = 5

const out = outputFlags(process.argv.slice(2))
if (out.args.length) { console.error(`kage mem show takes --json or --jq, not ${out.args.join(' ')}`); process.exit(2) }

const host = hostSampler(), groups = resourceSampler(), probes: Probe[] = []
const boxes = containers(probes)
await Promise.all([host.sample(), groups.sample(probes)])
await new Promise(r => setTimeout(r, OBSERVE_MS))
const [snap, found, inside] = await Promise.all([host.sample(), groups.sample([]), boxes])
const resources = { windowMs: found[0]?.activity.windowMs ?? 0, groups: found, containers: inside, probes }
if (out.json) { await printJson({ ...snap, resources }, out.jq); process.exit(0) }

const size = (n: number) => n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GiB` : `${Math.round(n / 1024 ** 2)} MiB`
const shown = (m: Metric, fmt: (n: number) => string) => m.value === undefined ? `unknown (${m.missing})` : fmt(m.value)
const home = homedir()
const place = (folder: string) => folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder
const VERDICT: Record<HostSnapshot['pressure']['level'], string> = {
  normal: 'No pressure observed', elevated: 'Pressure observed', critical: 'Severe pressure observed', unknown: 'Not enough data to judge pressure',
}

const m = snap.metrics
const because = snap.pressure.because.length ? `: ${snap.pressure.because.join(', ')}` : ''
console.log(`${VERDICT[snap.pressure.level]} on ${snap.host}, over ${(snap.intervalMs / 1000).toFixed(1)} s${because}.${snap.status === 'ok' ? '' : ` Some readings are missing (${snap.status}).`}\n`)
console.log(`  RAM free     ${shown(m.availableRam, size)} of ${shown(m.totalRam, size)}${m.compressedRam.value ? `, ${size(m.compressedRam.value)} compressed` : ''}`)
console.log(`  Swapping     in ${shown(m.swapInRate, n => `${size(n)}/s`)}, out ${shown(m.swapOutRate, n => `${size(n)}/s`)}`)
console.log(`  Swap used    ${shown(m.swapUsed, size)} (used swap alone is not pressure)`)
console.log(`  CPU          ${shown(m.cpuBusy, n => `${Math.round(n)}% of ${m.logicalCpus.value ?? '?'} logical CPUs`)}, load ${shown(m.load1, n => n.toFixed(2))}`)
console.log(`  Disk         read ${shown(m.diskReadRate, n => `${size(n)}/s`)}, write ${shown(m.diskWriteRate, n => `${size(n)}/s`)}, ${shown(m.freeDisk, size)} free on ${snap.dataVolume}`)

function groupLines(g: ResourceGroup): string[] {
  const cpu = g.cpuPercentOfOneCpu === undefined ? '   ?' : `${Math.round(g.cpuPercentOfOneCpu)}%`.padStart(4)
  const pids = g.processes.length === 1 ? `pid ${g.processes[0]!.pid}` : `${g.processes.length} processes`
  const where = [g.folder && place(g.folder), g.listening.length && `port ${g.listening.join(', ')}`, g.parent && `under ${g.parent.name} ${g.parent.pid}`].filter(Boolean).join(' · ')
  const lines = [`  ${size(g.residentBytes).padStart(9)} ${cpu}  ${g.name}  ${pids}${where ? `  ${where}` : ''}`, `                  ${g.activity.text}`]
  if (g.clients) lines.push(`                  ${g.clients} client connection${g.clients === 1 ? '' : 's'}, connected, not proof of requests`)
  if (g.restart) lines.push(`                  ${g.restart.text}`)
  return lines
}

console.log(`\n  Resident memory and CPU by app, tool and session (CPU is % of one core)`)
for (const g of found.slice(0, TOP_GROUPS)) console.log(groupLines(g).join('\n'))
if (inside.length) {
  console.log(`\n  Containers (already inside ${inside[0]!.countedIn}, not added again)`)
  for (const c of inside.slice(0, TOP_CONTAINERS)) console.log(`  ${(c.memoryBytes === undefined ? '?' : size(c.memoryBytes)).padStart(9)} ${c.cpuPercentOfOneCpu === undefined ? '   ?' : `${Math.round(c.cpuPercentOfOneCpu)}%`.padStart(4)}  ${c.name}  ${c.engine} ${c.id}${c.ports.length ? `  port ${c.ports.join(', ')}` : ''}${c.restarts ? `  restarted ${c.restarts} times` : ''}`)
}
const failed = [...snap.probes, ...probes].filter(p => !p.ok && !/is not installed/.test(p.error ?? ''))
for (const p of failed) console.log(`\n  ${p.name} failed: ${p.error}`)
console.log(`\n  Labels come from process names and known tools; parent links are inferred. Nothing here was stopped.`)
