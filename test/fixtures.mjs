import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const log = (rows, columns = 'time velocity', preamble = 'File created on 01/01/2000') =>
  [preamble, '[column names]', columns, '[data]', ...rows, ''].join('\r\n')
export const course = (step = 100) =>
  log(
    Array.from({ length: 7 }, (_, j) =>
      ['120000.' + String(j * step).padStart(3, '0'), 36 + j, 0, String((1 - j) * 0.003), 8, 90].join(' '),
    ),
    'time velocity lat long sats heading',
  )
const line = (kind, longitude) => ({
  kind,
  label: kind,
  from: { latitude: -0.001, longitude },
  to: { latitude: 0.001, longitude },
  directionDegrees: 90,
})
export const definition = {
  id: 'test',
  name: 'Straight',
  start: line('start', 0),
  splits: [line('split', 0.0001)],
  finish: line('finish', 0.0002),
}
export const runLog = () =>
  log(
    Array.from({ length: 40 }, (_, j) =>
      ['12000' + Math.floor(j / 10) + '.' + (j % 10), 10 + j, j < 20 ? 1 : 2, (j % 20) * 100].join(' '),
    ),
    'time velocity avifileindex avitime',
    'File created on 01/01/2000\r\n[avi]\r\nRun_',
  )
export const code = (expected) => (e) => e?.name === 'VBoxKitError' && e.code === expected
export async function fixture(text, fn) {
  mkdirSync('build', { recursive: true })
  const dir = mkdtempSync(resolve('build', 'test-'))
  const source = join(dir, 'input'),
    out = join(dir, 'output'),
    path = join(source, 'Run.vbo')
  mkdirSync(source)
  mkdirSync(out)
  writeFileSync(path, text, { flag: 'wx' })
  try {
    return await fn({ source, out, path, dest: join(out, 'export') })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
