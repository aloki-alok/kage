import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, posix } from 'node:path'

const { Marked } = createRequire(import.meta.url)('./vendor/marked-12.0.2.min.cjs')
const SITE = 'https://aloki-alok.github.io/kage/'
const REPO = 'https://github.com/aloki-alok/kage/blob/main/'
const INDEX = 'how-kage-works'
const source = process.argv[2], out = process.argv[3], docs = dirname(out)

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const script = value => JSON.stringify(value).replace(/</g, '\\u003c')
const num = i => String(i).padStart(2, '0')
const plain = md => md.replace(/```[\s\S]*?```/g, '').replace(/^#.*$/gm, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*]/g, '').replace(/\s+/g, ' ').trim()
const slug = html => unesc(html.replace(/<[^>]+>/g, '')).toLowerCase().replace(/[^a-z0-9]+/g, '-')

const readme = readFileSync(join(source, 'README.md'), 'utf8')
const files = readdirSync(source).filter(f => f.endsWith('.md') && f !== 'README.md')
const linked = [...readme.matchAll(/\]\(([a-z0-9-]+)\.md\)/g)].map(m => m[1] + '.md').filter((f, i, a) => files.includes(f) && a.indexOf(f) === i)
const order = ['README.md', ...linked, ...files.filter(f => !linked.includes(f)).sort()]
const pages = order.map(file => {
  const md = readFileSync(join(source, file), 'utf8')
  const id = file === 'README.md' ? INDEX : file.slice(0, -3)
  return { id, file, md, title: md.match(/^# (.+)$/m)?.[1] ?? file, url: `${SITE}docs/${id === INDEX ? '' : `${id}/`}` }
})

const hrefFrom = (base, page) => page.id === INDEX ? base || './' : `${base}${page.id}/`

function linkFrom(base, href) {
  if (/^([a-z]+:|#)/.test(href)) return href
  const [path, anchor] = href.split('#')
  const target = posix.join('docs/concepts', path)
  const page = pages.find(p => `docs/concepts/${p.file}` === target)
  return (page ? hrefFrom(base, page) : REPO + target) + (anchor ? `#${anchor}` : '')
}

function render(page, base) {
  const headings = []
  const marked = new Marked({ renderer: {
    link: (href, title, text) => `<a href="${esc(linkFrom(base, href))}"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`,
    code: (code, language) => language === 'mermaid' ? `<template class="m">${esc(code)}</template>` : false,
    heading: (html, level) => {
      if (level !== 2) return false
      const id = slug(html)
      headings.push({ id, html })
      return `<h2 id="${id}">${html}<a class="anchor" href="#${id}">#</a></h2>\n`
    },
  } })
  const tokens = marked.lexer(page.md.replace(/^# .+\n+/m, ''))
  const take = match => { const i = tokens.findIndex(match); return i < 0 ? undefined : tokens.splice(i, 1)[0] }
  const figure = take(t => t.type === 'code' && t.lang === 'mermaid')
  const first = take(t => t.type === 'paragraph')
  const stand = first ? marked.parseInline(first.text) : ''
  const body = (figure ? marked.parser([figure]) : '') + `<div class="prose">${marked.parser(tokens)}</div>`
  return { stand, body, headings }
}

function describe(stand) {
  const sentences = unesc(stand.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().split(/(?<=\.) /)
  return sentences.reduce((all, next) => `${all} ${next}`.length <= 200 ? `${all} ${next}` : all)
}

function facts(page, title, description) {
  const trail = [{ name: 'Kage', item: SITE }, { name: 'Docs', item: `${SITE}docs/` }, ...(page.id === INDEX ? [] : [{ name: page.title, item: page.url }])]
  return [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trail.map((step, i) => ({ '@type': 'ListItem', position: i + 1, ...step })) },
    { '@context': 'https://schema.org', '@type': 'TechArticle', headline: page.title, name: title, description, url: page.url, image: `${SITE}og.png`, inLanguage: 'en' },
  ].map(fact => `<script type="application/ld+json">${script(fact)}</script>`).join('\n')
}

const oldLinks = `(function old(){const ids=${script(pages.slice(1).map(p => p.id))};function go(){const [id,h]=location.hash.slice(1).split('/');if(ids.includes(id))location.replace(id+'/'+(h?'#'+h:''));else if(id==='${INDEX}')location.replace('#'+(h||''))}go();addEventListener('hashchange',go)})()`
const savedTheme = `try{const t=localStorage.getItem('kage-docs-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`

function pageHtml(page, i) {
  const base = page.id === INDEX ? '' : '../', home = `${base}../`
  const { stand, body, headings } = render(page, base)
  const title = `${page.title} | Kage docs`, description = describe(stand)
  const minutes = Math.max(1, Math.round(plain(page.md).split(' ').length / 220))
  const sub = headings.length ? `<div class="sub">${headings.map(h => `<a href="#${h.id}" data-h="${h.id}"><span>${h.html}</span></a>`).join('')}</div>` : ''
  const tree = pages.map((q, k) => `<a href="${hrefFrom(base, q)}" class="${k === i ? 'on' : ''}"><span class="n">${num(k)}</span><span>${esc(q.title)}</span></a>${k === i ? sub : ''}`).join('\n')
  const pager = (kind, label, q) => q ? `<a class="${kind}" href="${hrefFrom(base, q)}"><div class="k">${label}</div><div class="t">${esc(q.title)}</div></a>` : ''
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${page.url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Kage">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${page.url}">
<meta property="og:image" content="${SITE}og.png">
<meta name="twitter:card" content="summary_large_image">
${facts(page, title, description)}
<script>${savedTheme}</script>${page.id === INDEX ? `\n<script>${oldLinks}</script>` : ''}
<link rel="icon" href="${home}favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<link href="${base}page.css" rel="stylesheet">
</head><body data-page="${i}" data-base="${base}">
<header><div class="bar">
 <a class="logo" href="${home}"><span class="cast" aria-label="kage">kage<span class="shadow" aria-hidden="true">kage</span></span><span class="t">DOCS</span></a>
 <div class="keys"><a href="${home}"><b>[H]</b>HOME</a><a href="${hrefFrom(base, pages[0])}" class="on"><b>[D]</b>DOCS</a><a href="https://github.com/aloki-alok/kage"><b>[G]</b>GITHUB</a></div>
 <div class="tools"><button class="btn" id="sbtn">Search<kbd>/</kbd></button><button class="btn" id="theme" title="Theme (T)">Theme</button></div>
</div></header>
<div class="grid hero"><div class="sp"></div><div id="hero"><div class="fade"><div class="eyebrow">${num(i)} / ${i ? 'CONCEPTS' : 'START HERE'}</div><h1>${esc(page.title)}</h1><p class="stand">${stand}</p><dl class="meta"><div><dt>MODE</dt><dd>Explanation</dd></div><div><dt>READ</dt><dd>${minutes} min</dd></div><div><dt>SOURCE</dt><dd><code>docs/concepts/${page.file}</code></dd></div></dl></div></div></div><hr class="rule"><div class="grid"><nav class="tree" id="tree"><div class="h">TREE</div>
${tree}<div class="prog"><i id="pbar"></i><span id="ptxt">00%</span></div></nav><main id="main"><div class="fade">${body}<div class="pager">${pager('prev', '\u2190 PREVIOUS', pages[i - 1])}${pager('next', 'NEXT \u2192', pages[i + 1])}</div></div></main></div>
<div class="scrim" id="scrim"><div class="palette"><input id="q" placeholder="Search the docs" autocomplete="off"><div class="res" id="res"></div></div></div>
<div class="zoom" id="zoom"></div>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script src="${base}search.js"></script>
<script src="${base}page.js"></script>
</body></html>
`
}

mkdirSync(docs, { recursive: true })
pages.forEach((page, i) => {
  const file = page.id === INDEX ? out : join(docs, page.id, 'index.html')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, pageHtml(page, i))
})
writeFileSync(join(docs, 'search.js'), `window.KAGE_PAGES=${script(pages.map(p => ({ id: p.id, title: p.title, text: plain(p.md) })))}\n`)
for (const asset of ['page.css', 'page.js']) cpSync(join(import.meta.dirname, asset), join(docs, asset))
cpSync(join(import.meta.dirname, 'fonts'), join(docs, 'fonts'), { recursive: true })
const addresses = [SITE, ...pages.map(p => p.url)].map(url => `<url><loc>${url}</loc></url>`).join('')
writeFileSync(join(docs, '..', 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${addresses}</urlset>\n`)
console.log('wrote', docs, pages.length, 'pages')
