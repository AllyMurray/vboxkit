import { constants } from 'node:fs'
import { open, lstat, mkdtemp, readdir, realpath, rmdir, unlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join, resolve, relative, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { check, fail, progress } from './core.js'
import type { FileDigest, IOOptions } from './types.js'
import { stamp } from './recording.js'

export async function digest(path: string, o: IOOptions): Promise<FileDigest> {
  check(o)
  const before = await stamp(path)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  const h = createHash('sha256')
  let bytes = 0
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024)
    for (;;) {
      check(o)
      const { bytesRead } = await file.read(buf)
      if (!bytesRead) break
      bytes += bytesRead
      h.update(buf.subarray(0, bytesRead))
    }
  } finally {
    await file.close()
  }
  if (before !== (await stamp(path))) fail('SOURCE_CHANGED', 'File changed during hashing')
  return { path, bytes, sha256: h.digest('hex') }
}
export function outside(parent: string, path: string) {
  const r = relative(parent, path)
  return r === '..' || r.startsWith('..' + sep)
}
const identity = (s: { dev: bigint; ino: bigint }) => [s.dev, s.ino].join(':')
const unsafe = (): never =>
  fail(
    'UNSAFE_DESTINATION',
    'Use a new destination outside all source trees under an existing real directory',
  )
async function dirId(dir: string) {
  const stat = await lstat(dir, { bigint: true }).catch(unsafe)
  if (!stat.isDirectory() || (await realpath(dir)) !== dir) unsafe()
  return identity(stat)
}
export async function assertSource(path: string, id: string | undefined) {
  if (
    !id ||
    (await stamp(path).catch(() => null)) !== id ||
    (await realpath(path).catch(() => null)) !== path
  )
    fail('SOURCE_CHANGED', 'Source identity changed or is aliased')
}

export async function stagePackage<T>(
  dest: string,
  sources: string[],
  o: IOOptions,
  work: (dir: string, own: (name: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  const parent = dirname(dest)
  const parentId = await dirId(parent)
  if (dest === parent || basename(dest).startsWith('.vboxkit-')) unsafe()
  for (const src of sources) {
    if (!outside(dirname(src), dest) || (await realpath(src)) !== src) unsafe()
  }
  if (
    await lstat(dest).catch((e) => {
      if (e.code !== 'ENOENT') throw e
      return null
    })
  )
    fail('OUTPUT_EXISTS', 'Destination already exists')
  const pinned = await open(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    progress(o, 'write', 0, sources.length, 'files')
    if (identity(await pinned.stat({ bigint: true })) !== parentId || (await dirId(parent)) !== parentId)
      unsafe()
    const dir = await mkdtemp(join(parent, '.vboxkit-'))
    const stageId = await dirId(dir)
    const unchanged = async () => parentId === (await dirId(parent)) && stageId === (await dirId(dir))
    // Every entry is tracked individually. Never recursively remove a directory
    // that another writer could have populated or replaced.
    const owned = new Map<string, string>()
    const own = async (name: string) => {
      if (basename(name) !== name || !(await unchanged())) unsafe()
      const p = resolve(dir, name)
      owned.set(p, identity(await lstat(p, { bigint: true })))
    }
    let committed = false
    try {
      if (!(await unchanged())) unsafe()
      const result = await work(dir, own)
      if (!(await unchanged()) || (await readdir(dir)).length !== owned.size) unsafe()
      for (const [path, id] of owned) {
        const stat = await lstat(path, { bigint: true })
        if (!stat.isFile() || stat.nlink !== 1n || identity(stat) !== id) unsafe()
      }
      check(o)
      const binary = fileURLToPath(new URL('./vboxkit-publish', import.meta.url))
      const r = spawnSync(
        binary,
        [parent, basename(dir), basename(dest), ...parentId.split(':'), ...stageId.split(':')],
        { stdio: 'ignore' },
      )
      if (r.status === 1) fail('OUTPUT_EXISTS', 'A competing writer created the destination')
      if (r.status === 2) unsafe()
      if (r.status === 4) fail('IO_ERROR', 'Exclusive directory commit failed')
      if (r.status !== 0) fail('UNSUPPORTED_FILESYSTEM', 'Exclusive publication unavailable')
      committed = true
      return result
    } finally {
      if (!committed && (await unchanged().catch(() => false))) {
        for (const [p, id] of owned) {
          const stat = await lstat(p, { bigint: true }).catch(() => null)
          if (stat?.isFile() && identity(stat) === id) await unlink(p).catch(() => {})
        }
        await rmdir(dir).catch(() => {})
      }
    }
  } finally {
    await pinned.close().catch(() => {})
  }
}
