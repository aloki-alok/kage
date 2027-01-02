
import { answerBox, boxOn, childOf, drive, hold, keep, logged, mine, picture, quiet, unlessBox, whenTabOpensAnother } from './hold.js'
import { firstTime, MAY_HAVE_HAPPENED, unfinished } from './once.js'

const MAX_TEXT = 300_000

const ops = {
  async tabs() {
    return (await chrome.tabs.query({})).map(t => ({ id: t.id, windowId: t.windowId, active: t.active, title: t.title ?? '', url: t.url ?? '' }))
  },
  async read({ tabId }) {
    await holdMine(tabId)
    if (boxOn(tabId)) throw new Error('a dialog is open on the page: take a snapshot to see it')
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: Number(tabId) },
      func: () => ({ title: document.title, url: location.href, text: document.body ? document.body.innerText : '' }),
    })
    const p = r?.result
    if (!p) throw new Error('the page returned nothing')
    return { ...p, text: p.text.slice(0, MAX_TEXT) }
  },
  async screenshot({ tabId }) { return picture(tabId) },
  async quiet({ tabId, most, patience, still }) { return quiet(tabId, { total: most, patience }, left => inPage(tabId, 'still', [left, still])) },
  async snapshot({ tabId }) {
    await holdMine(tabId)
    const box = boxOn(tabId), page = box ? await chrome.tabs.get(Number(tabId)) : undefined
    return box ? { title: page.title ?? '', url: page.url ?? '', elements: [await boxElement(tabId, box)] } : ready(await inPage(tabId, 'snapshot'))
  },
  async describe({ tabId, ref }) {
    const box = boxOn(tabId)
    if (box) return { url: (await chrome.tabs.get(Number(tabId))).url ?? '', focused: await boxElement(tabId, box) }
    return ready(await inPage(tabId, 'describe', [ref]))
  },
  async click({ tabId, ref, expect }, gone) {
    void driving()
    const at = await aimed(tabId, [ref, false, expect], gone)
    const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 }
    await drive(tabId, [['Input.dispatchMouseEvent', { ...base, type: 'mousePressed' }], ['Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' }]])
    await sleep(CHILD_MS)
    const child = childOf(tabId)
    return { url: at.url, ...child && { tabId: child } }
  },
  async type({ tabId, ref, text, expect }, gone) {
    void driving()
    const at = await aimed(tabId, [ref, true, expect], gone)
    if (at.dropdown) {
      const picked = await unlessBox(tabId, () => inPage(tabId, 'pick', [ref, String(text)]))
      return { url: picked === 'box' ? at.url : ready(picked).url }
    }
    await drive(tabId, [['Input.insertText', { text: String(text) }]])
    return { url: at.url }
  },
  async press({ tabId, key, expect }, gone) {
    void driving()
    const code = KEYCODES[key]
    if (!code) throw new Error(`unknown key ${key}`)
    const box = boxOn(tabId)
    if (box) return pressInBox(tabId, key, expect, box)
    await hold(tabId)
    const at = ready(await inPage(tabId, 'keyTarget', [expect]))
    tooLate(gone)
    const k = { key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, ...(key === 'Enter' && { text: '\r' }) }
    await drive(tabId, [['Input.dispatchKeyEvent', { ...k, type: 'keyDown' }], ['Input.dispatchKeyEvent', { ...k, type: 'keyUp' }]])
    return { url: at.url }
  },
  async crop({ tabId, ref }) {
    await hold(tabId)
    const b = ready(await inPage(tabId, 'box', [ref])), pad = 12
    return picture(tabId, { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.w + 2 * pad, height: b.h + 2 * pad })
  },
  async version() { return chrome.runtime.getManifest().version },
  async navigate({ tabId, url }) {
    if (!(await mine()).includes(Number(tabId))) return ops.open({ url })
    await hold(tabId)
    await chrome.tabs.update(Number(tabId), { url })
    return { url }
  },
  async open({ url }) {
    const w = await logged('no window is open', chrome.windows.getLastFocused({ windowTypes: ['normal'] }))
    const tab = w ? await chrome.tabs.create({ url, windowId: w.id, active: false }) : (await chrome.windows.create({ url, focused: false })).tabs[0]
    await adopt(tab)
    return { tabId: tab.id, url }
  },
  async close({ tabId }) {
    if (!(await mine()).includes(Number(tabId))) throw new Error('Kage did not open that tab, so it stays open')
    await chrome.tabs.remove(Number(tabId))
    return {}
  },
}

const CHILD_MS = 150, COVER_TRIES = 5, COVER_WAIT_MS = 200
async function boxElement(tabId, { kind, message }) {
  const leaves = kind === 'beforeunload', harmless = kind === 'alert' || (leaves && (await mine()).includes(Number(tabId)))
  return { ref: 0, role: harmless ? 'notice' : 'dialog', name: message || (leaves ? 'Leave this page? What is not saved is lost' : `a ${kind} box with no text`) }
}
async function pressInBox(tabId, key, expect, box) {
  if (key !== 'Enter' && key !== 'Escape') throw new Error('a dialog is open on the page: press Enter to accept it or Escape to dismiss it')
  const now = await boxElement(tabId, box)
  if (expect && (expect.ref !== now.ref || expect.name !== now.name || expect.role !== now.role)) throw new Error('another dialog opened since the last look')
  await answerBox(tabId, key === 'Enter', box)
  return {}
}
async function adopt(tab) {
  await keep(tab.id)
  await intoKageGroup(tab)
  await logged('a new tab is not held yet', hold(tab.id))
}
whenTabOpensAnother(adopt)
const holdMine = async tabId => { if ((await mine()).includes(Number(tabId))) await logged('the tab is not held', hold(tabId)) }
async function aimed(tabId, args, gone) {
  if (boxOn(tabId)) throw new Error('a dialog is open on the page: press Enter to accept it or Escape to dismiss it')
  await hold(tabId)
  for (let tries = 1; ; tries++) {
    const at = await inPage(tabId, 'prepare', args)
    tooLate(gone)
    if (!at?.mayPass || tries === COVER_TRIES) return ready(at)
    await sleep(COVER_WAIT_MS)
  }
}

const run = async (tabId, func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: Number(tabId) }, func, args }))[0]?.result
async function inPage(tabId, method, args = []) {
  await chrome.scripting.executeScript({ target: { tabId: Number(tabId) }, files: ['page.js'] })
  return run(tabId, (m, a) => globalThis.__kage[m](...a), [method, args])
}
const ready = at => { if (!at) throw new Error('the page returned nothing'); if (at.refused) throw new Error(at.refused); return at }

const KEYCODES = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, PageUp: 33, PageDown: 34 }

async function intoKageGroup(tab) {
  const [g] = await chrome.tabGroups.query({ title: 'Kage', windowId: tab.windowId })
  const groupId = await chrome.tabs.group({ tabIds: [tab.id], ...(g ? { groupId: g.id } : { createProperties: { windowId: tab.windowId } }) })
  if (!g) await chrome.tabGroups.update(groupId, { title: 'Kage', color: 'grey' })
}

const settings = () => chrome.storage.local.get({ hub: 'http://127.0.0.1:8791', token: '' })

const HOST = 'dev.kage.pair'
async function pair() {
  const { asked = 0 } = await chrome.storage.session.get('asked')
  if (Date.now() - asked < 300_000) return false
  await chrome.storage.session.set({ asked: Date.now() })
  let r
  try { r = await chrome.runtime.sendNativeMessage(HOST, { want: 'token' }) } catch { return false }
  if (!r?.token || !r.hub) return false
  const { token } = await settings()
  if (r.token === token) return false
  last = ''
  await chrome.storage.local.set({ token: r.token, hub: r.hub, status: null })
  return true
}

let last = '', drivingUntil = 0
async function setState(state) {
  if (state === last && state !== 'connected') return
  last = state
  await chrome.storage.local.set({ status: { state, at: Date.now() } })
  if (Date.now() < drivingUntil) return
  await chrome.action.setBadgeText({ text: state === 'connected' ? '' : '!' })
  await chrome.action.setBadgeBackgroundColor({ color: '#c2410c' })
}
async function driving() {
  drivingUntil = Date.now() + 5000
  await chrome.action.setBadgeText({ text: '•' })
  await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' })
  setTimeout(() => { if (Date.now() >= drivingUntil) { const s = last; last = ''; void setState(s) } }, 5100)
}

async function answerTo(cmd) {
  try {
    if (!Object.hasOwn(ops, cmd.op)) throw new Error(`unknown command ${cmd.op}`)
    if (!await firstTime(chrome.storage.local, cmd)) throw new Error(`Chrome lost the answer, so ${MAY_HAVE_HAPPENED}`)
    return { id: cmd.id, ok: true, data: await withDeadline(gone => ops[cmd.op](cmd.args ?? {}, gone), cmd) }
  } catch (e) { return { id: cmd.id, ok: false, error: String(e?.message ?? e) } }
}

let polling = false
async function loop() {
  if (polling) return
  polling = true
  try {
    for (;;) {
      const { hub, token } = await settings()
      if (!token) { if (await pair()) continue; await setState('no-token'); return }
      const auth = { authorization: `Bearer ${token}` }
      let r
      try { r = await fetch(`${hub}/browser/next`, { headers: { ...auth, 'x-kage-extension': chrome.runtime.getManifest().version } }) } catch { await setState('unreachable'); await sleep(5000); continue }
      if (r.status === 401) { if (await pair()) continue; await setState('refused'); return }
      if (r.status !== 200 && r.status !== 204) { await setState('unreachable'); await sleep(5000); continue }
      await setState('connected')
      if (r.status === 204) continue
      const cmd = await r.json()
      const body = await answerTo(cmd)
      await fetch(`${hub}/browser/result`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
    }
  } finally { polling = false }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
function withDeadline(work, cmd) {
  const { ms } = cmd
  let late = false, timer
  const running = work(() => late)
  if (!(ms > 0)) return running
  const deadline = new Promise((_, no) => { timer = setTimeout(() => { late = true; no(new Error(unfinished(cmd, Math.round(ms / 1000)))) }, ms) })
  return Promise.race([running, deadline]).finally(() => clearTimeout(timer))
}
const tooLate = gone => { if (gone()) throw new Error('the hub gave up on this action, so it was not done') }
chrome.alarms.create('kage-poll', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener(() => { void loop(); void reloadIfChanged() })
async function reloadIfChanged() {
  const disk = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then(r => r.json()).catch(() => undefined)
  if (disk?.version && disk.version !== chrome.runtime.getManifest().version) chrome.runtime.reload()
}
chrome.runtime.onStartup.addListener(() => void loop())
chrome.runtime.onInstalled.addListener(() => void loop())
chrome.storage.onChanged.addListener(c => { if (c.token || c.hub) { last = ''; void loop() } })
void loop()
