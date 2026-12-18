import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  cpSync,
  readdirSync,
  renameSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
const archive = resolve(process.argv[2])
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
mkdirSync('build', { recursive: true })
const root = mkdtempSync(resolve('build', 'consumer-'))
try {
  for (const tool of ['npm', 'bun']) {
    const cwd = join(root, tool)
    mkdirSync(cwd)
    const run = (bin, args) =>
      execFileSync(bin, args, {
        cwd,
        stdio: 'inherit',
        env: { ...process.env, BUN_INSTALL_CACHE_DIR: join(root, 'cache') },
      })
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ name: 'installation-test', private: true, type: 'module' }),
    )
    if (tool === 'npm')
      run('npm', ['install', '--ignore-scripts', '--offline', '--no-audit', '--no-fund', archive])
    else run('bun', ['add', '--ignore-scripts', archive])
    const pkg = join(cwd, 'node_modules/vboxkit')
    assert.equal(JSON.parse(readFileSync(join(pkg, 'package.json'))).version, manifest.version)
    cpSync('test', join(cwd, 'test'), { recursive: true })
    const files = readdirSync('test')
      .filter((f) => f.endsWith('.test.mjs'))
      .map((f) => 'test/' + f)
    if (tool === 'npm') run('node', ['--test', ...files])
    else run('bun', ['test', '--timeout', '30000', './test'])
    // A missing helper must stop publication without disabling log analysis.
    renameSync(join(pkg, 'dist/native'), join(cwd, 'unavailable'))
    writeFileSync(
      join(cwd, 'missing.mjs'),
      [
        "import assert from 'node:assert/strict'",
        "import {writeFileSync,existsSync} from 'node:fs'",
        "import {readTelemetry,writeRecording} from 'vboxkit'",
        "writeFileSync('Test.vbo','[column names]\\ntime velocity\\n[data]\\n120000 0\\n')",
        "assert.equal((await readTelemetry('Test.vbo')).samples[0].speedKmh,0)",
        "await assert.rejects(writeRecording('Test.vbo',{destination:'clip',media:'log-only'}),{code:'UNSUPPORTED_FILESYSTEM'})",
        "assert.equal(existsSync('clip'),false)",
      ].join('\n'),
    )
    run(tool === 'npm' ? 'node' : 'bun', ['missing.mjs'])
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
