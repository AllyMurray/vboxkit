import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = join(root, 'dist/native')
const mac = process.platform === 'darwin'
if (!['x64', 'arm64'].includes(process.arch) || (!mac && process.platform !== 'linux')) {
  console.warn('Read and analyse only. No exclusive directory rename helper for this platform.')
} else {
  mkdirSync(dir, { recursive: true })
  const tmp = mkdtempSync(join(dir, '.compile-'))
  const target = mac ? 'darwin-universal' : 'linux-' + process.arch
  const flags = mac
    ? ['-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0']
    : ['-static', '-s', '-Wl,--build-id=none']
  try {
    const binary = join(tmp, 'publish')
    execFileSync(
      'cc',
      ['-Os', '-Wall', '-Wextra', '-Werror', ...flags, join(root, 'native/publish.c'), '-o', binary],
      { stdio: 'inherit' },
    )
    renameSync(binary, join(dir, 'publish-' + target))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
