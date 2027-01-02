globalThis.__kage ??= (() => {
  const byRef = new Map()
  const refOf = new WeakMap()
  let next = 1
  const doc = performance.timeOrigin
  const CORE = 'a[href], button, input, select, textarea, summary, [role=button], [role=link], [role=checkbox], [role=radio], [role=tab], [role=menuitem], [role=option], [role=switch], [role=combobox], [role=textbox], [role=searchbox], [contenteditable=""], [contenteditable=true]'
  const SEL = `${CORE}, [role=row], [role=gridcell], [role=listitem], [role=treeitem], [role=menuitemradio], [role=menuitemcheckbox], [tabindex="0"]`
  const pointer = el => getComputedStyle(el).cursor === 'pointer'
  const TAG_ROLE = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', SUMMARY: 'button' }
  const INPUT_ROLE = { checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', reset: 'button', image: 'button', range: 'slider', search: 'searchbox' }
  const SECRET_AUTOCOMPLETE = /(^|\s)(cc-|one-time-code|current-password|new-password)/
  const SECRET_NAME = /otp|token|csrf|secret|cvc|cvv|card.?num|ssn|\bpin\b|passw/i

  const clean = s => (s ?? '').replace(/\s+/g, ' ').trim()
  let mark, hideAt = 0
  const showMark = (x, y) => {
    if (!mark?.host.isConnected) {
      const host = document.createElement('kage-mark')
      host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; display: block'
      const root = host.attachShadow({ mode: 'closed' })
      const ring = document.createElement('div'), pill = document.createElement('div')
      ring.style.cssText = 'position: fixed; width: 28px; height: 28px; margin: -17px 0 0 -17px; border: 3px solid #2563eb; border-radius: 50%; box-shadow: 0 0 0 4px rgba(37, 99, 235, .25); transition: left .15s, top .15s'
      pill.style.cssText = 'position: fixed; right: 16px; bottom: 16px; padding: 6px 12px; border-radius: 999px; background: #111827; color: #fff; font: 500 12px/1.4 system-ui, sans-serif'
      pill.textContent = 'Kage is using this tab'
      root.append(ring, pill)
      document.documentElement.append(host)
      mark = { host, ring }
    }
    mark.host.style.display = 'block'
    mark.ring.style.display = x === undefined ? 'none' : 'block'
    if (x !== undefined) { mark.ring.style.left = `${x}px`; mark.ring.style.top = `${y}px` }
    hideAt = Date.now() + 5000
    setTimeout(() => { if (Date.now() >= hideAt && mark) mark.host.style.display = 'none' }, 5100)
  }
  const refFor = el => {
    let ref = refOf.get(el)
    if (!ref) { ref = next++; refOf.set(el, ref); byRef.set(ref, new WeakRef(el)) }
    return ref
  }
  const holdsFixed = st => [st.transform, st.translate, st.rotate, st.scale, st.perspective, st.filter, st.backdropFilter].some(v => v && v !== 'none') ||
    /paint|layout|strict|content/.test(st.contain) || /size/.test(st.containerType) || st.contentVisibility === 'auto' ||
    /transform|translate|rotate|scale|perspective|filter|contain/.test(st.willChange)
  const clipperOf = el => {
    const pos = getComputedStyle(el).position
    let e = el.parentElement
    if (pos === 'fixed') while (e && !holdsFixed(getComputedStyle(e))) e = e.parentElement
    else if (pos === 'absolute') while (e && getComputedStyle(e).position === 'static' && !holdsFixed(getComputedStyle(e))) e = e.parentElement
    return e
  }
  const shown = el => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    const doc = document.documentElement
    if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0 || r.left + scrollX >= doc.scrollWidth || r.top + scrollY >= doc.scrollHeight) return false
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const st = getComputedStyle(e)
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.1) return false
      if (st.clipPath && st.clipPath !== 'none') return false
      if (st.clip && st.clip !== 'auto') return false
    }
    const bodyIsRoot = getComputedStyle(doc).overflow === 'visible'
    for (let e = clipperOf(el); e && e !== doc && !(e === document.body && bodyIsRoot); e = clipperOf(e)) {
      if (getComputedStyle(e).overflow !== 'visible') { const a = e.getBoundingClientRect(); if (a.width < 2 || a.height < 2) return false }
    }
    return true
  }
  const covered = el => {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false
    const hit = document.elementFromPoint(x, y)
    return !!hit && hit !== el && !el.contains(hit) && !hit.contains(el)
  }
  const styledOne = e => {
    const pseudo = ['::before', '::after'].some(p => { const c = getComputedStyle(e, p).content; return c && c !== 'none' && c !== 'normal' && c !== '""' })
    const st = getComputedStyle(e)
    return pseudo || (e.textContent.trim() !== '' && parseFloat(st.fontSize) < 4) || st.color === 'transparent' || /rgba\(.*,\s*0\)$/.test(st.color)
  }
  const styled = el => styledOne(el) || [...el.querySelectorAll('*')].slice(0, 50).some(styledOne)
  const role = el => el.getAttribute('role') || (el.tagName === 'INPUT' ? INPUT_ROLE[el.type] ?? 'textbox' : TAG_ROLE[el.tagName]) || (el.isContentEditable ? 'textbox' : 'element')
  const name = el => {
    const aria = clean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')?.split(' ').map(id => document.getElementById(id)?.innerText ?? '').join(' '))
    const labels = clean([...(el.labels ?? [])].map(l => l.innerText).join(' '))
    const text = clean(el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' ? labels : el.innerText) || clean(['submit', 'button', 'reset'].includes(el.type) ? el.value : '')
    const seen = text || clean(el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt'))
    const base = aria && seen && aria.toLowerCase() !== seen.toLowerCase() ? `${seen} (labelled "${aria}")` : seen || aria
    return styled(el) ? `${base} (styled text: check the picture)` : base
  }
  const secret = el => el.type === 'password' || SECRET_AUTOCOMPLETE.test(el.getAttribute('autocomplete') ?? '') || SECRET_NAME.test(`${el.name ?? ''} ${el.id ?? ''}`)
  const value = (el, r) => {
    if (secret(el) || (('value' in el) && (styledOne(el) || covered(el)))) return el.value ? '(filled)' : ''
    if (el.tagName === 'SELECT') return el.selectedOptions[0]?.label ?? ''
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'checked' : 'not checked'
    if ('value' in el && r !== 'button' && r !== 'link') return String(el.value)
    if (el.isContentEditable) return clean(el.innerText).slice(0, 500)
    return undefined
  }
  const describe = el => {
    const r = role(el)
    const d = { ref: refFor(el), role: r, name: name(el) }
    const v = value(el, r)
    if (v !== undefined) d.value = v
    if (el.tagName === 'SELECT') d.dropdown = true
    if (el.tagName === 'A' && el.href) { try { d.to = new URL(el.href).hostname } catch { /* not a web address */ } }
    return d
  }
  const find = ref => { const el = byRef.get(Number(ref))?.deref(); return el?.isConnected ? el : undefined }
  const coverName = hit => {
    const cover = hit?.closest('[role=dialog], [role=alertdialog], dialog') ?? hit?.closest(CORE)
    const label = cover && (cover.getAttribute('aria-label') || clean(cover.innerText)).slice(0, 80)
    return label ? ` (${cover.matches(CORE) ? 'a control' : 'a dialog'} the page labels ${JSON.stringify(label)})` : ''
  }
  const turnedOff = el => el.matches(':disabled') || !!el.closest('[aria-disabled="true"]')
  const readOnly = el => el.readOnly === true || el.getAttribute('aria-readonly') === 'true'
  const OWN_ENTER = new Set(['BUTTON', 'TEXTAREA', 'SELECT', 'A', 'SUMMARY']), SUBMITS = new Set(['submit', 'image'])
  const enterSubmits = el => {
    if (!el.form || OWN_ENTER.has(el.tagName) || INPUT_ROLE[el.type] === 'button') return undefined
    const first = [...document.querySelectorAll('button, input')].find(b => b.form === el.form && SUBMITS.has(b.type))
    return first && !first.disabled ? name(first) : undefined
  }
  const describeFocused = el => { const submits = enterSubmits(el); return { ...describe(el), ...submits !== undefined && { submits } } }
  const focusedEl = () => { const a = document.activeElement; return a && a !== document.body && a.matches?.(SEL) ? a : undefined }

  const BUSY_NODE = 4, SAME_MOMENT_MS = 3_000
  const textLines = () => (document.body?.innerText ?? '').slice(0, 300_000).split('\n').map(clean).filter(Boolean)
  let watch
  const startWatch = () => {
    watch?.observer.disconnect()
    const startedAt = performance.now(), together = watch && !watch.answered && startedAt - watch.startedAt < SAME_MOMENT_MS
    const w = { startedAt, before: together ? watch.before : new Set(textLines()), changes: new Map() }
    const ours = r => r.target === mark?.host || [...r.addedNodes].some(n => n === mark?.host)
    w.observer = new MutationObserver(records => {
      for (const r of records) if (!ours(r)) w.changes.set(r.target, { times: (w.changes.get(r.target)?.times ?? 0) + 1, at: performance.now() })
    })
    w.observer.observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: ['class', 'style', 'hidden', 'disabled', 'open', 'aria-expanded', 'aria-hidden', 'aria-selected', 'aria-checked'] })
    watch = w
  }
  const lastChange = w => [...w.changes.values()].reduce((last, c) => c.times <= BUSY_NODE ? Math.max(last, c.at) : last, 0)
  const moving = () => document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime) && !a.effect.target?.closest?.('kage-mark'))

  return {
    async still(most, still) {
      const until = performance.now() + most
      if (!watch) return { left: true }
      while (performance.now() < until && (performance.now() - lastChange(watch) < still || moving())) await new Promise(r => setTimeout(r, 25))
      const w = watch
      w.answered = true
      const said = [...new Set(textLines())].filter(line => !w.before.has(line))
      return { changed: lastChange(w) > 0, said: said.slice(0, 20).map(line => line.slice(0, 300)) }
    },
    snapshot() {
      const elements = []
      for (const el of document.querySelectorAll('*')) {
        if (el.matches(CORE)) { if (el.type === 'hidden' || el.disabled || !shown(el)) continue }
        else {
          if (!el.matches(SEL) && !(pointer(el) && !(el.parentElement && pointer(el.parentElement)) && clean(el.innerText))) continue
          if (el.parentElement?.closest(CORE) || !(clean(el.innerText) || el.getAttribute('aria-label')) || !shown(el)) continue
        }
        elements.push(describe(el))
      }
      return { title: document.title, url: location.href, doc, elements }
    },
    describe(ref) {
      const el = find(ref), f = focusedEl()
      return { url: location.href, doc, el: el ? describe(el) : undefined, focused: f ? describeFocused(f) : undefined }
    },
    prepare(ref, focus, expect) {
      if (expect && location.hostname !== expect.host) return { refused: 'the tab moved to another site' }
      if (expect?.doc && expect.doc !== doc) return { refused: 'the tab is now on another page: take a new snapshot' }
      const el = find(ref)
      if (!el) return { refused: 'that control is no longer on the page: take a new snapshot' }
      const d = describe(el)
      if (expect && (d.role !== expect.role || d.name !== expect.name)) return { refused: 'the control changed since the owner said yes' }
      if (turnedOff(el)) return { mayPass: true, refused: 'that control is turned off on the page' }
      if (focus && readOnly(el)) return { refused: 'that field is read-only on the page' }
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      const hit = document.elementFromPoint(x, y)
      if (!hit || (hit !== el && !el.contains(hit))) return { mayPass: true, refused: `something covers that control${coverName(hit)}, so a click would land elsewhere` }
      startWatch()
      if (focus) {
        el.focus()
        const on = document.activeElement
        if (on !== el && !el.contains(on)) return { refused: 'that control did not take the focus, so the text would land elsewhere' }
        if (typeof el.select === 'function') el.select()
        else if (el.isContentEditable) { const range = document.createRange(); range.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range) }
      }
      showMark(x, y)
      return { url: location.href, x, y, dropdown: el.tagName === 'SELECT' }
    },
    pick(ref, wanted) {
      const el = find(ref)
      if (el?.tagName !== 'SELECT') return { refused: 'that dropdown is no longer on the page: take a new snapshot' }
      if (el.matches(':disabled')) return { refused: 'that dropdown is turned off on the page' }
      const open = [...el.options].filter(o => !o.disabled && !o.parentElement.disabled)
      const text = clean(wanted)
      const option = open.find(o => clean(o.label) === text)
      if (!option) return { refused: `the dropdown has no option "${text}": pick one of ${open.map(o => `"${clean(o.label)}"`).join(', ').slice(0, 1000)}` }
      el.selectedIndex = option.index
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return { url: location.href }
    },
    keyTarget(expect) {
      if (expect && location.hostname !== expect.host) return { refused: 'the tab moved to another site' }
      if (expect?.doc && expect.doc !== doc) return { refused: 'the tab is now on another page: take a new snapshot' }
      const f = focusedEl(), d = f ? describeFocused(f) : undefined
      if (!d) return { refused: 'no named control has focus, so it is not clear where the key would land: click the field first' }
      if (expect && (d.role !== expect.role || d.name !== expect.name)) return { refused: 'focus moved since the owner said yes' }
      if (expect?.submits !== undefined && expect.submits !== (d.submits ?? '')) return { refused: 'the button that Enter presses changed' }
      startWatch()
      const r = f.getBoundingClientRect()
      showMark(r.left + r.width / 2, r.top + r.height / 2)
      return { url: location.href }
    },
    box(ref) {
      const el = find(ref)
      if (!el) return { refused: 'that control is no longer on the page: take a new snapshot' }
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      const r = el.getBoundingClientRect()
      return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }
    },
  }
})()
