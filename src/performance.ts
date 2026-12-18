import { compatible, distance, heading, lengths, mix, projection, state, usable, wrap } from './laps.js'
import { fail, finite, freeze, input, quant, range } from './core.js'
import type {
  AnalysisSample,
  ChannelCalculation,
  ChannelSeries,
  ChannelSummary,
  ComparisonOptions,
  CompleteLap,
  Corner,
  CornerAnalysis,
  LapAlignment,
  LapComparison,
  LapPoint,
  Position,
  RangeMs,
  SampleBracket,
  Session,
} from './types.js'

const lerp = (a: number, b: number, f: number) => a + (b - a) * f
const speed = (a: number | null, b: number | null, f: number) =>
  a === null || b === null ? null : lerp(a, b, f)
type FixPoint = { ms: number; p: Position; kmh: number | null; bracket: SampleBracket }
type Row = FixPoint & { x: number; gap: boolean }

function points(lap: CompleteLap) {
  const { data } = state(lap)
  input(lap.complete)
  const result: FixPoint[] = []
  let prev: AnalysisSample | undefined
  for (const s of data) {
    if (!usable(s)) continue
    if (prev && usable(prev)) {
      for (const ms of [lap.startMs, lap.endMs]) {
        if (ms <= prev.elapsedMs || ms >= s.elapsedMs) continue
        const f = (ms - prev.elapsedMs) / (s.elapsedMs - prev.elapsedMs)
        result.push({
          ms: quant(ms - lap.startMs),
          p: mix(prev.position, s.position, f),
          kmh: speed(prev.speedKmh, s.speedKmh, f),
          bracket: { beforeIndex: prev.index, afterIndex: s.index },
        })
      }
    }
    if (s.elapsedMs >= lap.startMs && s.elapsedMs <= lap.endMs)
      result.push({
        ms: quant(s.elapsedMs - lap.startMs),
        p: s.position,
        kmh: s.speedKmh,
        bracket: { beforeIndex: s.index, afterIndex: s.index },
      })
    if (s.elapsedMs >= lap.endMs) break
    prev = s
  }
  return result
}

// Project onto local route segments, rejecting close competing sections.
// The monotone search window also keeps long traces from quadratic work.
function trace(lap: CompleteLap, axis: LapAlignment['axis'], maxGap: number): Row[] {
  const pts = points(lap),
    out: Row[] = []
  const { route, lengthM } = state(lap).track
  const arc = lengths(route)
  let travelled = 0,
    lastX = 0,
    left = 0,
    broken = false
  for (const [i, p] of pts.entries()) {
    const prev = pts[i - 1]
    const step = prev ? distance(prev.p, p.p) : 0
    travelled += step
    if (prev && p.ms - prev.ms > maxGap) broken = true
    let x = axis === 'time' ? p.ms : travelled
    if (axis === 'position') {
      if (!i) x = 0
      else if (i === pts.length - 1) x = lengthM
      else {
        const maxAdvance = Math.max(80, step * 3 + (p.ms - out.at(-1)!.ms) * 0.2)
        while (left < arc.length - 2 && arc[left + 1] < lastX - 8) left++
        const possible: { error: number; x: number }[] = []
        for (let j = left; j < route.length - 1 && arc[j] <= lastX + maxAdvance; j++) {
          const q = projection(p.p, route[j], route[j + 1])
          const pos = lerp(arc[j], arc[j + 1], q.fraction)
          if (q.error > 30 || pos < lastX - 1 || pos > lastX + maxAdvance) continue
          if (step > 0.5 && Math.abs(wrap(heading(route[j], route[j + 1]) - heading(prev.p, p.p))) > 85)
            continue
          possible.push({ error: q.error, x: pos })
        }
        possible.sort((a, b) => a.error - b.error)
        const best = possible[0]
        if (!best || possible.some((p) => p.error < best.error + 2 && Math.abs(p.x - best.x) > 20)) {
          broken = true
          continue
        }
        x = best.x
      }
    }
    if (out.length && x <= lastX) {
      broken = true
      continue
    }
    out.push({ ...p, x, gap: broken })
    lastX = x
    broken = false
  }
  return out
}
function at(rows: Row[], x: number) {
  let low = 0,
    high = rows.length
  while (low < high) {
    const m = (low + high) >>> 1
    if (rows[m].x < x) low = m + 1
    else high = m
  }
  const a = rows[low - 1],
    b = rows[low]
  if (b?.x === x) return b
  if (!a || !b || b.gap) return null
  const f = (x - a.x) / (b.x - a.x)
  return {
    ms: quant(lerp(a.ms, b.ms, f)),
    kmh: speed(a.kmh, b.kmh, f),
    gap: false,
    bracket: { beforeIndex: a.bracket.beforeIndex, afterIndex: b.bracket.afterIndex },
  }
}
function pairs(a: CompleteLap, b: CompleteLap, o: ComparisonOptions) {
  compatible(a, b)
  const axis = o.alignment ?? 'position',
    max = o.maxGapMs ?? Math.min(state(a).options.maxGapMs, state(b).options.maxGapMs)
  input(['position', 'distance', 'time'].includes(axis) && finite(max) && max > 0)
  const left = trace(a, axis, max),
    right = trace(b, axis, max)
  const xs = Array.from(new Set([...left.map((p) => p.x), ...right.map((p) => p.x)])).sort((a, b) => a - b)
  let gap = false
  const rows = xs.map((x) => {
    const l = at(left, x),
      r = at(right, x)
    const point: LapPoint = {
      x,
      breakBefore: gap || l?.gap || r?.gap || !l || !r ? 'gap' : null,
      ...(l ? { referenceMs: l.ms, referenceFixes: l.bracket } : { referenceMs: null, referenceFixes: null }),
      ...(r ? { candidateMs: r.ms, candidateFixes: r.bracket } : { candidateMs: null, candidateFixes: null }),
    }
    gap = !l || !r
    return {
      point,
      deltaMs: axis !== 'time' && l && r ? quant(r.ms - l.ms) : null,
      speedDeltaKmh: finite(l?.kmh) && finite(r?.kmh) ? r.kmh - l.kmh : null,
    }
  })
  return { rows, axis }
}
export function alignLaps(
  reference: CompleteLap,
  candidate: CompleteLap,
  o: ComparisonOptions = {},
): LapAlignment {
  const { axis, rows } = pairs(reference, candidate, o)
  return freeze({ reference, candidate, axis, points: rows.map((r) => r.point) })
}
export function compareLaps(
  reference: CompleteLap,
  candidate: CompleteLap,
  o: ComparisonOptions = {},
): LapComparison {
  const { axis, rows } = pairs(reference, candidate, o)
  return freeze({
    reference,
    candidate,
    axis,
    finishDeltaMs: quant(candidate.durationMs - reference.durationMs),
    points: rows.map(({ point, ...rest }) => ({ ...point, ...rest })),
  })
}
export function analyseCorner(lap: CompleteLap, corner: Corner): CornerAnalysis {
  const st = state(lap)
  if (corner.layoutDigest !== lap.layoutDigest || corner.circuitId !== lap.circuitId)
    fail('INCOMPATIBLE_LAYOUT', 'Mismatched corner')
  input(
    corner.entryM >= 0 &&
      corner.entryM < corner.apexM &&
      corner.apexM < corner.exitM &&
      corner.exitM <= st.track.lengthM,
  )
  const rows = trace(lap, 'position', st.options.maxGapMs)
  const start = at(rows, corner.entryM),
    apex = at(rows, corner.apexM),
    end = at(rows, corner.exitM)
  const inner = rows.filter((r) => r.x > corner.entryM && r.x <= corner.exitM)
  const values = [start?.kmh, end?.kmh, ...inner.map((r) => r.kmh)].filter(finite)
  const complete = !!start && !!end && !inner.some((r) => r.gap)
  return {
    entryKmh: start?.kmh ?? null,
    apexKmh: apex?.kmh ?? null,
    exitKmh: end?.kmh ?? null,
    minimumKmh: complete && values.length ? values.reduce((m, n) => Math.min(m, n)) : null,
    durationMs: complete ? quant(end.ms - start.ms) : null,
  }
}
export function calculateChannel(s: Session, calc: ChannelCalculation): ChannelSeries {
  const custom = typeof calc === 'object'
  input(
    custom
      ? !!calc && typeof calc.calculate === 'function' && !!calc.name
      : ['distanceM', 'lateralG', 'longitudinalG', 'combinedG'].includes(calc),
  )
  let d = 0
  const points = s.samples.map((v, i) => {
    const p = s.samples[i - 1]
    let value: number | null = null
    const dt = p && p.elapsedMs !== null && v.elapsedMs !== null ? (v.elapsedMs - p.elapsedMs) / 1000 : 0
    const broken = v.breakBefore || dt <= 0 || !p || p.speedKmh === null || v.speedKmh === null
    if (custom) value = calc.calculate(v)
    else if (broken) {
      d = 0
      if (calc === 'distanceM' && v.speedKmh !== null && v.elapsedMs !== null) value = 0
    } else {
      const avg = (v.speedKmh! + p.speedKmh!) / 7.2
      const long = (v.speedKmh! - p.speedKmh!) / 3.6 / dt / 9.80665
      const turn =
        v.headingDegrees === null || p.headingDegrees === null
          ? null
          : wrap(v.headingDegrees - p.headingDegrees)
      const lat = turn === null || Math.abs(turn) === 180 ? null : (avg * turn * Math.PI) / 180 / dt / 9.80665
      d += avg * dt
      value =
        calc === 'distanceM'
          ? d
          : calc === 'longitudinalG'
            ? long
            : calc === 'lateralG'
              ? lat
              : lat === null
                ? null
                : Math.hypot(long, lat)
    }
    input(value === null || finite(value), 'Calculated reading must be finite or null')
    return {
      sampleIndex: v.index,
      elapsedMs: v.elapsedMs,
      breakBefore: v.breakBefore ?? (!custom && i && broken ? ('invalid' as const) : null),
      value,
    }
  })
  return freeze({
    name: custom ? calc.name : calc,
    unit: custom ? calc.unit : calc === 'distanceM' ? 'm' : 'g',
    points,
  })
}
export function summariseChannel(
  series: ChannelSeries,
  o: { readonly range?: RangeMs; readonly bins?: number } = {},
): ChannelSummary {
  const r = o.range
  if (r) range(r)
  const bins = o.bins ?? 10
  input(Number.isSafeInteger(bins) && bins > 0 && bins <= 1000000)
  const values: number[] = []
  let missing = 0,
    min = Infinity,
    max = -Infinity,
    mean = 0
  for (const p of series.points) {
    if (r && (p.elapsedMs === null || p.elapsedMs < r.startMs || p.elapsedMs >= r.endMs)) continue
    if (p.value === null) {
      missing++
      continue
    }
    input(finite(p.value))
    values.push(p.value)
    min = Math.min(min, p.value)
    max = Math.max(max, p.value)
    mean += (p.value - mean) / values.length
  }
  if (!values.length) return { count: 0, missing, min: null, max: null, mean: null, histogram: [] }
  const count = min === max ? 1 : bins,
    width = (max - min) / count
  const histogram = Array.from({ length: count }, (_, i) => ({
    lower: min + width * i,
    upper: i === count - 1 ? max : min + width * (i + 1),
    count: 0,
  }))
  for (const v of values) histogram[width ? Math.min(count - 1, Math.floor((v - min) / width)) : 0].count++
  return { count: values.length, missing, min, max, mean, histogram }
}
