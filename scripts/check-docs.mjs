import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as kit from 'vboxkit'

const docs = 'docs-site/src/content/docs'
const headings = new Set()
const expected = new Map([
  ['getting-started/quick-start.md', '39 0'],
  ['examples/camera.md', '1 100 47'],
  ['examples/sectors.md', '400\n[ 200, 200 ]'],
])

// Compile snippets independently with the same strict options as package consumers.
mkdirSync('build', { recursive: true })
const dir = mkdtempSync('build/docs-')
try {
  let count = 0
  for (const file of readdirSync(docs, { recursive: true })) {
    if (!/\.mdx?$/.test(file)) continue
    const text = readFileSync(join(docs, file), 'utf8')
    if (file.startsWith('api/')) {
      for (const [, name] of text.matchAll(/^## (\w+)$/gm)) headings.add(name)
    }
    for (const [, lang, code] of text.matchAll(/^```(ts|js)\n([\s\S]*?)^```$/gm)) {
      const name = file.replaceAll('/', '-') + '-' + ++count
      if (lang === 'ts') {
        writeFileSync(join(dir, name + '.ts'), code)
      } else if (expected.has(file)) {
        const result = execFileSync(process.execPath, ['--input-type=module'], {
          input: code,
          encoding: 'utf8',
        })
        assert.equal(result.trim(), expected.get(file), file)
        expected.delete(file)
      }
    }
  }
  assert.equal(expected.size, 0, 'Missing runnable example')
  for (const name of Object.keys(kit)) assert.ok(headings.has(name), 'Missing API heading for ' + name)
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ extends: '../../test/tsconfig.json', include: ['*.ts'] }),
  )
  execFileSync('tsc', ['-p', dir], { stdio: 'inherit' })
  console.log('Checked', count, 'examples and', Object.keys(kit).length, 'public exports')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
