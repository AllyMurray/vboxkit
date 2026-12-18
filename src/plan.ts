import { fail, quant, us } from './core.js'
import { probe, keys } from './media.js'
import type {
  IOOptions,
  LapEvidence,
  LogInterpretation,
  RangeMs,
  RowEvidence,
  Sample,
  SegmentMap,
  Telemetry,
} from './types.js'

export const length = (r: RangeMs) => quant(r.endMs - r.startMs)
export const day = (utc: number) => new Date(utc).toISOString().slice(0, 10)
export function original(t: Telemetry) {
  const source = t.source?.original
  if (source?.kind !== 'bytes') fail('INVALID_INPUT', 'A full file snapshot is required')
  return Buffer.from(source.bytes)
}
export function readOptions(i: LogInterpretation, o: IOOptions) {
  return {
    encoding: i.encoding,
    utcDate: i.dateSource === 'caller' ? i.firstUtcDate! : undefined,
    gapThresholdMs: i.gapThresholdMs ?? undefined,
    includeSource: true,
    includePosition: true,
    signal: o.signal,
  } as const
}
export function selection(t: Telemetry, actual: RangeMs, measured?: LapEvidence): RowEvidence {
  const first = t.samples.find((s) => s.elapsedMs !== null && s.elapsedMs >= actual.startMs)
  const last = t.samples.findLast((s) => s.elapsedMs !== null && s.elapsedMs < actual.endMs)
  if (!first || !last || last.index < first.index) fail('INVALID_RANGE', 'No usable rows within cut')
  const a = measured ? Math.min(first.index, measured.start.beforeIndex) : first.index
  const b = measured ? Math.max(last.index, measured.finish.afterIndex) : last.index
  return {
    firstIndex: a,
    lastIndex: b,
    firstElapsedMs: t.samples[a].elapsedMs!,
    lastElapsedMs: t.samples[b].elapsedMs!,
  }
}
export function support(t: Telemetry, requested: RangeMs, m?: LapEvidence) {
  if (!m) return requested
  return {
    startMs: Math.min(requested.startMs, t.samples[m.start.beforeIndex].elapsedMs!),
    endMs: Math.max(requested.endMs, quant(t.samples[m.finish.afterIndex].elapsedMs! + 0.001)),
  }
}
export async function mapMedia(
  t: Telemetry,
  files: Map<number, string>,
  wanted: RangeMs | null,
  o: IOOptions,
) {
  const groups = new Map<number, Sample[]>()
  let current: number | undefined
  for (const s of t.samples) {
    if (!s.video || s.elapsedMs === null) {
      if (!wanted || s.elapsedMs === null || (s.elapsedMs >= wanted.startMs && s.elapsedMs < wanted.endMs))
        fail('MISSING_MEDIA', 'Unresolved video reference')
      continue
    }
    const index = s.video.fileIndex
    if (!groups.has(index)) groups.set(index, [])
    else if (current !== index) fail('UNSUPPORTED_CUT', 'Repeated segment identifier')
    groups.get(index)!.push(s)
    current = index
  }
  const maps: SegmentMap[] = []
  for (const [index, samples] of groups) {
    // avitime is quantised to video frames. Use a robust offset from the
    // referenced rows in this segment. Never assume the log and MP4 start together.
    const offsets = samples.map((s) => quant(s.elapsedMs! - s.video!.localMs)).sort((a, b) => a - b)
    const anchor = offsets[Math.floor(offsets.length / 2)]
    if (
      wanted &&
      (anchor >= wanted.endMs || (samples.at(-1)!.elapsedMs! < wanted.startMs && !files.has(index)))
    )
      continue
    const path = files.get(index)
    if (!path) fail('MISSING_MEDIA', 'No unique matching media for selection')
    const { durationMs, frameMs } = await probe(path, o)
    const end = quant(anchor + durationMs)
    if (wanted && end <= wanted.startMs) continue
    let startMs = 0,
      endMs = durationMs
    if (wanted) {
      await probe(path, o, true)
      const boundaries = await keys(path, o)
      boundaries.push(durationMs)
      startMs = boundaries.findLast((k) => us(anchor + k) <= us(Math.max(wanted.startMs, anchor)))!
      endMs = boundaries.find((k) => us(anchor + k) >= us(Math.min(wanted.endMs, end)))!
    }
    const elapsed = { startMs: quant(anchor + startMs), endMs: quant(anchor + endMs) }
    // A recorder can leave trailing log rows beyond the physical end of
    // its video. Reject them if selected, without invalidating an earlier cut.
    let previous = -1
    for (const s of samples) {
      if (wanted && (s.elapsedMs! < elapsed.startMs || s.elapsedMs! >= elapsed.endMs)) continue
      const local = s.video!.localMs
      if (
        local >= durationMs ||
        local < previous ||
        Math.abs(quant(s.elapsedMs! - local) - anchor) > Math.max(1, frameMs)
      )
        fail('UNSUPPORTED_CUT', 'Video clock is inconsistent with selected log timing')
      previous = local
    }
    if (maps.length && elapsed.startMs !== maps.at(-1)!.elapsed.endMs)
      fail('UNSUPPORTED_CUT', 'Video spans overlap or contain a gap')
    maps.push({
      sourceIndex: index,
      outputIndex: wanted ? maps.length + 1 : index,
      sourceLocal: { startMs, endMs },
      elapsed,
      outputLocal: { startMs: 0, endMs: quant(endMs - startMs) },
    })
  }
  if (!maps.length) fail('MISSING_MEDIA', 'No media coverage')
  const actual = { startMs: maps[0].elapsed.startMs, endMs: maps.at(-1)!.elapsed.endMs }
  if (wanted && (actual.startMs > wanted.startMs || actual.endMs < wanted.endMs || actual.startMs < 0))
    fail('UNSUPPORTED_CUT', 'No enclosing media range')
  return { maps, actual }
}
export function cutLog(t: Telemetry, i: LogInterpretation, rows: RowEvidence, maps: readonly SegmentMap[]) {
  const raw = original(t)
  const text = raw.toString(i.encoding)
  if (!Buffer.from(text, i.encoding).equals(raw)) fail('UNSUPPORTED_CUT', 'Lossy source encoding')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const sections = t.source!.sections
  if (
    sections.at(-1)?.name.trim().toLowerCase() !== 'data' ||
    sections.some((s) => /timing|sync|trigger|event/i.test(s.name) && s.name.toLowerCase() !== 'laptiming')
  )
    fail('UNSUPPORTED_CUT', 'Unsupported timing or trailing section')
  const originalLines = text.split(/\r\n|\r|\n/)
  const lines = originalLines.slice(0, sections.at(-1)!.line - 1)
  const head: string[] = []
  let avi = false
  const hasAvi = sections.some((s) => s.name.trim().toLowerCase() === 'avi')
  for (const line of lines) {
    if (maps.length && !hasAvi && /^\s*\[column names\]\s*$/i.test(line))
      head.push('[AVI]', 'Clip_', 'mp4', '')
    if (/^\s*\[/.test(line)) {
      avi = /^\s*\[avi\]\s*$/i.test(line)
      if (avi && maps.length) head.push('[AVI]', 'Clip_', 'mp4', '')
    }
    if (!avi) head.push(line)
  }
  const first = t.samples[rows.firstIndex]
  let header = head.join(eol)
  if (first.utcMs !== null) {
    const date = 'File created on ' + day(first.utcMs).split('-').reverse().join('/')
    const re = /file created on\s+\d{1,2}\/\d{1,2}\/\d{4}/i
    header = re.test(header) ? header.replace(re, date) : date + eol + header
  }
  const channels = t.summary.channels.map((c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, ''))
  const indices = channels.flatMap((c, j) => (c === 'avifileindex' ? [j] : []))
  const offsets = channels.flatMap((c, j) => (['avitime', 'avisynctime'].includes(c) ? [j] : []))
  if (indices.length > 1 || offsets.length > 1) fail('UNSUPPORTED_CUT', 'Ambiguous video columns')
  const byIndex = new Map(maps.map((m) => [m.sourceIndex, m]))
  const out = [header, '[data]']
  const used = new Set<number>()
  for (const s of t.samples.slice(rows.firstIndex, rows.lastIndex + 1)) {
    const fields = [...s.sourceRow!.fields]
    if (maps.length) {
      const v = s.video
      const m = v && byIndex.get(v.fileIndex)
      if (
        !m ||
        !v ||
        s.elapsedMs === null ||
        s.elapsedMs < m.elapsed.startMs ||
        s.elapsedMs >= m.elapsed.endMs ||
        v.localMs < m.sourceLocal.startMs ||
        v.localMs >= m.sourceLocal.endMs
      )
        fail('UNSUPPORTED_CUT', 'A retained sample lies outside its video')
      fields[indices[0]] = String(m.outputIndex).padStart(4, '0')
      const rebased = quant(v.localMs - m.sourceLocal.startMs)
      fields[offsets[0]] = Number.isInteger(rebased) ? String(rebased).padStart(9, '0') : String(rebased)
      used.add(m.sourceIndex)
    } else {
      for (const index of indices) fields[index] = '0'
      for (const index of offsets) fields[index] = '-1'
    }
    if (s.index !== rows.firstIndex && s.breakBefore === 'gap') {
      const previous = t.samples[s.index - 1].sourceRow!
      out.push(
        ...originalLines
          .slice(previous.line, s.sourceRow!.line - 1)
          .filter((l) => /^\s*#\s*(?:break|gap)\s*$/i.test(l)),
      )
    }
    out.push(fields.join(' '))
  }
  if (used.size !== maps.length) fail('UNSUPPORTED_CUT', 'Unreferenced media segment')
  return Buffer.from(out.join(eol) + eol, i.encoding)
}
