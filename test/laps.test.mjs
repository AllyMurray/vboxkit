import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import * as kit from 'vboxkit'
import { code, course, definition, fixture, log } from './fixtures.mjs'

const session = (step = 100) => kit.parseTelemetry(course(step), { includePosition: true })
const run = session()
const circuit = kit.createCircuit(run, definition)
const lap = kit.detectLaps(run, circuit).find((l) => l.complete)
test('directed finite lines, touches, reversal, exact fixes and interpolated crossings', () => {
  assert.throws(
    () => kit.createCircuit({ ...run, samples: run.samples.slice(0, 3) }, definition),
    code('INSUFFICIENT_DATA'),
  )
  const hits = kit.detectCrossings(run, [definition.start, definition.finish])
  assert.deepEqual(
    hits.map((h) => h.elapsedMs),
    [100, 500],
  )
  const shifted = {
    ...definition.start,
    from: { latitude: -0.001, longitude: 0.000025 },
    to: { latitude: 0.001, longitude: 0.000025 },
  }
  const crossing = kit.detectCrossings(run, [shifted])[0]
  assert.equal(crossing.elapsedMs, 150)
  assert.equal(crossing.interpolated, true)
  assert.equal(kit.detectCrossings(run, [{ ...definition.start, directionDegrees: 270 }]).length, 0)
  const touch = {
    ...run,
    samples: [run.samples[0], run.samples[1], { ...run.samples[2], position: run.samples[0].position }],
  }
  assert.equal(kit.detectCrossings(touch, [definition.start]).length, 0)
  assert.equal(kit.detectCircuit(run, [circuit]).status, 'confirmed')
  assert.equal(kit.detectCircuit(run, [circuit, { ...circuit, id: 'another' }]).status, 'ambiguous')
  assert.equal(kit.detectCircuit(kit.parseTelemetry(course()), [circuit]).reason, 'NO_POSITION')
  assert.throws(
    () => kit.detectLaps(run, { ...circuit, splits: [{ ...shifted, kind: 'split' }] }),
    code('INCOMPATIBLE_LAYOUT'),
  )
})
test('sectors, pits, session ranking, ideal sectors and candidate minus reference', () => {
  const laps = kit.detectLaps(run, circuit)
  assert.deepEqual(
    laps.map((l) => l.reason ?? l.durationMs),
    ['PARTIAL', 400, 'PARTIAL'],
  )
  assert.deepEqual(
    kit.calculateSectors(lap).map((s) => s.durationMs),
    [200, 200],
  )
  assert.equal(kit.summariseSession(laps).fastest, laps[1])
  const pit = kit.detectLaps(run, circuit, { pitRanges: [{ startMs: 200, endMs: 300 }] })
  assert.equal(pit[1].reason, 'PIT')
  assert.equal(kit.summariseSession(pit).fastest, null)
  const other = kit.detectLaps(session(110), circuit).find((l) => l.complete)
  assert.equal(kit.createIdealLap([other, lap]).durationMs, 400)
  assert.throws(() => kit.summariseSession([other, lap]), code('SOURCE_MISMATCH'))
  assert.equal(kit.compareLaps(lap, other).finishDeltaMs, 40)
  const aligned = kit.alignLaps(lap, other)
  assert.equal(aligned.axis, 'position')
  assert.equal(aligned.points.at(-1).candidateMs, 440)
  assert.equal(kit.compareLaps(lap, other, { alignment: 'time' }).points.at(-1).deltaMs, null)
  assert.equal(kit.alignLaps(lap, other, { alignment: 'distance' }).axis, 'distance')
  assert.deepEqual(kit.detectCorners(circuit), [])
  const corner = {
    circuitId: circuit.id,
    layoutDigest: circuit.layoutDigest,
    entryM: 1,
    apexM: 8,
    exitM: 16,
    direction: 'left',
  }
  assert.ok(kit.analyseCorner(lap, corner).durationMs > 0)
})
test('distance, acceleration signs, missing values, custom series and bins', () => {
  const t = kit.parseTelemetry(
    log(
      ['120000 36 359', '120000.1 36 1', '120000.2 ? 181', '120000.3 0 100', '120001 36 0'],
      'time velocity heading',
    ),
  )
  const series = kit.calculateChannel(t, 'distanceM')
  assert.deepEqual(
    series.points.map((p) => p.value),
    [0, 1, null, 0, 0],
  )
  const g = kit.calculateChannel(t, 'lateralG').points[1].value
  assert.ok(g > 0)
  assert.equal(kit.calculateChannel(t, 'combinedG').points[1].value, g)
  assert.equal(kit.calculateChannel(t, 'longitudinalG').points[1].value, 0)
  const custom = kit.calculateChannel(t, { name: 'speed', unit: 'km/h', calculate: (s) => s.speedKmh })
  const stats = kit.summariseChannel(custom, { bins: 2 })
  assert.equal(stats.missing, 1)
  assert.equal(stats.mean, 27)
  assert.deepEqual(
    stats.histogram.map((h) => h.count),
    [1, 3],
  )
})
test('export requires a live measured lap, keeps timing evidence and gates unsupported REF encoding', () =>
  fixture(course(), async ({ path, dest }) => {
    const recording = await kit.openRecording(path, { includePosition: true })
    const laps = kit.detectLaps(recording.telemetry, circuit)
    const best = kit.summariseSession(laps).fastest
    const options = { destination: dest, media: 'log-only' }
    for (const invalid of [lap, { ...best }, structuredClone(best), Object.assign({}, best), laps[0]]) {
      await assert.rejects(kit.exportLap(invalid, options), code('INVALID_HANDLE'))
    }
    await assert.rejects(
      kit.exportReferenceLap(best, { destination: dest + '.ref', profile: 'vbox-laptimer-ref/1' }),
      code('UNSUPPORTED_FORMAT'),
    )
    assert.equal(existsSync(dest + '.ref'), false)
    const result = await kit.exportLap(best, options)
    assert.equal(result.manifest.measured.finish.elapsedMs, 500)
    assert.equal(result.manifest.requested.startMs, 100)
    assert.equal(result.verification.passed, true)
    const restored = await kit.openRecording(result.manifest.outputs[0].path, { includePosition: true })
    assert.equal(
      kit.summariseSession(kit.detectLaps(restored.telemetry, circuit)).fastest.durationMs,
      best.durationMs,
    )
    assert.equal((await kit.verifyExport(JSON.parse(JSON.stringify(result.manifest)))).passed, true)
  }))
