import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const app = resolve(import.meta.dirname, '../../app'), pages = resolve(process.argv[2] ?? 'pages')
const packages = createRequire(join(app, 'package.json'))
const load = name => import(pathToFileURL(packages.resolve(name)).href)
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel', userAgent: '' } })
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
const { build, createServer } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')).href)
const { createElement } = (await load('react')).default, { renderToString } = (await load('react-dom/server')).default
const out = join(app, 'dist-landing')

await build({ root: app, base: './', publicDir: false, logLevel: 'warn', build: { outDir: out, emptyOutDir: true, assetsDir: 'landing', assetsInlineLimit: 0, rolldownOptions: { input: join(app, 'landing.html') } } })
const server = await createServer({ root: app, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { Landing } = await server.ssrLoadModule('/landing/Landing.tsx'), { QUESTIONS } = await server.ssrLoadModule('/landing/Setup.tsx')
const files = readdirSync(join(out, 'landing'))
const words = renderToString(createElement(Landing)).replace(/\/landing\/media\/([\w-]+)(\.\w+)/g, (path, name, kind) => {
  const made = files.find(f => f.startsWith(`${name}-`) && f.endsWith(kind))
  if (!made) throw new Error(`The build has no file for ${path}`)
  return `./landing/${made}`
})
await server.close()

const facts = [
  { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Kage', description: 'Your own Claude Code, reachable from Slack, a call, email or the Kage app. It works on your computer. It asks before commands your Claude Code settings don’t allow.', applicationCategory: 'DeveloperApplication', operatingSystem: 'macOS, Linux', url: 'https://aloki-alok.github.io/kage/', codeRepository: 'https://github.com/aloki-alok/kage', license: 'https://polyformproject.org/licenses/noncommercial/1.0.0' },
  { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: QUESTIONS.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) },
].map(fact => `<script type="application/ld+json">${JSON.stringify(fact).replaceAll('<', '\\u003c')}</script>`).join('\n')

const page = readFileSync(join(out, 'landing.html'), 'utf8').replace('<div id="root"></div>', () => `<div id="root">${words}</div>`).replace('</head>', () => `${facts}\n</head>`)
rmSync(join(pages, 'landing'), { recursive: true, force: true })
cpSync(join(out, 'landing'), join(pages, 'landing'), { recursive: true })
writeFileSync(join(pages, 'index.html'), page)
rmSync(out, { recursive: true })
console.log(`Wrote ${join(pages, 'index.html')}, ${Math.round(page.length / 1024)} KB`)
