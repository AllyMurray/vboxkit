import { constants } from 'node:fs'
import { access, lstat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { fail } from './core.js'

export function helperName(platform: string, arch: string): string {
  if (arch === 'arm64' || arch === 'x64') {
    if (platform === 'darwin') return 'publish-darwin-universal'
    if (platform === 'linux') return 'publish-linux-' + arch
  }
  return fail('UNSUPPORTED_FILESYSTEM', 'This platform has no exclusive publication helper')
}

// Resolve lazily so a read-only consumer never needs a native executable.
export async function publicationHelper(): Promise<string> {
  const name = helperName(process.platform, process.arch)
  const path = fileURLToPath(new URL('./native/' + name, import.meta.url))
  try {
    if ((await lstat(path)).isFile()) {
      await access(path, constants.X_OK)
      return path
    }
  } catch {
    /* Report a typed error without leaking the installation path. */
  }
  return fail('UNSUPPORTED_FILESYSTEM', 'Missing or non-executable publication helper for this platform')
}
