import { spawnSync } from 'node:child_process'
import { renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
if (['darwin', 'linux'].includes(process.platform)) {
  const folder = fileURLToPath(new URL('../', import.meta.url))
  const out = folder + 'dist/vboxkit-publish'
  const temp = out + '.' + process.pid
  const result = spawnSync(
    'cc',
    ['-O2', '-Wall', '-Wextra', '-Werror', folder + 'native/publish.c', '-o', temp],
    { stdio: 'inherit' },
  )
  if (result.status !== 0) throw new Error('A C compiler is required to build the exclusive export helper')
  renameSync(temp, out)
}
