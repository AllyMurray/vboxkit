import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import * as kit from 'vboxkit'
import { log, runLog, fixture, code } from './fixtures.mjs'

test('public surface includes 30 operations and the error class', () => {
  assert.equal(Object.keys(kit).length, 31)
  assert.ok(new kit.VBoxKitError('INVALID_INPUT', 'test') instanceof Error)
})
test('metadata, position redaction, consent, duplicate channels and byte ownership', async () => {
  const data = log(
    ['120000.0 0 3120 -60 1500 123 456 333 222', '120000.1 ? 3120 -60 1700 111 456 333 222'],
    'time velocity lat long rpm Latitude private lat rpm',
    '[comments]\nDevice model: Test\nFirmware: 1.2\nLog rate: 10\n[laptiming]\nStart -60 3120 -60.1 3120.2',
  )
  const hidden = kit.parseTelemetry(data, { extraChannels: 'all' })
  assert.equal(hidden.samples[0].position, null)
  assert.equal(hidden.samples[0].speedKmh, 0)
  assert.equal(hidden.samples[1].speedKmh, null)
  assert.deepEqual(hidden.samples[0].extra, { 4: 1500, 8: 222 })
  assert.equal(hidden.samples[0].sourceRow, null)
  assert.deepEqual(hidden.gates, [])
  assert.equal(hidden.summary.firstUtcMs, null)
  assert.equal(hidden.summary.device.nominalRateHz, 10)
  assert.throws(() => kit.parseTelemetry(data, { includeSource: true }), code('INVALID_INPUT'))
  const bytes = Buffer.from(data)
  const shown = kit.parseTelemetry(bytes, {
    includeSource: true,
    includePosition: true,
    extraChannels: 'all',
  })
  bytes.fill(0)
  assert.deepEqual(shown.samples[0].position, { latitude: 52, longitude: 1 })
  assert.equal(shown.samples[0].extra[6], 456)
  assert.equal(shown.samples[0].sourceRow.fields[2], '3120')
  assert.equal(Buffer.from(shown.source.original.bytes).toString(), data)
  assert.equal(shown.gates[0].kind, 'start')
  await fixture(data, async ({ path }) => {
    assert.deepEqual(await kit.readChannels(path), shown.summary.channels)
    assert.equal((await kit.readMetadata(path)).gates.length, 0)
    assert.equal((await kit.readMetadata(path, { includePosition: true })).gates.length, 1)
  })
})
test('streaming honours windows, gaps, bad rows, midnight, resets and cancellation', async () => {
  const text = log(['235959.96 1', '000000.00 2', '000001.00 3', '? 42', '000001.04 NaN', '000000.90 1'])
  const full = kit.parseTelemetry(text)
  assert.deepEqual(
    full.samples.map((s) => s.elapsedMs),
    [0, 40, 1040, 1080, null],
  )
  assert.deepEqual(
    full.samples.map((s) => s.breakBefore),
    [null, null, 'gap', 'invalid', 'reset'],
  )
  assert.equal(full.samples[1].utcMs, Date.UTC(2000, 0, 2))
  assert.equal(full.samples.at(-1).utcMs, null)
  await fixture(text, async ({ path }) => {
    const opts = { startMs: 1040, endMs: 1100 }
    const events = []
    for await (const e of kit.streamTelemetry(path, { ...opts, batchSize: 1 })) events.push(e)
    assert.equal(events[0].kind, 'metadata')
    assert.deepEqual(events.at(-1).summary, full.summary)
    assert.deepEqual(
      events.filter((e) => e.kind === 'samples').flatMap((e) => e.samples),
      full.samples.slice(2, 4),
    )
    assert.deepEqual((await kit.readTelemetry(path, opts)).samples, full.samples.slice(2, 4))
    const ctl = new AbortController()
    await assert.rejects(async () => {
      for await (const e of kit.streamTelemetry(path, { signal: ctl.signal, batchSize: 1 }))
        if (e.kind === 'samples') ctl.abort()
    }, code('ABORTED'))
  })
})
test('lookup is exact by default and respects ties, discontinuities and duplicate timestamps', () => {
  const t = kit.parseTelemetry(log(['120000 0', '120000.04 1', '120001 2', '120001 3']))
  const lookup = (elapsedMs, toleranceMs) => kit.sampleAt(t, { clock: 'elapsed', elapsedMs }, { toleranceMs })
  assert.equal(lookup(20).reason, 'OUTSIDE_TOLERANCE')
  assert.equal(lookup(20, 50).sample.index, 0)
  assert.equal(lookup(50, 50).reason, 'GAP')
  assert.equal(lookup(1000).reason, 'AMBIGUOUS_TIME')
  assert.equal(kit.sampleAt(t, { clock: 'utc', utcMs: Date.UTC(2000, 0, 1, 12) }).sample.speedKmh, 0)
})
test('camera playback uses each segment UTC start, preserving local and overlapping clocks', () => {
  const start = Date.UTC(2000, 0, 1, 12)
  const t = kit.parseTelemetry(log(['120000 10', '120005.5 12', '120006 30']))
  const clips = [
    { startUtcMs: start, durationMs: 3750, offsetMs: 0 },
    { startUtcMs: start + 5000, durationMs: 4000, offsetMs: 3750 },
  ]
  const view = kit.alignTelemetry([t], clips)
  const q = { clock: 'playback', playbackMs: 4250 }
  const hit = kit.sampleAt(view, q)
  assert.equal(hit.localMs, 500)
  assert.equal(hit.sample.speedKmh, 12)
  assert.equal(hit.segmentIndex, 1)
  const other = kit.parseTelemetry(log(['120005.5 13']))
  assert.equal(kit.sampleAt(kit.alignTelemetry([t, other], clips), q).reason, 'AMBIGUOUS_TIME')
  assert.equal(kit.alignTelemetry([t], [clips[0], { ...clips[0], offsetMs: 3750 }]).samples.length, 2)
  assert.throws(() => kit.alignTelemetry([t], [clips[0], clips[0]]), code('INVALID_RANGE'))
  const spans = [600.123456, 90.000016, 20]
  kit.alignTelemetry(
    [],
    spans.map((s, j) => ({
      durationMs: s * 1000,
      startUtcMs: start,
      offsetMs: spans.slice(0, j).reduce((a, b) => a + b, 0) * 1000,
    })),
  )
})
test('explicit candidate lists, recursion, absent segments, duplicates, broken video and invalid handles', () =>
  fixture(runLog(), async ({ source, path }) => {
    const a = join(source, 'Run_0001.mp4'),
      b = join(source, 'Run_0002.mp4')
    writeFileSync(b, 'invalid')
    mkdirSync(join(source, 'folder'))
    writeFileSync(join(source, 'folder', 'Run.vbo'), runLog())
    assert.equal((await kit.discoverRecordings({ directory: source })).recordings.length, 1)
    assert.equal((await kit.discoverRecordings({ directory: source, recursive: true })).recordings.length, 2)
    assert.deepEqual((await kit.discoverRecordings({ files: [path] })).recordings[0].videoCandidates, [])
    const opened = await kit.openRecording(path)
    assert.equal(opened.segments[0].status, 'missing')
    assert.equal(kit.videoAt(opened, { clock: 'elapsed', elapsedMs: 0 }).reason, 'MISSING_VIDEO')
    const pos = kit.videoAt(opened, { clock: 'elapsed', elapsedMs: 2200 }).position
    assert.deepEqual(pos, { path: b, localMs: 200, fileIndex: 2 })
    assert.throws(
      () => kit.videoAt({ ...opened }, { clock: 'video', fileIndex: 2, localMs: 0 }),
      code('INVALID_HANDLE'),
    )
    assert.equal((await kit.validateRecording(path)).video, 'incomplete')
    writeFileSync(a, 'invalid')
    assert.notEqual((await kit.validateRecording(path)).video, 'complete')
    writeFileSync(join(source, 'Run_0001.avi'), 'invalid')
    assert.equal((await kit.inspectRecording(path)).segments[0].status, 'ambiguous')
    assert.equal(
      (await kit.inspectRecording({ logPath: path, videoCandidates: [a, b] })).segments[0].status,
      'matched',
    )
  }))
