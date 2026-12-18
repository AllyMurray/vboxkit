import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import * as kit from 'vboxkit'
import { code, runLog, fixture, log } from './fixtures.mjs'

function movie(target, audio = false, seconds = 2) {
  execFileSync('ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-n',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=160x96:r=10:d=' + seconds,
    ...(audio
      ? ['-f', 'lavfi', '-i', 'sine=frequency=1000:duration=2:sample_rate=48000', '-c:a', 'aac']
      : []),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '10',
    '-bf',
    '0',
    '-sc_threshold',
    '0',
    target,
  ])
}
test(
  'two MP4s, exact and expanded cuts, media copy, decoded playback and second-generation trim',
  { timeout: 30000 },
  () =>
    fixture(runLog(), async ({ source, path, out, dest }) => {
      const a = join(source, 'Run_0001.mp4'),
        b = join(source, 'Run_0002.mp4')
      movie(a)
      movie(b, true)
      const original = [a, b, path].map((p) => readFileSync(p))
      const rec = await kit.openRecording(path)
      assert.equal((await kit.validateRecording(path)).video, 'complete')
      const request = { startMs: 1100, endMs: 2900 }
      await assert.rejects(kit.trim(rec, request, { destination: dest }), code('UNSUPPORTED_CUT'))
      assert.equal(existsSync(dest), false)
      const result = await kit.trim(rec, request, { destination: dest, boundary: 'expand' })
      assert.deepEqual(result.manifest.actual, { startMs: 1000, endMs: 3000 })
      assert.deepEqual(
        result.manifest.segments.map((m) => m.sourceLocal),
        [
          { startMs: 1000, endMs: 2000 },
          { startMs: 0, endMs: 1000 },
        ],
      )
      assert.equal(result.verification.checks.length, 6)
      assert.equal((await kit.verifyExport(JSON.parse(JSON.stringify(result.manifest)))).passed, true)
      const reopened = await kit.openRecording(result.manifest.outputs[0].path)
      assert.equal(reopened.segments.length, 2)
      assert.equal(reopened.summary.sampleCount, 20)
      const head = kit.videoAt(reopened, { clock: 'elapsed', elapsedMs: 0 })
      assert.equal(head.position.localMs, 0)
      const part = kit.videoAt(reopened, { clock: 'elapsed', elapsedMs: 1100 })
      assert.equal(part.position.localMs, 100)
      assert.equal(part.position.fileIndex, 2)
      const next = await kit.trim(
        reopened,
        { startMs: 1000, endMs: 2000 },
        { destination: join(out, 'again') },
      )
      assert.equal(next.manifest.segments[0].sourceIndex, 2)
      assert.equal(next.manifest.segments[0].outputIndex, 1)
      const copied = await kit.writeRecording(path, { destination: join(out, 'copy') })
      assert.deepEqual(
        copied.manifest.outputs.map((d) => d.sha256),
        copied.manifest.sources.map((d) => d.sha256),
      )
      assert.deepEqual(
        [a, b, path].map((p) => readFileSync(p)),
        original,
      )
    }),
)

test(
  'a measured 20-second lap survives a 21-second media export and reanalysis',
  { timeout: 30000 },
  async () => {
    const samples = Array.from({ length: 460 }, (_, i) => {
      const time = '1200' + (i / 20).toFixed(2).padStart(5, '0')
      return [time, 80, 0, -i * 0.0006, 1, i * 50].join(' ')
    })
    const text = log(
      samples,
      'time velocity lat long avifileindex avitime',
      'File created on 01/01/2000\r\n[avi]\r\nRun_',
    )
    await fixture(text, async ({ source, path, dest }) => {
      movie(join(source, 'Run_0001.mp4'), false, 23)
      const recording = await kit.openRecording(path, { includePosition: true })
      const line = (kind, longitude) => ({
        kind,
        label: kind,
        from: { latitude: -0.001, longitude },
        to: { latitude: 0.001, longitude },
        directionDegrees: 90,
      })
      const layout = kit.createCircuit(recording.telemetry, {
        id: 'course',
        name: 'Test',
        start: line('start', 0.000205),
        splits: [line('split', 0.002205)],
        finish: line('finish', 0.004205),
      })
      const timed = (record) => kit.detectLaps(record.telemetry, layout).find((l) => l.complete)
      const lap = timed(recording)
      assert.equal(lap.durationMs, 20000)
      await assert.rejects(kit.exportLap(lap, { destination: dest }), code('UNSUPPORTED_CUT'))
      assert.equal(existsSync(dest), false)
      const { manifest: m } = await kit.exportLap(lap, { destination: dest, boundary: 'expand' })
      assert.deepEqual(m.requested, { startMs: 1025, endMs: 21025 })
      assert.deepEqual(m.actual, { startMs: 1000, endMs: 22000 })
      assert.equal(m.measured.splits[0].elapsedMs, 11025)
      const output = await kit.openRecording(m.outputs[0].path, { includePosition: true })
      const exportedLap = timed(output)
      assert.equal(exportedLap.startMs, 25)
      assert.equal(exportedLap.durationMs, lap.durationMs)
      assert.equal((await kit.verifyExport(JSON.parse(JSON.stringify(m)))).passed, true)
    })
  },
)

test(
  'recorder pre-roll and trailing references cannot invalidate a verified interior cut',
  { timeout: 30000 },
  async () => {
    const rows = Array.from({ length: 16 }, (_, i) =>
      [
        '12000' + Math.floor(i / 10) + '.' + (i % 10),
        55,
        '0001',
        String(500 + i * 100).padStart(9, '0'),
      ].join(' '),
    )
    const text = log(
      rows,
      'time velocity avifileindex avitime',
      'File created on 01/01/2000\r\n[AVI]\r\nRun_\r\nmp4',
    )
    await fixture(text, async ({ path, source, dest, out }) => {
      movie(join(source, 'Run_0001.mp4'))
      assert.equal((await kit.validateRecording(path)).video, 'incomplete')
      const { manifest } = await kit.trim(
        path,
        { startMs: 600, endMs: 1150 },
        { destination: dest, boundary: 'expand' },
      )
      assert.deepEqual(manifest.actual, { startMs: 500, endMs: 1500 })
      assert.deepEqual(manifest.segments[0].sourceLocal, { startMs: 1000, endMs: 2000 })
      const exported = readFileSync(manifest.outputs[0].path, 'utf8')
      assert.match(exported, /\[AVI\]\r\nClip_\r\nmp4/)
      assert.match(exported, /0001 000000000/)
      await assert.rejects(
        kit.trim(
          path,
          { startMs: 1400, endMs: 1550 },
          { destination: join(out, 'missing'), boundary: 'expand' },
        ),
        code('UNSUPPORTED_CUT'),
      )
      assert.equal(existsSync(join(out, 'missing')), false)
    })
  },
)
