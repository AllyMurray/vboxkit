import { isDeepStrictEqual as equal } from 'node:util'
import { dirname, resolve, extname } from 'node:path'
import { readdir, realpath } from 'node:fs/promises'
import { check, fail, finite, freeze, hash, progress, quant, us } from './core.js'
import { readTelemetry } from './parser.js'
import { inspectRecording } from './recording.js'
import { detectCrossings } from './laps.js'
import { digest, outside } from './storage.js'
import { decode, probe, payload, pictures } from './media.js'
import { cutLog, day, length, mapMedia, readOptions, selection, support } from './plan.js'
import type {
  CheckName,
  ExportManifest,
  FileDigest,
  IOOptions,
  RangeMs,
  VerificationCheck,
  VerificationReport,
  VideoFile,
} from './types.js'

const validHash = (s: string) => typeof s === 'string' && /^[\da-f]{64}$/.test(s)
const validPath = (s: string) => typeof s === 'string' && !s.includes('\0') && s === resolve(s)
const index = (i: number) => Number.isSafeInteger(i) && i >= 0
const interval = (r: RangeMs) =>
  finite(r.startMs) && finite(r.endMs) && r.startMs >= 0 && us(r.endMs) > us(r.startMs)
function assert(value: unknown): asserts value {
  if (!value) fail('INVALID_MANIFEST', 'Invalid export evidence')
}
function validate(m: ExportManifest) {
  // This is a consistency check, not authentication. Only reverify manifests
  // from a trusted caller because they authorise reads from absolute paths.
  const i = m.interpretation
  assert(
    m.version === 1 &&
      m.sourceType === 'file' &&
      validPath(m.destination) &&
      ['utf-8', 'latin1'].includes(i.encoding) &&
      ['unknown', 'log', 'caller'].includes(i.dateSource) &&
      (i.dateSource === 'unknown'
        ? i.firstUtcDate === null
        : typeof i.firstUtcDate === 'string' && day(Date.parse(i.firstUtcDate)) === i.firstUtcDate) &&
      (i.gapThresholdMs === null || (finite(i.gapThresholdMs) && i.gapThresholdMs > 0)),
  )
  assert(
    Array.isArray(m.segments) &&
      Array.isArray(m.sources) &&
      Array.isArray(m.outputs) &&
      m.sources.length === m.outputs.length &&
      m.sources.length === m.segments.length + 1,
  )
  assert(
    m.kind === 'reference'
      ? m.media === 'reference' && m.profile === 'vbox-laptimer-ref/1' && m.segments.length === 0
      : m.media === 'required'
        ? m.segments.length > 0
        : m.media === 'log-only' && !m.segments.length,
  )
  const seen = new Set<string>()
  if (m.kind === 'recording')
    assert(m.segments.every((s) => s.sourceIndex === s.outputIndex && s.sourceLocal.startMs === 0))
  else if (m.kind !== 'reference') assert(m.segments.every((s, j) => s.outputIndex === j + 1))
  for (const files of [m.sources, m.outputs]) {
    const indices = new Set<number>()
    for (const [n, f] of files.entries()) {
      assert(validPath(f.path) && !seen.has(f.path) && validHash(f.sha256) && index(f.bytes) && f.bytes > 0)
      seen.add(f.path)
      const ref = m.kind === 'reference' && files === m.outputs
      assert(
        files === m.outputs
          ? ref
            ? f.path === m.destination
            : dirname(f.path) === m.destination
          : outside(dirname(f.path), m.destination),
      )
      if (n === 0)
        assert(
          ref ? f.role === 'reference' && /\.ref$/i.test(f.path) : f.role === 'log' && /\.vbo$/i.test(f.path),
        )
      else {
        assert(
          f.role === 'video' &&
            index(f.fileIndex) &&
            !indices.has(f.fileIndex) &&
            /^\.(mp4|avi)$/i.test(extname(f.path)),
        )
        indices.add(f.fileIndex)
        const s = m.segments[n - 1]
        assert(
          f.fileIndex === (files === m.outputs ? s.outputIndex : s.sourceIndex) &&
            interval(s.sourceLocal) &&
            interval(s.outputLocal) &&
            s.outputLocal.startMs === 0 &&
            finite(s.elapsed.startMs) &&
            finite(s.elapsed.endMs) &&
            length(s.elapsed) === length(s.sourceLocal) &&
            length(s.elapsed) === length(s.outputLocal),
        )
        if (n > 1) assert(m.segments[n - 2].elapsed.endMs === s.elapsed.startMs)
      }
    }
  }
  if (m.kind === 'recording') {
    assert(m.profile === 'vbo-copy/1' && m.requested === null && m.actual === null)
    return
  }
  assert(
    interval(m.requested) &&
      interval(m.actual) &&
      m.actual.startMs <= m.requested.startMs &&
      m.actual.endMs >= m.requested.endMs,
  )
  if (m.kind !== 'reference') {
    assert(
      (m.kind === 'trim' || m.kind === 'lap') &&
        m.profile === 'vbo-cut/1' &&
        (m.boundary === 'expand' || (m.boundary === 'exact' && equal(m.actual, m.requested))),
    )
    const r = m.rows
    assert(
      index(r.firstIndex) &&
        index(r.lastIndex) &&
        r.firstIndex <= r.lastIndex &&
        finite(r.firstElapsedMs) &&
        finite(r.lastElapsedMs) &&
        r.firstElapsedMs >= 0 &&
        r.firstElapsedMs <= r.lastElapsedMs,
    )
    if (m.kind === 'trim' || m.segments.length)
      assert(r.firstElapsedMs >= m.actual.startMs && r.lastElapsedMs < m.actual.endMs)
    if (!m.segments.length) assert(equal(m.requested, m.actual))
    if (m.segments.length)
      assert(
        m.segments[0].elapsed.startMs === m.actual.startMs &&
          m.segments.at(-1)!.elapsed.endMs === m.actual.endMs,
      )
  }
  if (m.kind === 'lap' || m.kind === 'reference') {
    const { timing: t, start, finish, splits, lapIndex, layoutDigest } = m.measured
    assert(
      validHash(layoutDigest) &&
        index(lapIndex) &&
        start.elapsedMs === m.requested.startMs &&
        finish.elapsedMs === m.requested.endMs &&
        start.line.kind === 'start' &&
        ['start', 'finish'].includes(finish.line.kind) &&
        Array.isArray(splits) &&
        splits.every((s) => s.line.kind === 'split') &&
        finite(t.maxGapMs) &&
        t.maxGapMs > 0 &&
        finite(t.minLapMs) &&
        t.minLapMs >= 0 &&
        length(m.requested) >= t.minLapMs &&
        finite(t.directionToleranceDegrees) &&
        t.directionToleranceDegrees >= 0 &&
        t.directionToleranceDegrees <= 180 &&
        Array.isArray(t.pitRanges) &&
        t.pitRanges.every(
          (r) => interval(r) && (r.endMs <= start.elapsedMs || r.startMs >= finish.elapsedMs),
        ),
    )
    let previous = -1
    for (const h of [start, ...splits, finish]) {
      assert(
        index(h.beforeIndex) &&
          index(h.afterIndex) &&
          h.afterIndex >= h.beforeIndex &&
          finite(h.elapsedMs) &&
          h.elapsedMs > previous &&
          typeof h.interpolated === 'boolean' &&
          finite(h.line.directionDegrees) &&
          [h.line.from, h.line.to].every(
            (p) =>
              finite(p.latitude) &&
              Math.abs(p.latitude) <= 90 &&
              finite(p.longitude) &&
              Math.abs(p.longitude) <= 180,
          ),
      )
      if (m.kind === 'lap') assert(h.beforeIndex >= m.rows.firstIndex && h.afterIndex <= m.rows.lastIndex)
      previous = h.elapsedMs
    }
  }
}
async function inventory(files: readonly FileDigest[], o: IOOptions) {
  for (const f of files) {
    assert((await realpath(f.path)) === f.path)
    const d = await digest(f.path, o)
    assert(d.bytes === f.bytes && d.sha256 === f.sha256)
  }
}

export async function verifyExport(manifest: ExportManifest, o: IOOptions = {}): Promise<VerificationReport> {
  check(o)
  const m = (() => {
    try {
      const copy = structuredClone(manifest)
      validate(copy)
      return copy
    } catch {
      fail('INVALID_MANIFEST', 'Malformed export manifest')
    }
  })()
  if (m.kind === 'reference') fail('UNSUPPORTED_FORMAT', 'Reference profile awaits hardware validation')
  const checks: VerificationCheck[] = []
  let name: CheckName = 'manifest'
  function pass(next: CheckName, detail: string) {
    checks.push({ name, status: 'passed', detail })
    name = next
  }
  progress(o, 'verify', 0, m.sources.length + m.outputs.length, 'files')
  try {
    pass('sources', 'Inventory and evidence are structurally valid')
    await inventory(m.sources, o)
    pass('files', 'Source sizes and hashes match')
    assert((await readdir(m.destination)).length === m.outputs.length)
    await inventory(m.outputs, o)
    pass('timing', 'Output sizes and hashes match')
    const opts = readOptions(m.interpretation, o)
    const source = await readTelemetry(m.sources[0].path, opts)
    assert(
      source.summary.dateSource === m.interpretation.dateSource &&
        (source.summary.firstUtcMs === null ? null : day(source.summary.firstUtcMs)) ===
          m.interpretation.firstUtcDate,
    )
    const copy = m.kind === 'recording'
    const measured = m.kind === 'lap' ? m.measured : undefined
    const rows = m.kind === 'recording' ? null : selection(source, m.actual, measured)
    const retained = rows ? source.samples.slice(rows.firstIndex, rows.lastIndex + 1) : source.samples
    if (m.kind !== 'recording') {
      assert(
        equal(rows, m.rows) &&
          hash(cutLog(source, m.interpretation, rows!, m.segments)) === m.outputs[0].sha256,
      )
      if (measured) {
        for (const h of [measured.start, ...measured.splits, measured.finish])
          assert(detectCrossings(source, [h.line], measured.timing).some((c) => equal(c, h)))
      }
    } else assert(m.sources.every((f, n) => f.sha256 === m.outputs[n].sha256))
    const out = await readTelemetry(m.outputs[0].path, copy ? opts : { ...opts, utcDate: undefined })
    assert(
      out.samples.length === retained.length &&
        out.samples.every(
          (s, n) => s.utcMs === retained[n].utcMs && s.timeOfDayMs === retained[n].timeOfDayMs,
        ),
    )
    if (measured) {
      const first = retained[0]
      for (const h of [measured.start, ...measured.splits, measured.finish]) {
        const matches = detectCrossings(out, [h.line], measured.timing)
        assert(
          matches.some(
            (c) =>
              c.elapsedMs === quant(h.elapsedMs - first.elapsedMs!) &&
              c.beforeIndex === h.beforeIndex - first.index &&
              c.afterIndex === h.afterIndex - first.index,
          ),
        )
      }
    }
    pass('references', 'UTC, row boundaries and timing evidence match the source')
    if (m.media === 'required') {
      for (const [j, s] of out.samples.entries()) {
        const from = retained[j].video
        const map = m.segments.find((span) => span.sourceIndex === from?.fileIndex)
        assert(
          from &&
            map &&
            s.video &&
            map.outputIndex === s.video.fileIndex &&
            s.video.localMs === quant(from.localMs - map.sourceLocal.startMs) &&
            s.video.localMs >= 0 &&
            s.video.localMs < map.outputLocal.endMs,
        )
      }
      const sourceMedia = m.sources.slice(1) as VideoFile[]
      const outputMedia = m.outputs.slice(1) as VideoFile[]
      const wanted = m.kind === 'recording' ? null : support(source, m.requested, measured)
      const plan = await mapMedia(source, new Map(sourceMedia.map((f) => [f.fileIndex, f.path])), wanted, o)
      assert(equal(plan.maps, m.segments) && (!wanted || equal(plan.actual, m.actual)))
      const inspected = await inspectRecording(
        { logPath: m.outputs[0].path, videoCandidates: outputMedia.map((v) => v.path) },
        opts,
      )
      assert(
        inspected.segments.length === m.segments.length &&
          outputMedia.every((v) =>
            inspected.segments.some((s) => s.fileIndex === v.fileIndex && s.path === v.path),
          ),
      )
      pass('playback', 'Every video reference resolves to one output')
      for (const [j, v] of outputMedia.entries()) {
        const src = sourceMedia[j].path
        const meta = await probe(v.path, o, !copy)
        assert(meta.durationMs === m.segments[j].outputLocal.endMs)
        if (m.kind !== 'recording') {
          assert(meta.audio === (await probe(src, o)).audio)
          assert((await payload(src, o, m.segments[j].sourceLocal)) === (await payload(v.path, o)))
          assert((await pictures(src, o, m.segments[j].sourceLocal)) === (await pictures(v.path, o)))
        }
        await decode(v.path, o)
      }
      pass('playback', 'Decoded all selected media and verified video spans')
    } else {
      assert(copy || !out.samples.some((s) => s.video))
      pass('references', 'Log only, no packaged video references required')
    }
    progress(o, 'verify', m.sources.length + m.outputs.length, m.sources.length + m.outputs.length, 'files')
    return freeze({ passed: true, media: m.media, checks }) as unknown as VerificationReport
  } catch {
    check(o)
    return freeze({
      passed: false,
      checks: [{ name, status: 'failed', detail: 'Evidence missing or inconsistent' }, ...checks],
    }) as unknown as VerificationReport
  }
}
