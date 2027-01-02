const HOLD_MS = 90_000, PULLED_MS = 1_000, DRIVEN_MS = 2_000, STOP_MS = 60_000
const held = new Map()
const front = new Map()

export const logged = (what, doing) => doing.catch(e => { console.warn(`kage: ${what}: ${e?.message ?? e}`) })
const send = (id, method, params = {}) => chrome.debugger.sendCommand({ tabId: id }, method, params)

export const mine = async () => (await chrome.storage.session.get({ mine: [] })).mine
let kept = Promise.resolve()
export const keep = tabId => kept = kept.then(async () => chrome.storage.session.set({ mine: [...await mine(), tabId].slice(-200) }))

async function attach(id) {
  const again = await chrome.debugger.attach({ tabId: id }, '1.3').then(() => undefined, e => e)
  try {
    await send(id, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    await send(id, 'Page.enable')
    await send(id, 'Network.enable')
  } catch (e) {
    if (!again) await logged('a half-made hold was not undone', chrome.debugger.detach({ tabId: id }))
    throw again ?? e
  }
}

const stopped = async () => Date.now() - (await chrome.storage.session.get({ stoppedAt: 0 })).stoppedAt < STOP_MS
export async function hold(tabId) {
  const id = Number(tabId)
  if (await stopped()) throw new Error("the owner pressed Cancel on Chrome's debugging bar to stop Kage: do nothing more in the browser, and ask them before you go on")
  const h = held.get(id) ?? { ready: attach(id), waiting: new Set(), leaving: new Set(), loading: new Set(), drivenAt: Date.now() }
  held.set(id, h)
  keepFor(id, h)
  try { await h.ready } catch (e) { clearTimeout(h.timer); held.delete(id); throw e }
  return h
}

function keepFor(id, h) {
  clearTimeout(h.timer)
  h.timer = setTimeout(() => letGo(id), HOLD_MS)
}

function letGo(id) {
  const h = held.get(id)
  if (!h) return
  if (h.box) return keepFor(id, h)
  held.delete(id)
  void logged('the tab was not let go', chrome.debugger.detach({ tabId: id }))
}

export const boxOn = tabId => held.get(Number(tabId))?.box

export async function stepStarts(tabId) {
  const h = await hold(tabId)
  h.child = undefined
  h.drivenAt = Date.now()
  h.loading.clear()
  h.asked = false
  return h
}

function boxWatch(h) {
  let opened
  const boxed = new Promise(done => { opened = () => done('box'); h.waiting.add(opened) })
  return { boxed, end: () => h.waiting.delete(opened) }
}

export async function drive(tabId, steps) {
  const h = await stepStarts(tabId), { boxed, end } = boxWatch(h)
  try {
    for (const [method, params] of steps) {
      const step = send(Number(tabId), method, params)
      if (await Promise.race([step.then(() => 'sent'), boxed]) !== 'box') continue
      void logged('a step under a dialog', step)
      if (params.type === 'mousePressed') throw new Error('a dialog opened halfway through the click, so the click did not finish: take a snapshot to see the dialog')
      return
    }
  } finally { end() }
}

export async function unlessBox(tabId, work) {
  const h = await stepStarts(tabId), { boxed, end } = boxWatch(h)
  try {
    const step = work(), first = await Promise.race([step, boxed])
    if (first === 'box') void logged('a step under a dialog', step)
    return first
  } finally { end() }
}

const QUIET_LOOK_MS = 50, NO_ANSWER_MS = 10_000
const ANSWERS = new Set(['Document', 'XHR', 'Fetch', 'Script'])
export async function quiet(tabId, { total, patience }, still) {
  const h = await hold(tabId), until = h.drivenAt + total
  const { boxed, end } = boxWatch(h)
  let left
  const gone = new Promise(done => { left = () => done({ left: true }); h.leaving.add(left) })
  try {
    for (;;) {
      if (h.box) return { said: [] }
      const most = Math.max(0, until - Date.now())
      const silent = new Promise(done => { setTimeout(() => done({ left: true }), most + NO_ANSWER_MS) })
      const page = await Promise.race([still(most).catch(() => ({ left: true })), boxed, gone, silent])
      if (page === 'box') return { said: [] }
      if (!page || page.left) return { left: true }
      if (Date.now() >= until) return { said: page.said, moving: true }
      const waited = Date.now() - h.drivenAt >= patience
      if (!h.loading.size && (page.changed || h.asked || waited)) return { said: page.said }
      await new Promise(r => setTimeout(r, QUIET_LOOK_MS))
    }
  } finally { end(); h.leaving.delete(left) }
}

export async function answerBox(tabId, accept, box) {
  const h = await hold(tabId)
  if (h.box !== box) throw new Error('another dialog opened since the last look')
  await stepStarts(tabId)
  await send(Number(tabId), 'Page.handleJavaScriptDialog', { accept })
}

export async function picture(tabId, clip) {
  const id = Number(tabId)
  await hold(id)
  const before = (await chrome.tabs.get(id)).url
  const { data } = await send(id, 'Page.captureScreenshot', { format: 'png', ...clip && { clip: { ...clip, scale: 1 } } })
  const url = (await chrome.tabs.get(id)).url ?? ''
  if (url !== before) throw new Error('the page moved during the capture, so it was thrown away')
  return { url, png: `data:image/png;base64,${data}` }
}

chrome.debugger.onEvent.addListener(({ tabId }, method, params) => {
  const h = held.get(tabId)
  if (!h) return
  if (method === 'Network.requestWillBeSent' && ANSWERS.has(params.type)) { h.loading.add(params.requestId); h.asked = true }
  if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') h.loading.delete(params.requestId)
  if (method === 'Page.frameNavigated' && !params.frame.parentId) for (const tell of h.leaving) tell()
  if (method === 'Page.javascriptDialogOpening') {
    h.box = { kind: params.type, message: params.message }
    if (params.type === 'beforeunload') h.pulledAt = Date.now()
    for (const tell of h.waiting) tell()
  }
  if (method === 'Page.javascriptDialogClosed') h.box = undefined
})
chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
  const h = held.get(tabId)
  if (!h) return
  clearTimeout(h.timer)
  held.delete(tabId)
  if (reason === 'canceled_by_user') void logged('the stop was not saved', chrome.storage.session.set({ stoppedAt: Date.now() }))
})

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  const owners = front.get(windowId), h = held.get(tabId), pulled = Date.now() - (h?.pulledAt ?? 0) < PULLED_MS
  if (h) h.pulledAt = 0
  if (pulled && owners !== undefined && owners !== tabId) return void giveBack(owners)
  front.set(windowId, tabId)
})
chrome.windows.onRemoved.addListener(id => { front.delete(id) })
void chrome.tabs.query({ active: true }).then(tabs => { for (const t of tabs) if (!front.has(t.windowId)) front.set(t.windowId, t.id) })
const giveBack = tabId => logged('the front tab was not given back', chrome.tabs.update(tabId, { active: true }))

export function whenTabOpensAnother(adopt) {
  chrome.webNavigation.onCreatedNavigationTarget.addListener(async ({ sourceTabId: from, tabId }) => {
    const h = held.get(from), tab = await logged('a new tab closed at once', chrome.tabs.get(tabId))
    if (!tab) return
    const behind = tab.openerTabId !== undefined && tab.openerTabId !== from, driven = Date.now() - (h?.drivenAt ?? 0) < DRIVEN_MS
    if (!driven && !(behind && (await mine()).includes(from))) return
    if (h) h.child = tabId
    if (behind && tab.active) void giveBack(tab.openerTabId)
    void adopt(tab)
  })
}
export const childOf = tabId => held.get(Number(tabId))?.child
