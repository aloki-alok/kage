#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DIR } from './home.ts'

const SHIPPED = join(import.meta.dirname, '../../agent-skills/use-kage')
const TURNED_OFF = join(DIR, 'agent-skill-off')
const HOME = process.env.HOME || userInfo().homedir
const AGENTS = [
  { name: 'Claude Code', sign: '.claude', skills: '.claude/skills' },
  { name: 'Codex', sign: '.codex', skills: '.agents/skills' },
  { name: 'Gemini CLI', sign: '.gemini', skills: '.agents/skills' },
  { name: 'opencode', sign: '.config/opencode', skills: '.agents/skills' },
  { name: 'Cursor', sign: '.cursor', skills: '.cursor/skills' },
].filter(a => existsSync(join(HOME, a.sign)))

const [step, ...rest] = process.argv.slice(2)
const inSetup = step === 'on' && rest[0] === '--setup' && rest.length === 1
if (!['on', 'off'].includes(step ?? '') || (rest.length && !inSetup)) { console.error('Usage: kage skill on | off'); process.exit(2) }
if (inSetup && existsSync(TURNED_OFF)) process.exit(0)

const names = (all: string[]) => new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(all)

function fromKage(link: string): boolean {
  if (!lstatSync(link).isSymbolicLink()) return false
  const target = resolve(dirname(link), readlinkSync(link))
  return target.endsWith('/agent-skills/use-kage') && existsSync(join(target, '../../src/cli/skill.ts'))
}

function put(link: string): string | undefined {
  if (lstatSync(link, { throwIfNoEntry: false })) {
    if (!existsSync(link)) return `${link} points to a folder that is gone, so I left it. If it is not yours, delete it and run this again.`
    if (!fromKage(link)) return `${link} is not from Kage, so I left it.`
    rmSync(link)
  }
  if (step === 'off') return
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(SHIPPED, link)
}

function remember() {
  try { mkdirSync(DIR, { recursive: true }); writeFileSync(TURNED_OFF, '') } catch (e) {
    console.error(`I could not save that the skill is off, so a later setup adds it again: ${(e as Error).message}`)
    process.exitCode = 1
  }
}

function problemAt(link: string, agents: string): string | undefined {
  try { return put(link) } catch (e) {
    return `${agents} ${step === 'on' ? 'did not get' : 'kept'} the skill: ${(e as Error).message}`
  }
}

if (step === 'off') remember()
if (!AGENTS.length && (inSetup || step === 'off')) process.exit()
if (!AGENTS.length) { console.error('I found no coding agent on this computer, so there is nowhere to put the skill.'); process.exit(1) }
const done: string[] = []
for (const skills of new Set(AGENTS.map(a => a.skills))) {
  const agents = AGENTS.filter(a => a.skills === skills).map(a => a.name)
  const problem = problemAt(join(HOME, skills, 'use-kage'), names(agents))
  if (problem) { console.error(problem); process.exitCode = 1 } else done.push(...agents)
}
if (step === 'on') rmSync(TURNED_OFF, { force: true })
if (done.length) console.log(step === 'on' ? `${names(done)} can hand me work now. Open a new session and say: ask Kage to ...` : `${names(done)} no longer know${done.length === 1 ? 's' : ''} how to hand me work.`)
