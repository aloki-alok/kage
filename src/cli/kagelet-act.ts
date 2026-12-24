#!/usr/bin/env node
import { archiveKagelet, hasKagelet, kageletsDir } from '../runtime/kagelets/files.ts'
import { refusedLine } from '../core/board.ts'
import { askHub, DIR, inTerminal, needHub, notRunning } from './home.ts'
import { outputFlags, printJson } from './output.ts'
import { errVoice } from './voice.ts'

const [action, ...argv] = process.argv.slice(2)
const out = outputFlags(argv)
if (out.args.length !== 1) { console.error(`Usage: kage kagelet ${action} <kagelet> [--json]`); process.exit(2) }
const name = out.args[0]!
const finish = async (text: string) => { if (out.json) await printJson({ name, action, text }, out.jq); else console.log(text) }
const refuse = (why: string): never => { console.error(why); return process.exit(1) }

if (action === 'run') {
  if (process.env.KAGE_CLAUDE) refuse('This shell runs inside Kage: a session runs a kagelet with its kagelet tool, not this command.')
  needHub()
  const r = await askHub<{ text?: string; refused?: string }>({ type: 'kagelet', action, name }).catch((e: Error) => {
    if (e.message === 'down') return notRunning()
    console.error(errVoice.says("I'm not answering. If I run older code, kage restart picks up kage kagelet run."))
    return process.exit(1)
  })
  if (typeof r.refused === 'string') refuse(refusedLine(r.refused, inTerminal))
  await finish(r.text ?? refuse('The hub runs older code: kage restart picks up kage kagelet run.'))
} else {
  const dir = kageletsDir(DIR)
  if (!hasKagelet(dir, name)) refuse(`There is no kagelet named "${name}". kage kagelet list shows them.`)
  await finish(archiveKagelet(dir, name, action === 'archive'))
}
