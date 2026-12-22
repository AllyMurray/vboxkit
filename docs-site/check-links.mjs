import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

// Resolve built links as a GitHub Pages project site, including cross-page anchors.
const base = new URL('https://allymurray.github.io/vboxkit/')
const pages = new Map()
const links = []
for (const path of new Bun.Glob('**/*.html').scanSync('dist')) {
  const url = new URL(path.replace(/index\.html$/, ''), base)
  const ids = new Set()
  pages.set(url.pathname, ids)
  new HTMLRewriter()
    .on('[id]', {
      element(el) {
        ids.add(el.getAttribute('id'))
      },
    })
    .on('a[href], [src], link[rel=stylesheet], link[rel=sitemap], link[rel="shortcut icon"]', {
      element(el) {
        const target = new URL(el.getAttribute('href') ?? el.getAttribute('src'), url)
        if (target.origin === base.origin) links.push([url.pathname, target])
      },
    })
    .transform(await Bun.file('dist/' + path).text())
}
assert(pages.has(base.pathname), 'Missing homepage')
for (const [from, { pathname, hash }] of links) {
  const message = from + ' links to missing ' + pathname + hash
  assert(pathname.startsWith(base.pathname), message)
  const ids = pages.get(pathname)
  if (!ids) assert(existsSync('dist/' + pathname.slice(base.pathname.length)), message)
  if (ids && hash) assert(ids.has(decodeURIComponent(hash.slice(1))), message)
}
console.log('Checked', links.length, 'local links and assets across', pages.size, 'pages')
