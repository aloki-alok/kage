import { chromium, type Page } from 'playwright-core';

type Run = { screen: string; width: number; theme: 'light' | 'dark' };
type Found = { styles: Record<string, number>; offScale: string[]; icons: number; glyphs: number; clipped: string[]; crowded: string[]; sideEdges: number[]; chatEdges: number[] };
type Budget = { styles: number; offScale: number; clipped: number; crowded: number; sideEdges: number; icons: number };

const BASE = process.argv[2] ?? 'http://127.0.0.1:5179';
const SCREENS = ['main', 'thread', 'loading', 'empty', 'failed', 'many', 'files'];
const BUDGET: Budget = { styles: 6, offScale: 0, clipped: 0, crowded: 0, sideEdges: 2, icons: 10 };
const SPACING = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'row-gap', 'column-gap'];

function shown(el: Element): boolean {
  const box = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
}

function named(el: Element): string {
  const cls = typeof el.className === 'string' ? el.className.split(' ')[0]?.replace(/_[a-z0-9]{5}_\d+$/, '') : '';
  return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`;
}

function texts(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('body *')].concat(root instanceof HTMLElement ? [root] : []).filter(el => [...el.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim()) && shown(el) && !el.closest('[aria-hidden=true]'));
}

function textStyles(): Record<string, number> {
  const count: Record<string, number> = {};
  const example: Record<string, string> = {};
  for (const el of texts(document)) {
    const s = getComputedStyle(el);
    const style = `${s.fontSize} ${s.fontWeight} ${s.lineHeight}`;
    example[style] ??= named(el);
    const key = `${style} (${example[style]})`;
    count[key] = (count[key] ?? 0) + 1;
  }
  return count;
}

function offScale(): string[] {
  const off = new Set<string>();
  for (const el of document.querySelectorAll('body *')) {
    if (!shown(el)) continue;
    const map = el.computedStyleMap();
    for (const prop of SPACING) {
      const value = map.get(prop);
      if (!(value instanceof CSSUnitValue) || value.unit !== 'px' || value.value === 0) continue;
      if (Math.abs(value.value) % 4 !== 0) off.add(`${named(el)} ${prop} ${value.value}px`);
    }
  }
  return [...off];
}

function icons(): { icons: number; glyphs: number } {
  const svgs = [...document.querySelectorAll('svg')].filter(shown);
  return { icons: svgs.length, glyphs: new Set(svgs.map(s => s.innerHTML)).size };
}

function clipped(): string[] {
  return texts(document).filter(el => {
    const s = getComputedStyle(el);
    const cut = (s.overflowX === 'hidden' || s.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 1;
    return cut && s.textOverflow !== 'ellipsis';
  }).map(el => `${named(el)} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
}

function seen(el: Element): { top: number; bottom: number; left: number; right: number } {
  const box = el.getBoundingClientRect();
  let top = box.top, bottom = box.bottom;
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (getComputedStyle(up).overflowY === 'visible') continue;
    const clip = up.getBoundingClientRect();
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
  }
  return { top, bottom, left: box.left, right: box.right };
}

function crowded(): string[] {
  const buttons = [...document.querySelectorAll('button, a, [role=button]')].filter(shown);
  const near: string[] = [];
  for (const el of texts(document)) {
    const own = el.closest('button, a, [role=button]');
    const t = seen(el);
    if (t.bottom <= t.top) continue;
    for (const b of buttons) {
      if (b === own || b.contains(el) || (own && own.contains(b))) continue;
      const r = b.getBoundingClientRect();
      if (r.bottom <= t.top || r.top >= t.bottom) continue;
      const gap = Math.max(r.left - t.right, t.left - r.right);
      if (gap >= 0 && gap < 8) near.push(`${named(el)} "${(el.textContent ?? '').trim().slice(0, 24)}" ${Math.round(gap)}px from ${named(b)}`);
    }
  }
  return [...new Set(near)];
}

function edges(root: Element | null): number[] {
  if (!root || !shown(root)) return [];
  const box = root.getBoundingClientRect();
  const parts: { left: number; center: number; middle: number }[] = [];
  for (const el of texts(root)) {
    const control = el.closest('button, a');
    if (control && control.getBoundingClientRect().width < box.width * 0.8) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getClientRects()[0];
    if (r) parts.push({ left: r.left, center: r.left + r.width / 2, middle: r.top + r.height / 2 });
  }
  const lines: (typeof parts)[] = [];
  for (const part of parts.sort((a, b) => a.middle - b.middle)) {
    const line = lines.find(l => Math.abs(l[0]!.middle - part.middle) < 7);
    if (line) line.push(part); else lines.push([part]);
  }
  const centered = (l: typeof parts) => { const span = (Math.min(...l.map(p => p.left)) + Math.max(...l.map(p => 2 * p.center - p.left))) / 2; return Math.abs(span - (box.left + box.width / 2)) < 16 && Math.min(...l.map(p => p.left)) > box.left + box.width / 4; };
  const lefts = lines.filter(l => !centered(l)).map(l => Math.round(Math.min(...l.map(p => p.left)) - box.left));
  return [...new Set(lefts)].sort((a, b) => a - b);
}

function collect(): Found {
  return { styles: textStyles(), offScale: offScale(), ...icons(), clipped: clipped(), crowded: crowded(), sideEdges: edges(document.querySelector('nav[aria-label=Chats]')), chatEdges: edges(document.querySelector('[data-scroller]')) };
}

const PAGE_SCRIPT = `(() => { const SPACING = ${JSON.stringify(SPACING)}; ${[shown, named, texts, textStyles, offScale, icons, clipped, seen, crowded, edges, collect].map(String).join('\n')}; return collect(); })()`;

async function audit(page: Page, run: Run): Promise<Found> {
  await page.setViewportSize({ width: run.width, height: run.width < 720 ? 844 : 800 });
  await page.goto(`${BASE}/gallery.html?page=screen&screen=${run.screen}&theme=${run.theme}`);
  await page.waitForTimeout(600);
  return page.evaluate(PAGE_SCRIPT) as Promise<Found>;
}

function overBudget(found: Found, width: number): string[] {
  const styles = Object.keys(found.styles).length;
  return [
    ...(styles > BUDGET.styles ? [`${styles} text styles (budget ${BUDGET.styles})`] : []),
    ...(found.offScale.length > BUDGET.offScale ? [`${found.offScale.length} off-scale values`] : []),
    ...(found.clipped.length > BUDGET.clipped ? [`${found.clipped.length} clipped texts`] : []),
    ...(found.crowded.length > BUDGET.crowded ? [`${found.crowded.length} texts crowding a button`] : []),
    ...(width >= 720 && found.sideEdges.length > BUDGET.sideEdges ? [`${found.sideEdges.length} sidebar text edges (budget ${BUDGET.sideEdges})`] : []),
    ...(found.icons > BUDGET.icons ? [`${found.icons} icons (budget ${BUDGET.icons})`] : []),
  ];
}

function table(run: Run, found: Found, over: string[]): string {
  const rows = [
    `## ${run.screen} at ${run.width}, ${run.theme}: ${over.length ? `OVER: ${over.join('; ')}` : 'within budget'}`,
    `text styles (${Object.keys(found.styles).length}): ${Object.entries(found.styles).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} x${n}`).join(' | ')}`,
    `off-scale (${found.offScale.length}): ${found.offScale.join(' | ') || 'none'}`,
    `icons: ${found.icons} on screen, ${found.glyphs} distinct`,
    `clipped without ellipsis (${found.clipped.length}): ${found.clipped.join(' | ') || 'none'}`,
    `text closer than 8 px to a button (${found.crowded.length}): ${found.crowded.join(' | ') || 'none'}`,
    `sidebar text edges (${found.sideEdges.length}): ${found.sideEdges.join(', ') || 'sidebar hidden'}`,
    `chat text edges (${found.chatEdges.length}): ${found.chatEdges.join(', ')}`,
  ];
  return rows.join('\n');
}

async function main(): Promise<number> {
  const browser = await chromium.launch({ channel: 'chromium-headless-shell' });
  const page = await browser.newPage();
  const runs: Run[] = SCREENS.flatMap(screen => [1280, 390].flatMap(width => (['light', 'dark'] as const).map(theme => ({ screen, width, theme }))));
  let failed = 0;
  try {
    for (const run of runs) {
      const found = await audit(page, run);
      const over = overBudget(found, run.width);
      if (over.length) failed += 1;
      console.log(`${table(run, found, over)}\n`);
    }
  } finally {
    await browser.close();
  }
  console.log(failed ? `${failed} screens over budget` : 'every screen within budget');
  return failed ? 1 : 0;
}

process.exitCode = await main();
