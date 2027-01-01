import { test } from 'node:test'
import assert from 'node:assert/strict'
import { APP_GONE, SIGNED_OUT, appWords, appWordsFor, wentWrong, wordsFor } from '../words.ts'
import { RUNNER_FIXES } from '../../../src/core/runner-health.ts'
import { namesTerminal } from '../../../src/core/terminal-words.ts'

test('a fix the hub words for a terminal is said as the button that does it in the app', () => {
  assert.equal(appWords('Run kage doctor and do the fix it names. The next message tries again.'), 'Open Settings, then Kage, and press Check. The next message tries again.')
  assert.equal(appWords('Kage could not save that key. Run kage doctor in a terminal and read what it says.'), 'Kage could not save that key. Open Settings, then Kage, and press Check.')
  assert.equal(appWords('1. In a terminal, run kage tunnel on and allow Funnel when it asks. 2. Press Connect GitHub again.'), '1. Open the connector\'s Settings, press Open under Public address, and allow Funnel when it asks. 2. Press Connect GitHub again.')
  assert.equal(appWords('The provider refused that key.'), 'The provider refused that key.')
})

test('an unknown failure names its number and where to look', () => {
  assert.equal(wentWrong(502), 'Something went wrong (502). Try again. If it stays, open Settings, then Kage, and press Check.')
})

test('a sign-in or model fix worded for a terminal is said as what to press', () => {
  for (const fix of Object.values(RUNNER_FIXES)) assert.equal(namesTerminal(appWords(fix)), false, fix)
  assert.match(appWords(RUNNER_FIXES['signed-out']), /Sign in to Claude/)
})

test('a stopped or signed out app says to reopen the app, and that a browser page cannot start Kage', () => {
  for (const said of [APP_GONE, SIGNED_OUT]) {
    assert.equal(namesTerminal(said), false, said)
    assert.match(said, /Quit the Kage app and open it again\. A browser page cannot start Kage by itself\./)
  }
})

test('a phone is never told to quit an app or press a button that is only on the computer', () => {
  const phone = wordsFor(true)
  for (const said of [phone.gone, phone.signedOut, phone.notRunning, phone.wrong(500)]) assert.doesNotMatch(said, /quit|browser page|press/i, said)
})

test('a phone is sent to the computer for a fix that only the computer has', () => {
  const said = appWordsFor(true)
  assert.equal(said(RUNNER_FIXES['signed-out']), 'Claude Code is signed out. On your computer, open Settings, then Kage, and press Sign in to Claude. Then send the message again.')
  for (const fix of [...Object.values(RUNNER_FIXES), 'Run kage doctor and do the fix it names.']) {
    const words = said(fix)
    if (words !== fix) assert.match(words, /On your computer, /, words)
  }
  assert.equal(said('The provider refused that key.'), 'The provider refused that key.')
})
