import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, normalize } from 'node:path'
import { runInNewContext } from 'node:vm'

const root = new URL('..', import.meta.url).pathname
const concepts = join(root, 'docs/concepts')
const SITE = 'https://aloki-alok.github.io/kage/'
const made: string[] = []
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })))

function build(source: string) {
  const site = mkdtempSync(join(tmpdir(), 'kage-docs-'))
  made.push(site)
  mkdirSync(join(site, 'docs'))
  execFileSync(process.execPath, [join(root, 'docs/site/build.mjs'), source, join(site, 'docs/index.html')], { stdio: 'pipe' })
  return site
}

const site = build(concepts)
const pages = readdirSync(concepts).filter(f => f.endsWith('.md')).map(f => {
  const id = f === 'README.md' ? '' : `${f.slice(0, -3)}/`
  return { md: readFileSync(join(concepts, f), 'utf8'), file: `docs/${id}index.html`, url: `${SITE}docs/${id}` }
})
const html = (file: string) => readFileSync(join(site, file), 'utf8')
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const text = (page: string) => unescape(page.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ')
const markdownText = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^(\d+\.|-) /, '').replace(/[`*]/g, '').replace(/\s+/g, ' ').trim()
const prose = (md: string) => md.replace(/```[\s\S]*?```/g, '').split('\n').filter(l => l.trim() && !/^(\||```)/.test(l)).map(l => markdownText(l.replace(/^#+ /, '')))
const one = (page: string, pattern: RegExp) => {
  const found = [...page.matchAll(pattern)]
  assert.equal(found.length, 1, `${pattern}`)
  return found[0]![1]!
}

test('every page carries its title and all of its prose as HTML, with no JavaScript', () => {
  for (const p of pages) {
    const words = text(html(p.file))
    assert.deepEqual(prose(p.md).filter(line => !words.includes(line)), [], p.file)
    assert.match(html(p.file), /<h1>[^<]+<\/h1>/, p.file)
  }
})

test('every page has its own title, description and canonical address, and matching share tags', () => {
  const titles = new Set<string>(), canonicals = new Set<string>()
  for (const p of pages) {
    const page = html(p.file)
    const title = one(page, /<title>([^<]+)<\/title>/g), description = one(page, /<meta name="description" content="([^"]+)">/g)
    assert.equal(one(page, /<link rel="canonical" href="([^"]+)">/g), p.url)
    assert.equal(one(page, /<meta property="og:url" content="([^"]+)">/g), p.url)
    assert.equal(one(page, /<meta property="og:title" content="([^"]+)">/g), title)
    assert.equal(one(page, /<meta property="og:description" content="([^"]+)">/g), description)
    assert.equal(one(page, /<meta property="og:image" content="([^"]+)">/g), `${SITE}og.png`)
    const facts = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]!))
    assert.deepEqual(facts.map(f => f['@type']), ['BreadcrumbList', 'TechArticle'], p.file)
    assert.equal(facts[0].itemListElement.at(-1).item, p.url)
    assert.equal(facts[1].url, p.url)
    titles.add(title)
    canonicals.add(p.url)
  }
  assert.equal(titles.size, pages.length)
  assert.equal(canonicals.size, pages.length)
})

test('every internal link, file and anchor in the built pages resolves', () => {
  const onTheSiteAlready = new Set(['index.html', 'favicon.svg'])
  const broken = pages.flatMap(p => {
    const markup = html(p.file).replace(/<(script|template)\b(?![^>]*\bsrc=)[\s\S]*?<\/\1>/g, ' ')
    return [...markup.matchAll(/<(?:a|link|script|img)\b[^>]*?\b(?:href|src)="([^"]*)"/g)].flatMap(([, link]) => {
      if (/^[a-z]+:/.test(link!)) return []
      const [path, anchor] = link!.split('#')
      let target = path ? normalize(join(dirname(p.file), path)) : p.file
      if (target === '.' || target.endsWith('/')) target = join(target, 'index.html')
      if (onTheSiteAlready.has(target)) return []
      if (!existsSync(join(site, target))) return [`${p.file}: ${link}`]
      if (anchor && !html(target).includes(` id="${anchor}"`)) return [`${p.file}: ${link}`]
      return []
    })
  })
  assert.deepEqual(broken, [])
  assert.ok(existsSync(join(site, 'docs/fonts/DepartureMono-Regular.woff2')))
})

test('every page links to the one before it and the one after it', () => {
  const linked = pages.map(p => [...html(p.file).matchAll(/<a class="(?:prev|next)" href="([^"]+)"/g)].length)
  assert.equal(linked.filter(n => n === 1).length, 2)
  assert.equal(linked.filter(n => n === 2).length, pages.length - 2)
})

test('the sitemap lists the home page and every docs page', () => {
  const listed = [...readFileSync(join(site, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
  assert.deepEqual(listed.sort(), [SITE, ...pages.map(p => p.url)].sort())
})

test('an old #page or #page/heading link moves to that page, and a heading link stays', () => {
  const script = one(html('docs/index.html'), /<script>(\(function old[\s\S]*?)<\/script>/g)
  const opened = (hash: string) => {
    let moved: string | undefined
    runInNewContext(script, { location: { hash, replace: (to: string) => { moved = to } }, addEventListener() {}, localStorage: { getItem: () => null }, document: { documentElement: { dataset: {} } } })
    return moved
  }
  assert.equal(opened('#approvals'), 'approvals/')
  assert.equal(opened('#approvals/some-heading'), 'approvals/#some-heading')
  assert.equal(opened('#how-kage-works/one-hub-many-doors'), '#one-hub-many-doors')
  assert.equal(opened('#one-hub-many-doors'), undefined)
  assert.equal(opened(''), undefined)
})

test('markdown text cannot inject HTML through the head of a page or its structured data', () => {
  const source = mkdtempSync(join(tmpdir(), 'kage-docs-source-'))
  made.push(source)
  const hostile = 'A </script><script>alert(1)</script> "quoted" $& <!-- title'
  writeFileSync(join(source, 'README.md'), `# ${hostile}\n\n${hostile}.\n\n## ${hostile}\n\nMore.\n`)
  const page = readFileSync(join(build(source), 'docs/index.html'), 'utf8')
  const head = page.slice(0, page.indexOf('</head>'))
  assert.ok(!head.includes('<script>alert'), 'the head holds an injected tag')
  const facts = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]!))
  assert.equal(facts[1].headline, hostile)
  assert.match(page, /<h1>A &lt;\/script&gt;/)
  assert.ok(!readFileSync(join(dirname(join(build(source), 'docs/index.html')), 'search.js'), 'utf8').includes('</script'))
})
