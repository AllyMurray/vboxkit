import { fail, freeze, input, quant, us } from './core.js'
import { bound } from './recording.js'
import type {
  Alignment,
  AlignedSample,
  AlignmentIssue,
  Telemetry,
  MediaSegment,
  Sample,
  SampleQuery,
  LookupOptions,
  PlaybackQuery,
  PlaybackResult,
  Recording,
  SampleResult,
  VideoResult,
  BreakReason,
  LookupMiss,
} from './types.js'

type Span = { source: number; start: number; end: number }
export function alignTelemetry(sources: readonly Telemetry[], segments: readonly MediaSegment[]): Alignment {
  const samples: AlignedSample[] = [],
    issues: AlignmentIssue[] = []
  const matched = new Set<number>()
  const spans: Span[] = []
  sources.forEach((t, i) => {
    let current: Span | undefined,
      anchored = false
    for (const s of t.samples) {
      if (s.utcMs === null) {
        current = undefined
        continue
      }
      anchored = true
      const time = us(s.utcMs)
      if (!current || s.breakBefore || time < current.end) {
        current = { source: i, start: time, end: time }
        spans.push(current)
      } else current.end = time
    }
    if (!anchored) issues.push({ code: 'UNANCHORED_LOG', sourceIndex: i })
  })
  const ordered = spans.sort((a, b) => a.start - b.start)
  let last = 0
  segments.forEach((seg, i) => {
    const offset = us(seg.offsetMs),
      end = us(seg.offsetMs + seg.durationMs)
    if (offset < last || end <= offset) fail('INVALID_RANGE', 'Overlapping or invalid playback intervals')
    last = end
    if (seg.startUtcMs === null) {
      issues.push({ code: 'UNANCHORED_SEGMENT', segmentIndex: i })
      return
    }
    const start = us(seg.startUtcMs),
      stop = start + (end - offset)
    input(Number.isSafeInteger(stop))
    const conflicts: [number, number][] = []
    const local = ordered.filter((s) => s.start < stop && s.end >= start)
    for (let j = 0; j < local.length; j++) {
      const a = local[j]
      for (let k = j + 1; k < local.length && local[k].start <= a.end; k++) {
        const b = local[k]
        if (b.source === a.source) continue
        const from = Math.max(start, b.start),
          to = Math.min(a.end, b.end, stop - 1)
        conflicts.push([from, to])
        issues.push({
          code: 'OVERLAPPING_LOGS',
          sourceIndices: [a.source, b.source],
          segmentIndex: i,
          startUtcMs: from / 1000,
          endUtcMsInclusive: to / 1000,
        })
      }
    }
    const rows: AlignedSample[] = []
    sources.forEach((t, j) => {
      let separated = false
      for (const s of t.samples) {
        if (s.utcMs === null) {
          separated = true
          continue
        }
        const at = us(s.utcMs)
        if (at < start || at >= stop) continue
        matched.add(j)
        if (conflicts.some(([a, b]) => at >= a && at <= b)) {
          separated = true
          continue
        }
        rows.push({
          sourceIndex: j,
          segmentIndex: i,
          localMs: (at - start) / 1000,
          playbackMs: (offset + (at - start)) / 1000,
          sample: Object.isFrozen(s) ? s : structuredClone(s),
          breakBefore: separated ? 'conflict' : s.breakBefore,
        })
        separated = false
      }
    })
    for (const row of rows.sort((a, b) => a.playbackMs - b.playbackMs)) {
      const prev = samples.at(-1)
      const br =
        prev?.segmentIndex !== i && prev
          ? 'segment'
          : prev && prev.sourceIndex !== row.sourceIndex
            ? 'source'
            : prev && conflicts.some(([a, b]) => us(prev.sample.utcMs!) < a && us(row.sample.utcMs!) > b)
              ? 'conflict'
              : row.breakBefore
      samples.push({ ...row, breakBefore: br })
    }
  })
  sources.forEach((_, i) => {
    if (!matched.has(i) && spans.some((s) => s.source === i))
      issues.push({ code: 'NO_OVERLAP', sourceIndex: i })
  })
  return freeze({ samples, issues, segments: segments.map((s) => ({ ...s })) })
}
type Entry = { at: number; sample: Sample; row?: AlignedSample; br: BreakReason | null }
const cache = new WeakMap<object, Map<string, Entry[]>>()
function indexOf(data: Telemetry | Alignment, key: string) {
  const map = cache.get(data) ?? new Map<string, Entry[]>()
  if (map.has(key)) return map.get(key)!
  const list: Entry[] = []
  if ('segments' in data) {
    for (const r of data.samples)
      list.push({ at: us(r.playbackMs), sample: r.sample, row: r, br: r.breakBefore })
  } else {
    let skipped = false
    for (const s of data.samples) {
      const n =
        key === 'utc'
          ? s.utcMs
          : key === 'elapsed'
            ? s.elapsedMs
            : s.video && String(s.video.fileIndex) === key
              ? s.video.localMs
              : null
      if (n === null) {
        skipped = true
        continue
      }
      list.push({ at: us(n), sample: s, br: skipped ? 'gap' : s.breakBefore })
      skipped = false
    }
  }
  list.sort((a, b) => a.at - b.at)
  map.set(key, list)
  if (Object.isFrozen(data)) cache.set(data, map)
  return list
}
const miss = (reason: LookupMiss['reason']): LookupMiss => ({ matched: false, reason })
export function sampleAt(data: Telemetry, query: SampleQuery, o?: LookupOptions): SampleResult
export function sampleAt(data: Alignment, query: PlaybackQuery, o?: LookupOptions): PlaybackResult
export function sampleAt(
  data: Telemetry | Alignment,
  q: SampleQuery | PlaybackQuery,
  o: LookupOptions = {},
): SampleResult | PlaybackResult {
  input(
    q &&
      ['utc', 'elapsed', 'video', 'playback'].includes(q.clock) &&
      'segments' in data === (q.clock === 'playback'),
  )
  const tolerance = us(o.toleranceMs ?? 0)
  input((o.toleranceMs ?? 0) >= 0)
  if (q.clock === 'video') input(Number.isSafeInteger(q.fileIndex) && q.fileIndex >= 0)
  const target = us(
    q.clock === 'playback'
      ? q.playbackMs
      : q.clock === 'utc'
        ? q.utcMs
        : q.clock === 'elapsed'
          ? q.elapsedMs
          : q.localMs,
  )
  let seg = -1
  if ('segments' in data) {
    seg = data.segments.findIndex((s) => us(s.offsetMs) <= target && target < us(s.offsetMs + s.durationMs))
    if (seg === -1) return miss('OUT_OF_RANGE')
    const part = data.segments[seg]
    if (part.startUtcMs === null) return miss('NO_UTC')
    const utc = us(part.startUtcMs) + (target - us(part.offsetMs))
    if (
      data.issues.some(
        (x) =>
          x.code === 'OVERLAPPING_LOGS' &&
          x.segmentIndex === seg &&
          us(x.startUtcMs) <= utc &&
          utc <= us(x.endUtcMsInclusive),
      )
    )
      return miss('AMBIGUOUS_TIME')
  }
  const list = indexOf(data, q.clock === 'video' ? String(q.fileIndex) : q.clock)
  if (!list.length)
    return miss(q.clock === 'utc' ? 'NO_UTC' : q.clock === 'video' ? 'NO_VIDEO_TIMING' : 'OUT_OF_RANGE')
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (list[m].at < target) lo = m + 1
    else hi = m
  }
  const a = list[lo - 1],
    b = list[lo]
  if (b?.at !== target) {
    if (!a || !b) return miss('OUT_OF_RANGE')
    if (b.br || a.row?.segmentIndex !== b.row?.segmentIndex) return miss('GAP')
  }
  const idx = b?.at === target || b.at - target < target - a.at ? lo : lo - 1
  const hit = list[idx]
  if (hit.row && hit.row.segmentIndex !== seg) return miss('GAP')
  if (Math.abs(hit.at - target) > tolerance) return miss('OUTSIDE_TOLERANCE')
  if (list[idx + 1]?.at === hit.at || list[idx - 1]?.at === hit.at) return miss('AMBIGUOUS_TIME')
  return { matched: true, sample: hit.sample, deltaMs: (hit.at - target) / 1000, ...hit.row }
}
export function videoAt(recording: Recording, query: SampleQuery, o?: LookupOptions): VideoResult {
  bound(recording)
  const hit = sampleAt(recording.telemetry, query, o)
  if (!hit.matched) return hit
  const pos = hit.sample.video
  if (
    !pos ||
    recording.issues.some((i) => i.code === 'INVALID_VIDEO_TIMING' && i.fileIndex === pos.fileIndex)
  )
    return miss('NO_VIDEO_TIMING')
  const seg = recording.segments.find((s) => s.fileIndex === pos.fileIndex)
  if (!seg?.path)
    return {
      matched: false,
      reason: seg?.status === 'ambiguous' ? 'AMBIGUOUS_VIDEO' : 'MISSING_VIDEO',
      fileIndex: pos.fileIndex,
    }
  return { ...hit, position: { ...pos, localMs: quant(pos.localMs), path: seg.path } }
}
