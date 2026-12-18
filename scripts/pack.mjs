import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  constants,
  accessSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  lstatSync,
  appendFileSync,
} from 'node:fs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { helperName } from '../dist/platform.js'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal(pkg.name, 'vboxkit')
assert.match(pkg.version, /^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
assert.equal(pkg.license, 'MIT')
assert.ok(!pkg.private && !pkg.dependencies && !pkg.scripts.install && !pkg.scripts.postinstall)
assert.ok(
  readFileSync('CHANGELOG.md', 'utf8')
    .split('\n')
    .includes('## ' + pkg.version),
)
const mode = process.argv[2]
assert.ok(['check', 'local', 'release'].includes(mode))
const binaries =
  mode === 'local'
    ? [helperName(process.platform, process.arch)]
    : ['publish-darwin-universal', 'publish-linux-arm64', 'publish-linux-x64']
const modules = [
  'core',
  'export',
  'index',
  'laps',
  'media',
  'parser',
  'performance',
  'plan',
  'platform',
  'recording',
  'storage',
  'timeline',
  'types',
  'verify',
]
const inventory = [
  'README.md',
  'package.json',
  'LICENSE',
  'CHANGELOG.md',
  'native/publish.c',
  ...modules.flatMap((n) => ['dist/' + n + '.js', 'dist/' + n + '.d.ts']),
  ...binaries.map((n) => 'dist/native/' + n),
]
for (const path of inventory) assert.ok(lstatSync(path).isFile(), 'Unexpected link or directory ' + path)
for (const binary of binaries) {
  const path = 'dist/native/' + binary
  accessSync(path, constants.X_OK)
  const bytes = readFileSync(path)
  if (binary.includes('darwin')) {
    assert.equal(bytes.readUInt32BE(0), 0xcafebabe)
    assert.equal(bytes.readUInt32BE(4), 2)
    assert.deepEqual([bytes.readUInt32BE(8), bytes.readUInt32BE(28)].sort(), [0x01000007, 0x0100000c])
  } else {
    assert.equal(bytes.readUInt32BE(0), 0x7f454c46)
    assert.equal(bytes.readUInt16LE(18), binary.endsWith('x64') ? 62 : 183)
  }
}
for (const [dir, regex] of [
  ['dist', /\.(js|d\.ts)$/],
  ['dist/native', /^publish-/],
]) {
  for (const file of readdirSync(dir))
    if (regex.test(file)) assert.ok(inventory.includes(dir + '/' + file), 'Unexpected build output ' + file)
}
if (mode !== 'check') {
  mkdirSync('build', { recursive: true })
  const folder = mkdtempSync(resolve('build', 'pack-'))
  try {
    const [{ filename, files }] = JSON.parse(
      execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', folder], {
        encoding: 'utf8',
      }),
    )
    assert.deepEqual(files.map((f) => f.path).sort(), inventory.sort(), 'Unexpected package contents')
    const archive = join(folder, filename)
    const hash = createHash('sha512').update(readFileSync(archive)).digest('base64')
    const out = mode === 'local' ? 'build/vboxkit.tgz' : process.argv[3]
    assert.ok(out)
    copyFileSync(archive, out, mode === 'local' ? 0 : constants.COPYFILE_EXCL)
    console.log(pkg.name + '@' + pkg.version, 'sha512-' + hash)
    if (mode === 'release' && process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, 'sha512=' + hash + '\nversion=' + pkg.version + '\n')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
