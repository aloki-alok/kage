#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'

const SHIPPED = join(import.meta.dirname, '../../agent-skills/use-kage')
const HOME = process.env.HOME ?? ''
const PLACES = [
  { agents: 'Claude Code', signs: ['.claude'], link: '.claude/skills/use-kage' },
  { agents: 'Codex, Cursor, Gemini CLI and opencode', signs: ['.agents', '.codex', '.cursor', '.gemini', '.config/opencode'], link: '.agents/skills/use-kage' },
].map(p => ({ ...p, here: p.signs.some(s => existsSync(join(HOME, s))), link: join(HOME, p.link) }))

const [step, ...rest] = process.argv.slice(2)
if (!['on', 'off'].includes(step ?? '') || rest.length) { console.error('Usage: kage skill on | off'); process.exit(2) }

function stateOf(link: string) {
  const found = lstatSync(link, { throwIfNoEntry: false })
  if (!found) return 'free'
  return found.isSymbolicLink() && readlinkSync(link).endsWith('/agent-skills/use-kage') ? 'ours' : 'theirs'
}

const places = PLACES.filter(p => p.here)
if (!places.length) { console.error('I found no coding agent on this computer, so there is nowhere to put the skill.'); process.exit(1) }
const theirs = places.filter(p => stateOf(p.link) === 'theirs')
for (const p of theirs) console.error(`${p.link} is not from Kage, so I left it. Move it away, then run kage skill ${step} again.`)
for (const p of places.filter(p => !theirs.includes(p))) {
  if (stateOf(p.link) === 'ours') rmSync(p.link)
  if (step === 'off') { console.log(`${p.agents}: skill removed.`); continue }
  mkdirSync(dirname(p.link), { recursive: true })
  symlinkSync(SHIPPED, p.link)
  console.log(`${p.agents}: skill added. New sessions know how to hand work to Kage.`)
}
if (theirs.length) process.exitCode = 1
