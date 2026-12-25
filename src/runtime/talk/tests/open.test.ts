import { test } from 'node:test'
import assert from 'node:assert/strict'
import { macOpener } from '../open.ts'

function mac(fronts: string[], fail = false) {
  const ran: string[][] = []
  const run = async (command: string, args: string[]) => {
    ran.push([command, ...args])
    if (command === 'open') { if (fail) throw new Error('Unable to find application'); return '' }
    if (args[0] === 'front') return 'ASN:0x0-0x1:\n'
    const now = fronts.length > 1 ? fronts.shift()! : fronts[0]!
    if (now === 'broken') throw new Error('lsappinfo failed')
    const [name, path = `/Applications/${name}.app`] = now.split('|')
    return `"${name}" ASN:0x0-0x1: (in front)\n    bundle path="${path}"\n`
  }
  return { ran, open: macOpener({ run, everyMs: 1, mostMs: 30 }) }
}

test('it says the app is in front only once it is', async () => {
  const m = mac(['Rex', 'Rex', 'Slack'])
  assert.equal(await m.open({ app: 'slack' }), 'slack is open and in front on the Mac.')
  assert.deepEqual(m.ran[0], ['open', '-a', 'slack'])
})

test('it says what is in front when the app stays behind', async () => {
  assert.equal(await mac(['Rex']).open({ app: 'Slack' }), 'Slack was opened. The app in front on the Mac now is Rex.')
})

test('an address opens in the app they named', async () => {
  const m = mac(['Google Chrome'])
  assert.equal(await m.open({ app: 'Google Chrome', url: 'https://www.youtube.com/' }), 'https://www.youtube.com/ was opened in Google Chrome, which is in front on the Mac.')
  assert.deepEqual(m.ran[0], ['open', '-a', 'Google Chrome', 'https://www.youtube.com/'])
})

test('an app that is not there is an error, never a yes', async () => {
  await assert.rejects(mac(['Rex'], true).open({ app: 'Slack' }), /Unable to find/)
})

test('an app whose shown name differs from its real one is still known', async () => {
  assert.equal(await mac(['Code|/Applications/Visual Studio Code.app']).open({ app: 'Visual Studio Code' }), 'Visual Studio Code is open and in front on the Mac.')
  assert.equal(await mac(['\u200eWhatsApp|/Applications/\u200eWhatsApp.app']).open({ app: 'WhatsApp' }), 'WhatsApp is open and in front on the Mac.')
})

test('an app that opened is never called a failure when the front app cannot be read', async () => {
  assert.equal(await mac(['broken']).open({ app: 'Slack' }), 'Slack was opened.')
})
