#!/usr/bin/env node
import { archiveKagelet, hasKagelet, kageletsDir } from '../runtime/kagelets/files.ts'
import { DIR, needHub } from './home.ts'
import { askForText, die, ownerOnly } from './hub-ask.ts'
import { outputFlags, printJson } from './output.ts'

const [action, ...argv] = process.argv.slice(2)
const out = outputFlags(argv)
if (out.args.length !== 1) { console.error(`Usage: kage kagelet ${action} <kagelet> [--json]`); process.exit(2) }
const name = out.args[0]!
const finish = async (text: string) => { if (out.json) await printJson({ name, action, text }, out.jq); else console.log(text) }

if (action === 'run') {
  ownerOnly('a session runs a kagelet with its kagelet tool, not this command.')
  needHub()
  const { text, older } = await askForText({ type: 'kagelet', action, name }, 'kage kagelet run')
  await finish(text ?? die(older))
} else {
  const dir = kageletsDir(DIR)
  if (!hasKagelet(dir, name)) die(`There is no kagelet named "${name}". kage kagelet list shows them.`)
  await finish(archiveKagelet(dir, name, action === 'archive'))
}
