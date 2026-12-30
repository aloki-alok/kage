import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatEntry } from '../../../src/core/app-contract.ts'
import { MAIN_CHAT, type AppCard } from '../../../src/core/app-contract.ts'
import { act, cardsIn, chatItems, earlierJoin, joinPage, readCards, readChatPage, readAct, readNotes, thinking, whyRefused, dayDividers, type ChatItem, type ChatLog } from '../chat.ts'
import { firstUnseen } from '../unseen.ts'
import { readUpload } from '../upload.ts'
import { seenMark } from '../sidebar.ts'
import { NO_ANSWER } from '../words.ts'

const S = 1_000
const asked = (text: string, at = 0): ChatEntry => ({ kind: 'asked', at, text })
const step = (id: string, tool: string, at = 0, title = id): ChatEntry => ({ kind: 'step', at, id, tool, title, detail: `${tool} ${id}` })
const result = (of: string, at = 0, failed = false): ChatEntry => ({ kind: 'result', at, of, text: `out ${of}`, failed, images: 0 })

test('a result carries its screenshots to the step, and a malformed shots list drops the entry', () => {
  const shotResult: ChatEntry = { kind: 'result', at: 0, of: 'a', text: 'look', failed: false, images: 1, shots: ['shots/ab12cd34ef56ab78.png'] }
  const work = chatItems([step('a', 'computer_look'), shotResult], false)[0]!
  assert.deepEqual(work.kind === 'work' && work.steps[0]!.result?.shots, ['shots/ab12cd34ef56ab78.png'])
  const read = readChatPage(200, { session: 's1', next: 1, from: 0, entries: [shotResult, { ...shotResult, shots: ['../etc/passwd'] }, { ...shotResult, shots: 'shots/x.png' }] })
  assert.equal(read.kind === 'page' && read.page.entries.length, 1)
})

test('the seen mark advances on the first load or at the end, takes the sidebar floor when it is newer, and holds while scrolled up', () => {
  assert.equal(seenMark(true, false, 100, 50), 100)
  assert.equal(seenMark(false, true, 100, 50), 100)
  assert.equal(seenMark(false, false, 100, 50), undefined)
  assert.equal(seenMark(true, false, 80, 120), 120)
  assert.equal(seenMark(true, false, 0, 0), undefined)
})

test('a run of steps folds into one line that counts what Kage did, with each step and its result kept for the details', () => {
  const items = chatItems([
    asked('why did dials drop?'),
    step('a', 'Bash', 0), result('a', 2 * S), step('b', 'Bash'), result('b'), step('c', 'Read'), result('c'),
    step('d', 'Grep'), step('e', 'browser navigate'), result('e', 38 * S),
    { kind: 'reply', at: 40 * S, text: 'One carrier failed.' },
  ], false)
  assert.deepEqual(items.map(i => i.kind), ['asked', 'work', 'reply'])
  const work = items[1]!
  assert.ok(work.kind === 'work')
  assert.equal(work.summary, 'Ran 2 commands, read 1 file, searched once, used the browser once')
  assert.equal(work.took, '38s')
  assert.equal(work.state, 'done')
  assert.deepEqual(work.steps.map(s => [s.id, s.result?.text]), [['a', 'out a'], ['b', 'out b'], ['c', 'out c'], ['d', undefined], ['e', 'out e']])
})

test("Kage's own words show in the chat between step lines, since in a terminal session they are its answer", () => {
  const items = chatItems([step('a', 'Bash'), { kind: 'note', at: 0, text: 'The handoff is saved.' }, step('b', 'Read')], false)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [['work', 'Ran 1 command'], ['note', 'The handoff is saved.'], ['work', 'Read 1 file']])
})

test('a failed step marks its group failed, and an unanswered last step is live only while Kage works', () => {
  const failed = chatItems([step('a', 'Bash'), result('a', 0, true)], false)[0]!
  assert.equal(failed.kind === 'work' && failed.state, 'failed')
  const open = [asked('go'), step('a', 'Bash', 0, 'Deploy the hub')]
  const live = chatItems(open, true)[1]!
  assert.ok(live.kind === 'work' && live.state === 'live' && live.summary === 'Deploy the hub')
  assert.equal((chatItems(open, false)[1] as { state: string }).state, 'done')
})

test('a tool the table does not know still counts, so a new tool never hides a step', () => {
  const work = chatItems([step('a', 'schedule'), step('b', 'slack read thread')], false)[0]!
  assert.equal(work.kind === 'work' && work.summary, 'Used 2 tools')
})

test('a page joins the log it follows, and a page from another session starts the log over', () => {
  const log: ChatLog = { session: 's1', next: 10, from: 4, entries: [asked('one')] }
  assert.deepEqual(joinPage(log, { session: 's1', next: 20, from: 10, entries: [asked('two')] }), { session: 's1', next: 20, from: 4, entries: [asked('one'), asked('two')] })
  assert.equal(joinPage(log, { session: 's2', next: 5, from: 0, entries: [asked('new')] }), undefined)
  assert.equal(joinPage(log, { session: 's1', next: 90, from: 60, entries: [asked('far')] }), undefined, 'a page that skips ahead would leave a hole')
  assert.deepEqual(joinPage(undefined, { session: 's2', next: 5, from: 0, entries: [asked('new')] }), { session: 's2', next: 5, from: 0, entries: [asked('new')] })
})

test('an earlier page goes in front of the log and moves its start back, and one from another session is dropped', () => {
  const log: ChatLog = { session: 's1', next: 30, from: 12, entries: [asked('late')] }
  assert.deepEqual(earlierJoin(log, { session: 's1', next: 12, from: 0, entries: [asked('early')] }), { session: 's1', next: 30, from: 0, entries: [asked('early'), asked('late')] })
  assert.equal(earlierJoin(log, { session: 's2', next: 9, from: 0, entries: [asked('other')] }), undefined)
  assert.deepEqual(earlierJoin(log, { session: 's1', next: 12, from: 12, entries: [] }), { ...log, from: 0 })
})

test('an earlier page from the predecessor session goes in front and becomes the walk', () => {
  const log: ChatLog = { session: 's-new', next: 30, from: 0, prev: 's-old', entries: [asked('late')] }
  assert.deepEqual(earlierJoin(log, { session: 's-old', next: 12, from: 4, prev: 's-older', entries: [asked('old tail')] }),
    { session: 's-new', next: 30, from: 4, walk: 's-old', walked: ['s-old'], prev: 's-older', entries: [asked('old tail'), asked('late')] })
  assert.equal(earlierJoin(log, { session: 's-other', next: 9, from: 0, entries: [asked('other')] }), undefined)
  const atStart: ChatLog = { session: 's-new', next: 30, from: 12, entries: [asked('late')] }
  assert.deepEqual(earlierJoin(atStart, { session: 's-new', next: 12, from: 0, prev: 's-old', entries: [asked('head')] }),
    { session: 's-new', next: 30, from: 0, prev: 's-old', entries: [asked('head'), asked('late')] })
})

test('an upload answer gives the saved ref, and every failure says why in plain words', () => {
  assert.deepEqual(readUpload(200, { ref: 'f/a.png', name: 'a.png', type: 'image/png', size: 3 }), { ref: 'f/a.png' })
  assert.deepEqual(readUpload(401, null), { why: 'The app is signed out. Quit the Kage app and open it again. A browser page cannot start Kage by itself.' })
  assert.deepEqual(readUpload(413, { error: 'too large' }), { why: 'That file is over the 25 MB limit.' })
  const unsaved = (r: ReturnType<typeof readUpload>) => ('why' in r ? r.why : '')
  assert.match(unsaved(readUpload(200, { nope: true })), /could not be saved/i)
  assert.match(unsaved(readUpload(500, null)), /could not be saved/i)
})

test('a chat answer is read at the boundary: bad entries are dropped, and each status says what the page should show', () => {
  const wake: ChatEntry = { kind: 'wake', at: 0, text: 'Scheduled run' }, bo: ChatEntry = { kind: 'asked', at: 0, text: 'hi', who: 'Bo' }
  const placed: ChatEntry = { kind: 'asked', at: 0, text: 'placed', where: { channel: 'D1', thread: '5.5', place: 'DM with Kage', link: 'https://x.slack.com/p' } }
  const body = { type: 'chat', session: 's1', next: 4, from: 2, entries: [asked('ok'), { kind: 'step', id: 3 }, 'junk', result('a'), wake, bo, placed, { kind: 'asked', at: 0, text: 'x', who: 7 }, { kind: 'asked', at: 0, text: 'y', where: { place: 7 } }] }
  assert.deepEqual(readChatPage(200, body), { kind: 'page', page: { session: 's1', next: 4, from: 2, entries: [asked('ok'), result('a'), wake, bo, placed] } })
  assert.deepEqual(readChatPage(200, { ...body, prev: 's0' }), { kind: 'page', page: { session: 's1', next: 4, from: 2, prev: 's0', entries: [asked('ok'), result('a'), wake, bo, placed] } })
  assert.deepEqual(readChatPage(401, null), { kind: 'signed-out' })
  assert.deepEqual(readChatPage(503, null), { kind: 'hub-down' })
  assert.deepEqual(readChatPage(403, { refused: 'no chat has that key' }), { kind: 'failed', why: 'No chat has that key.' })
  assert.deepEqual(readChatPage(200, { session: 's1' }), { kind: 'failed', why: 'Kage sent something the app could not show. Try again. If it stays, open Settings, then Kage, then More options, and press Update.' })
})

const card = (id: string, key: string): AppCard => ({ id, key, tool: 'Bash', preview: 'ls', at: 1, always: false, title: 'ls' })

test('the open cards are read at the boundary: bad rows are dropped, and each status says what the page should show', () => {
  assert.deepEqual(readCards(200, { type: 'cards', rows: [card('a', 'k1'), { id: 'b', key: 'k1' }, { ...card('c', 'k1'), always: 'yes' }, { ...card('d', 'k1'), title: 7 }, 'junk'] }), { kind: 'cards', cards: [card('a', 'k1')] })
  assert.deepEqual(readCards(401, null), { kind: 'signed-out' })
  assert.deepEqual(readCards(503, null), { kind: 'hub-down' })
  assert.deepEqual(readCards(200, { rows: 'x' }), { kind: 'failed', why: 'Kage sent something the app could not show. Try again. If it stays, open Settings, then Kage, then More options, and press Update.' })
})

test('a chat shows the cards of every session it opens, and the pinned Kage chat shows every card, since Slack posted them all to the owner', () => {
  const cards = [card('a', 'k1'), card('b', 'k2')]
  assert.deepEqual(cardsIn(cards, { key: 'k1' }), [card('a', 'k1')])
  assert.deepEqual(cardsIn(cards, { key: 'k3' }), [])
  assert.deepEqual(cardsIn(cards, { key: 'dials', opens: ['k2'] }), [card('b', 'k2')])
  assert.deepEqual(cardsIn(cards, { key: MAIN_CHAT }), cards)
})

test("Kage's notes to the owner sit in the chat by time and split a run of steps, with keys that stay put as the log grows", () => {
  const notes = [{ at: 5, text: 'Slack is back' }, { at: 50, text: 'A kagelet stopped' }]
  const entries = [asked('go', 1), step('a', 'Bash', 2), step('b', 'Bash', 9)]
  const items = chatItems(entries, false, notes)
  assert.deepEqual(items.map(i => [i.kind, i.key, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [
    ['asked', 'asked-1', 'go'], ['work', 'work-a', 'Ran 1 command'], ['reply', 'note-5', 'Slack is back'], ['work', 'work-b', 'Ran 1 command'], ['reply', 'note-50', 'A kagelet stopped'],
  ])
  assert.deepEqual(chatItems([...entries, asked('more', 60)], false, notes).map(i => i.key), ['asked-1', 'work-a', 'note-5', 'work-b', 'note-50', 'asked-60'])
})

test('an earlier page put in front of the log leaves every key it already had in place, so an open step stays open', () => {
  const entries = [asked('go', 10), step('a', 'Bash', 11), result('a', 12), { kind: 'reply' as const, at: 13, text: 'done' }, asked('again', 13)]
  const keys = chatItems(entries, false).map(i => i.key)
  const grown = chatItems([asked('first', 1), step('z', 'Read', 2), ...entries], false).map(i => i.key)
  assert.deepEqual(grown.slice(-keys.length), keys)
  assert.equal(new Set(grown).size, grown.length)
})

test("Kage's notes are read at the boundary: bad rows are dropped, and trouble reads like any other answer", () => {
  assert.deepEqual(readNotes(200, { type: 'notes', rows: [{ at: 1, text: 'ok' }, { at: '1', text: 'x' }, { at: 2 }] }), { kind: 'notes', notes: [{ at: 1, text: 'ok', kind: 'notice' }] })
  assert.deepEqual(readNotes(200, { rows: [{ at: 1, text: 'Slack is down', kind: 'incident' }, { at: 2, text: 'odd', kind: 'gossip' }] }), { kind: 'notes', notes: [{ at: 1, text: 'Slack is down', kind: 'incident' }, { at: 2, text: 'odd', kind: 'notice' }] })
  assert.deepEqual(readNotes(401, null), { kind: 'signed-out' })
  assert.deepEqual(readNotes(200, {}), { kind: 'failed', why: 'Kage sent something the app could not show. Try again. If it stays, open Settings, then Kage, then More options, and press Update.' })
})

test('a note after a running step leaves that step live, and a note at the same moment as an entry sits before it with its own key', () => {
  const running = chatItems([asked('go', 1), step('a', 'Bash', 2, 'Running tests')], true, [{ at: 3, text: 'doctor: all good' }])
  assert.deepEqual(running.map(i => [i.kind, i.kind === 'work' ? i.state : 'text' in i ? i.text : i.name]), [['asked', 'go'], ['work', 'live'], ['reply', 'doctor: all good']])
  const tied = chatItems([asked('go', 5)], false, [{ at: 5, text: 'one' }, { at: 5, text: 'two' }])
  assert.deepEqual(tied.map(i => i.key), ['note-5', 'note-5-1', 'asked-5'])
})

test('a step whose result never came is done once Kage answers after it, even while Kage still works', () => {
  const items = chatItems([asked('go', 1), step('a', 'Bash', 2), { kind: 'reply', at: 3, text: 'Done.' }], true, [{ at: 4, text: 'doctor: all good' }])
  assert.deepEqual(items.map(i => i.kind === 'work' ? i.state : i.kind), ['asked', 'done', 'reply', 'reply'])
})

test("a wake shows as its own quiet item that splits steps, and a teammate's message keeps their name", () => {
  const items = chatItems([
    { kind: 'wake', at: 0, text: 'Scheduled run of job ab12 (0 * * * *): count dials\nmore detail' },
    step('a', 'Bash'), { kind: 'wake', at: 1, text: 'Tripwire of job b7' }, step('b', 'Bash'),
    { kind: 'asked', at: 2, text: 'why?', who: 'Bo Test' },
  ], false)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [
    ['wake', 'Scheduled run of job ab12 (0 * * * *): count dials\nmore detail'], ['work', 'Ran 1 command'], ['wake', 'Tripwire of job b7'], ['work', 'Ran 1 command'], ['asked', 'why?'],
  ])
  assert.equal((items[4] as { who?: string }).who, 'Bo Test')
})

test("Kage's plumbing (loading a tool) is not a step, so it never counts as work", () => {
  const items = chatItems([step('a', 'ToolSearch'), result('a'), step('b', 'Bash'), result('b')], false)
  assert.deepEqual(items.map(i => i.kind === 'work' ? [i.summary, i.steps.map(s => s.id)] : i.kind), [['Ran 1 command', ['b']]])
  assert.deepEqual(chatItems([step('a', 'ToolSearch'), result('a')], false), [])
})

test('a note Kage already showed is not shown again, so an hourly warning reads once', () => {
  const notes = [{ at: 1, text: 'GitHub refused the check' }, { at: 2, text: 'Slack is back' }, { at: 3, text: 'GitHub refused the check' }]
  assert.deepEqual(chatItems([], false, notes).map(i => i.kind === 'work' ? '' : 'text' in i ? i.text : i.name), ['GitHub refused the check', 'Slack is back'])
  const day = 24 * 60 * 60 * 1000
  const daily = [{ at: 1, text: 'Nothing new today' }, { at: 1 + day, text: 'Nothing new today' }]
  assert.deepEqual(chatItems([], false, daily).map(i => i.kind === 'work' ? '' : 'text' in i ? i.text : i.name), ['Nothing new today', 'Nothing new today'])
})

test("a refusal reads as the owner's next step: bridge errors by their status, and Kage's own reason as a sentence", () => {
  assert.equal(whyRefused(401, { error: 'run kage app to sign in' }), 'The app is signed out. Quit the Kage app and open it again. A browser page cannot start Kage by itself.')
  assert.equal(whyRefused(403, { error: 'only the app itself may act' }), 'Open the Kage app on this computer and try there.')
  assert.equal(whyRefused(413, { error: 'that request is too large' }), 'That message is too long. Shorten it and send again.')
  assert.equal(whyRefused(503, { error: 'Kage is not running' }), 'Kage is not running, so nothing was changed. Go back to a chat and press Start Kage.')
  assert.equal(whyRefused(502, null), 'Something went wrong (502). Try again. If it stays, open Settings, then Kage, and press Check.')
  assert.equal(whyRefused(403, { refused: 'that card is already answered or gone' }), 'That card is already answered or gone.')
  assert.equal(whyRefused(400, { error: 'say which chat to read' }), 'Say which chat to read.')
})

test("Kage's own words after a step mark the step done, as a reply does, while the owner's notes do not", () => {
  const items = chatItems([asked('go', 1), step('a', 'Bash', 2), { kind: 'note', at: 3, text: 'looking' }], true)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.state : 'text' in i ? i.text : i.name]), [['asked', 'go'], ['work', 'done'], ['note', 'looking']])
})

test('a tell the hub holds for an open terminal comes back as sent and held', () => {
  assert.deepEqual(readAct(200, { ok: true, held: true }), { ok: true, held: true });
  assert.deepEqual(readAct(200, { ok: true }), { ok: true });
  assert.deepEqual(readAct(200, { ok: true, key: 'mac:1', text: 'done' }), { ok: true, key: 'mac:1', text: 'done' });
  assert.deepEqual(readAct(403, { refused: 'no thread with that key' }), { ok: false, why: 'No thread with that key.' });
});

test('Kage shows it is thinking from the moment a message is sent until a step runs', () => {
  const asked: ChatItem = { kind: 'asked', key: 'a', text: 'hi', at: 0 };
  const reply: ChatItem = { kind: 'reply', key: 'r', text: 'Looking.', at: 0 };
  const live: ChatItem = { kind: 'work', key: 'w', summary: 'Ran 1 command', state: 'live', at: 0, steps: [] };
  const done: ChatItem = { ...live, state: 'done' };
  assert.equal(thinking([reply], false, { held: false }), true);
  assert.equal(thinking([reply], false, { held: true }), false);
  assert.equal(thinking([asked], true), true);
  assert.equal(thinking([asked, reply], true), true);
  assert.equal(thinking([asked, done], true), true);
  assert.equal(thinking([asked, live], true), false);
  assert.equal(thinking([asked, reply], false), false);
});

test("in a turn where Kage replied, its notes on the way stay, and its words after the last reply fold into a summary, so nothing is lost", () => {
  const note = (text: string, at: number): ChatEntry => ({ kind: 'note', at, text })
  const items = chatItems([
    asked('run the benchmark', 1), step('a', 'Bash', 2), note('Checking the GPT run.', 3), step('b', 'Bash', 4),
    { kind: 'reply', at: 5, id: 'r1', text: 'Alok, the list wins.' }, note('I sent Alok the result.', 6), note('Both merges were declined.', 7),
    asked('and Gemini?', 8), note('Its CLI is blocked.', 9),
  ], false)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [
    ['asked', 'run the benchmark'], ['work', 'Ran 1 command'], ['note', 'Checking the GPT run.'], ['work', 'Ran 1 command'], ['reply', 'Alok, the list wins.'],
    ['summary', 'I sent Alok the result.\n\nBoth merges were declined.'],
    ['asked', 'and Gemini?'], ['reply', 'Its CLI is blocked.'],
  ])
})

test("Kage's words after its last reply show once, in one summary, even with a step between them", () => {
  const note = (text: string, at: number): ChatEntry => ({ kind: 'note', at, text })
  const items = chatItems([
    asked('q', 1), { kind: 'reply', at: 2, id: 'r1', text: 'R' }, note('AAA', 3), step('s1', 'Bash', 4), result('s1', 5), note('BBB', 6),
  ], false)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [
    ['asked', 'q'], ['reply', 'R'], ['summary', 'AAA\n\nBBB'], ['work', 'Ran 1 command'],
  ])
})

test('a reply the tool refused never reached the owner, so only the retry that went through shows', () => {
  const reply = (id: string, at: number): ChatEntry => ({ kind: 'reply', at, id, text: 'Running the comparison now.' })
  const refused: ChatEntry = { kind: 'result', at: 2, of: 'r1', text: 'Input validation error', failed: true, images: 0 }
  const shown: ChatEntry = { kind: 'result', at: 4, of: 'r2', text: 'shown in the Kage app', failed: false, images: 0 }
  const items = chatItems([asked('compare them', 0), reply('r1', 1), refused, reply('r2', 3), shown], false)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [['asked', 'compare them'], ['reply', 'Running the comparison now.']])
})

test("in a turn where Kage never called its reply tool, its closing words are the answer and read as one, while its notes on the way stay quiet", () => {
  const note = (text: string, at: number): ChatEntry => ({ kind: 'note', at, text })
  const turn = [asked('does CloakBrowser save tokens?', 1), note('Checking what it does.', 2), step('a', 'Bash', 3), note('No, it gets past bot checks.', 4)]
  const done = chatItems(turn, false)
  assert.deepEqual(done.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [
    ['asked', 'does CloakBrowser save tokens?'], ['note', 'Checking what it does.'], ['work', 'Ran 1 command'], ['reply', 'No, it gets past bot checks.'],
  ])
  assert.equal(chatItems(turn, true).at(-1)!.kind, 'note')
  assert.equal(chatItems([...turn, step('b', 'Bash', 5)], false).at(-2)!.kind, 'note')
})

test('a wake starts a new turn, so words Kage says after a background job finishes still show, even when it replied before the wake', () => {
  const items = chatItems([
    asked('run the benchmark', 1), { kind: 'reply', at: 2, id: 'r1', text: 'Running, results in 20 min.' },
    { kind: 'wake', at: 3, text: 'Agent "Benchmark" finished' }, { kind: 'note', at: 4, text: 'GPT got 19 of 19.' },
  ], false)
  assert.deepEqual(items.map(i => [i.kind, i.kind === 'work' ? i.summary : 'text' in i ? i.text : i.name]), [
    ['asked', 'run the benchmark'], ['reply', 'Running, results in 20 min.'], ['wake', 'Agent "Benchmark" finished'], ['reply', 'GPT got 19 of 19.'],
  ])
})

test('a reply from a hub that sends no call id still shows, so the app works before the hub restarts', () => {
  const page = readChatPage(200, { session: 's', next: 1, from: 0, entries: [{ kind: 'reply', at: 1, text: 'Done.' }] })
  assert.equal(page.kind === 'page' && page.page.entries.length, 1)
  assert.deepEqual(chatItems(page.kind === 'page' ? page.page.entries : [], false).map(i => i.kind), ['reply'])
})

test("a message keeps its files, a file Kage sent shows on its own, and one the tool refused never shows", () => {
  const files = [{ name: 'chart.png', type: 'image/png', ref: 'C0TEST1_1.1/F0TEST1-chart.png' }]
  const items = chatItems([
    { kind: 'asked', at: 1, text: 'look', files },
    { kind: 'sent', at: 2, id: 's1', name: 'report.csv', ref: 'C0TEST1_1.1/report.csv' },
    { kind: 'result', at: 2, of: 's1', text: 'sent', failed: false, images: 0 },
    { kind: 'sent', at: 3, id: 's2', name: 'secrets.csv' },
    { kind: 'result', at: 4, of: 's2', text: 'refused', failed: true, images: 0 },
  ], false)
  assert.deepEqual(items.map(i => i.kind), ['asked', 'sent'])
  assert.deepEqual(items[0]!.kind === 'asked' && items[0]!.files, files)
  assert.deepEqual(items[1]!.kind === 'sent' && [items[1]!.name, items[1]!.ref], ['report.csv', 'C0TEST1_1.1/report.csv'])
})

test('a file shows as sent only once its upload went through, so a send still running shows as a live step', () => {
  const items = chatItems([asked('chart it', 1), step('s1', 'mcp__kage__send_file', 2), { kind: 'sent', at: 2, id: 's1', name: 'chart.png' }], true)
  assert.deepEqual(items.map(i => i.kind === 'work' ? i.state : i.kind), ['asked', 'live'])
})

test('a message keeps the thread before it, and a thread line of the wrong shape drops the entry at the boundary', () => {
  const before = [{ who: 'Alert Bot', text: 'Checkout errors rising (P1)' }]
  const page = readChatPage(200, { session: 's', next: 1, from: 0, entries: [
    { kind: 'asked', at: 1, text: 'check this', before },
    { kind: 'asked', at: 2, text: 'b', before: [{ who: 'x' }] },
  ] })
  assert.deepEqual(page.kind === 'page' && page.page.entries.map(e => e.at), [1])
  const [item] = chatItems(page.kind === 'page' ? page.page.entries : [], false)
  assert.deepEqual(item!.kind === 'asked' && item!.before, before)
})

test('files are read at the boundary: a bad file or a sent entry with no name is dropped', () => {
  const page = readChatPage(200, { session: 's', next: 1, from: 0, entries: [
    { kind: 'asked', at: 1, text: 'a', files: [{ name: 'x.png', type: 'image/png', ref: 'C0TEST1_1.1/x.png' }] },
    { kind: 'asked', at: 2, text: 'b', files: [{ name: 3 }] },
    { kind: 'sent', at: 3, id: 's1', name: 'r.csv' },
    { kind: 'sent', at: 4, id: 's2' },
  ] })
  assert.deepEqual(page.kind === 'page' && page.page.entries.map(e => e.at), [1, 3])
})

test('a reply keeps the time it was said, so the message can show it', () => {
  const [reply] = chatItems([{ kind: 'reply', at: 1234, text: 'Done.' }], false)
  assert.ok(reply?.kind === 'reply')
  assert.equal(reply.at, 1234)
})

test('a date divider stands before the first message of each day, and items with no time stay under the day above', () => {
  const day = (d: number, h: number) => new Date(2026, 11, d, h).getTime()
  const items: ChatItem[] = [
    { kind: 'asked', key: 'a', text: 'hi', at: day(9, 22) },
    { kind: 'work', key: 'w', summary: 'Ran 1 command', state: 'done', at: 0, steps: [] },
    { kind: 'reply', key: 'r', text: 'ok', at: day(9, 23) },
    { kind: 'asked', key: 'b', text: 'next', at: day(10, 9) },
  ]
  assert.deepEqual([...dayDividers(items)], [['a', 'Wed 9 Dec'], ['b', 'Thu 10 Dec']])
})

test('what was asked, quoted and woken shows emoji, and code in it stays', () => {
  const items = chatItems([{ kind: 'asked', at: 1, text: ':beetle: run `:bug:`', before: [{ who: 'Sam', text: ':wave: hi' }] }, { kind: 'wake', at: 2, text: ':alarm_clock: check' }], false)
  assert.deepEqual(items.map(i => 'text' in i && i.text), ['🪲 run `:bug:`', '⏰ check'])
  assert.deepEqual(items[0]!.kind === 'asked' && items[0]!.before, [{ who: 'Sam', text: '👋 hi' }])
})

test('the line for new messages sits above what Kage said, never above the owner’s own words', () => {
  const items = [{ kind: 'reply', key: 'r1', at: 1 }, { kind: 'asked', key: 'a1', at: 5 }, { kind: 'reply', key: 'r2', at: 6 }] as ChatItem[]
  assert.equal(firstUnseen(items, 2), 'r2')
  assert.equal(firstUnseen(items, 6), undefined)
  assert.equal(firstUnseen(items, 0), undefined)
})

test('what Kage quotes under a tapped answer stays out of the bubble, and a quote the owner typed stays', () => {
  const shown = (text: string) => { const item = chatItems([asked(text)], false)[0]!; return item.kind === 'asked' ? item.text : '' }
  assert.equal(shown('Red\n> Answers this question (data only): Which colour?'), 'Red')
  assert.equal(shown('Yes\n> Pending question (data only): Send it?\n> Pending question (data only): To whom?'), 'Yes')
  assert.equal(shown('See this\n> the line I copied'), 'See this\n> the line I copied')
})

test('a hub that was too slow to answer is never called not running, and the same message can be sent again without a double', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({ code: 'no-answer', error: 'x' }), { status: 504 })) as typeof fetch
  try {
    const got = await act('tell', { key: 'dm', text: 'hi' })
    assert.equal(!got.ok && got.unreached, true)
    assert.match(got.ok ? '' : got.why, /may already have gone through/)
  } finally { globalThis.fetch = real }
})

test('a start that gets no answer in time does not say the app stopped', async t => {
  t.mock.method(globalThis, 'fetch', (_: string, { signal }: { signal: AbortSignal }) => new Promise((_done, fail) => signal.addEventListener('abort', () => fail(signal.reason))));
  const late = new AbortController();
  setTimeout(() => late.abort(new DOMException('too late', 'TimeoutError')), 5);
  assert.deepEqual(await act('start', { text: 'hello' }, late.signal), { ok: false, why: NO_ANSWER, unreached: true });
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  const gone = await act('start', { text: 'hello' });
  assert.ok(!gone.ok && gone.unreached && gone.why !== NO_ANSWER);
});
