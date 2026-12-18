import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import {
  writeFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  renameSync,
  symlinkSync,
  appendFileSync,
} from 'node:fs'
import * as kit from 'vboxkit'
import { code, runLog, fixture, log } from './fixtures.mjs'

const range = { startMs: 1000, endMs: 3000 }
const options = (destination) => ({ destination, media: 'log-only' })
test('unchanged log copy, serialized verification, malformed records and altered bytes', () =>
  fixture(runLog(), async ({ path, dest }) => {
    const result = await kit.writeRecording(path, options(dest))
    const m = result.manifest
    assert.equal(result.verification.checks.length, 5)
    assert.equal(readFileSync(m.outputs[0].path, 'utf8'), runLog())
    assert.ok((await kit.verifyExport(JSON.parse(JSON.stringify(m)))).passed)
    for (const invalid of [
      {},
      { ...m, version: 2 },
      { ...m, outputs: [] },
      { ...m, sources: [] },
      { ...m, outputs: [{ ...m.outputs[0], path }] },
      { ...m, sources: [{ ...m.sources[0], sha256: 'bad' }] },
    ]) {
      await assert.rejects(kit.verifyExport(invalid), code('INVALID_MANIFEST'))
    }
    await assert.rejects(kit.writeRecording(path, options(dest)), code('OUTPUT_EXISTS'))
    appendFileSync(m.outputs[0].path, 'tampered')
    const failed = await kit.verifyExport(m)
    assert.equal(failed.passed, false)
    assert.equal(failed.checks[0].name, 'files')
    assert.equal(readFileSync(path, 'utf8'), runLog())
  }))
test('cut, reimport, half-open bounds, window restrictions, and mutable caller source copies', () =>
  fixture(runLog(), async ({ path, dest }) => {
    const recording = await kit.openRecording(path, { includeSource: true, includePosition: true })
    recording.telemetry.source.original.bytes.fill(0)
    const withWindow = await kit.openRecording(path, { startMs: 1500 })
    await assert.rejects(kit.trim(withWindow, range, options(dest)), code('INVALID_RANGE'))
    await assert.rejects(
      kit.trim(recording, range, { ...options(dest), encoding: 'latin1' }),
      code('INVALID_INPUT'),
    )
    await assert.rejects(kit.trim({ ...recording }, range, options(dest)), code('INVALID_HANDLE'))
    await assert.rejects(kit.trim(path, range, { destination: dest }), code('MISSING_MEDIA'))
    const result = await kit.trim(recording, range, options(dest))
    const reopened = await kit.openRecording(result.manifest.outputs[0].path)
    assert.deepEqual(
      reopened.telemetry.samples.map((s) => s.speedKmh),
      Array.from({ length: 20 }, (_, j) => 20 + j),
    )
    assert.equal(reopened.telemetry.samples[0].utcMs, recording.telemetry.samples[10].utcMs)
    assert.equal(reopened.segments.length, 0)
    assert.equal(readFileSync(path, 'utf8'), runLog())
  }))
test('a cut after midnight starts on the next UTC day', () =>
  fixture(log(['235959.90 1', '000000.00 2', '000000.10 3', '000000.20 4']), async ({ path, dest }) => {
    const m = (await kit.trim(path, { startMs: 100, endMs: 300 }, options(dest))).manifest
    assert.equal((await kit.readTelemetry(m.outputs[0].path)).summary.firstUtcMs, Date.UTC(2000, 0, 2))
  }))
test('protected source trees and symlinks cannot be destinations', () =>
  fixture(runLog(), async ({ path, dest, source, out }) => {
    symlinkSync(out, dest)
    for (const target of [join(source, 'copy'), join(dest, 'new')]) {
      await assert.rejects(kit.writeRecording(path, options(target)), code('UNSAFE_DESTINATION'))
    }
    assert.deepEqual(readdirSync(source), ['Run.vbo'])
  }))
test('abort after verification removes the private stage only', () =>
  fixture(runLog(), async ({ path, dest, out }) => {
    const ctl = new AbortController()
    await assert.rejects(
      kit.trim(path, range, {
        ...options(dest),
        signal: ctl.signal,
        onProgress: (e) => {
          if (e.phase === 'verify' && e.completed > 0) ctl.abort()
        },
      }),
      code('ABORTED'),
    )
    assert.deepEqual(readdirSync(out), [])
    assert.equal(readFileSync(path, 'utf8'), runLog())
  }))
test('an empty destination created by another writer is never replaced', () =>
  fixture(runLog(), async ({ path, dest, out }) => {
    await assert.rejects(
      kit.trim(path, range, {
        ...options(dest),
        onProgress: (e) => {
          if (e.phase === 'verify' && e.completed > 0) mkdirSync(dest)
        },
      }),
      code('OUTPUT_EXISTS'),
    )
    assert.deepEqual(readdirSync(dest), [])
    assert.deepEqual(readdirSync(out), ['export'])
    assert.equal(readFileSync(path, 'utf8'), runLog())
  }))
test('changed source invalidates a live handle and later verification', () =>
  fixture(runLog(), async ({ path, dest, out }) => {
    const rec = await kit.openRecording(path)
    const m = (await kit.writeRecording(path, options(dest))).manifest
    writeFileSync(path, runLog().replace('120000.0', '120000.1'))
    const newPath = join(out, 'changed')
    await assert.rejects(kit.trim(rec, range, options(newPath)), code('SOURCE_CHANGED'))
    assert.equal((await kit.verifyExport(m)).checks[0].name, 'sources')
    assert.equal(existsSync(newPath), false)
  }))

test('a switched destination parent cannot redirect a staged export', () =>
  fixture(runLog(), async ({ path, dest, out }) => {
    await assert.rejects(
      kit.writeRecording(path, {
        ...options(dest),
        onProgress: (e) => {
          if (e.phase === 'write' && e.completed === 0) {
            renameSync(out, out + '-old')
            mkdirSync(out)
            writeFileSync(join(out, 'sentinel'), 'untouched')
          }
        },
      }),
      code('UNSAFE_DESTINATION'),
    )
    assert.deepEqual(readdirSync(out), ['sentinel'])
    assert.equal(readFileSync(join(out, 'sentinel'), 'utf8'), 'untouched')
    assert.equal(readFileSync(path, 'utf8'), runLog())
  }))
test('source replacement during verification stops commit and preserves the new file', () =>
  fixture(runLog(), async ({ path, dest, out }) => {
    await assert.rejects(
      kit.trim(path, range, {
        ...options(dest),
        onProgress: (e) => {
          if (e.phase === 'verify' && e.completed > 0) {
            renameSync(path, path + '.previous')
            writeFileSync(path, runLog())
          }
        },
      }),
      code('SOURCE_CHANGED'),
    )
    assert.deepEqual(readdirSync(out), [])
    assert.equal(readFileSync(path, 'utf8'), runLog())
    assert.equal(readFileSync(path + '.previous', 'utf8'), runLog())
  }))
test('cancellation never deletes a replacement in the private stage', () =>
  fixture(runLog(), async ({ path, dest, out }) => {
    const ctl = new AbortController()
    let replacement
    await assert.rejects(
      kit.writeRecording(path, {
        ...options(dest),
        signal: ctl.signal,
        onProgress: (e) => {
          if (e.phase === 'write' && e.completed > 0) {
            replacement = join(out, readdirSync(out)[0], 'Run.vbo')
            renameSync(replacement, replacement + '.old')
            writeFileSync(replacement, 'other writer')
            ctl.abort()
          }
        },
      }),
      code('ABORTED'),
    )
    assert.equal(readFileSync(replacement, 'utf8'), 'other writer')
    assert.equal(existsSync(dest), false)
  }))
