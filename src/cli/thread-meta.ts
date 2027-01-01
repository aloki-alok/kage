#!/usr/bin/env node
import { DB, needHub } from './home.ts'
import { askForText, die, ownerSaysYes } from './hub-ask.ts'
import { outputFlags, printJson } from './output.ts'
import { pickThread } from './pick-thread.ts'

const [action, ...argv] = process.argv.slice(2)
const out = outputFlags(argv)
const [target = '', ...words] = out.args
const title = words.join(' ')
if (action === 'delete') ownerSaysYes('delete a chat for good')
needHub(DB)
const { key, place } = await pickThread(target, false)
const { text, older } = await askForText({ type: 'thread', key, action, ...title && { title } }, `kage thread ${action}`)
if (!text) die(older)
if (out.json) await printJson({ key, place, action, text }, out.jq)
else console.log(`${place}: ${text}`)
