import { DB, DIR, needHub } from './home.ts'
import { askForText, die, ownerOnly } from './hub-ask.ts'
import { pickThread } from './pick-thread.ts'
import { archivedLine, hasKagelet, kageletsDir, pauseKagelet } from '../runtime/kagelets/files.ts'

ownerOnly('a session cannot stop a thread. The owner runs kage stop in their own terminal, or writes "@kage stop" in the thread.')
const args = process.argv.slice(2)
const resume = args.includes('--resume'), kageletOnly = resume || args.includes('--kagelet'), threadOnly = args.includes('--thread')
const TARGET_FLAGS = ['--resume', '--kagelet', '--thread']
const name = args.filter(a => a !== '--now' && !TARGET_FLAGS.includes(a)).join(' ')
const KAGELETS = kageletsDir(DIR)
if (!threadOnly && hasKagelet(KAGELETS, name)) {
  const blocked = resume ? archivedLine(KAGELETS, name) : undefined
  if (blocked) { console.error(blocked); process.exit(1) }
  console.log(pauseKagelet(KAGELETS, name, !resume))
  process.exit(0)
}
if (kageletOnly) { console.error(`There is no kagelet named "${name}". kage kagelet list shows them.`); process.exit(1) }
needHub(DB)
const cut = args.includes('--now')
const other = args.find(a => a.startsWith('--') && a !== '--now' && !TARGET_FLAGS.includes(a))
if (other) { console.error(`kage stop <thread> takes --now, not ${other}. Bare kage stop ${other} stops the whole hub.`); process.exit(1) }
const { key, place } = await pickThread(name, false)
const { text, older } = await askForText({ type: 'end', key, cut }, 'kage thread stop <thread>')
console.log(`${place}: ${text || die(older)}`)
