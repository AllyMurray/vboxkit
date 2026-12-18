import { randomUUID } from 'node:crypto'
import { fail, finite, freeze, hash, input, quant, range } from './core.js'
import { owners, type Bound } from './recording.js'
import type {
  AnalysisSample,
  Circuit,
  CircuitMatch,
  CompleteLap,
  Corner,
  Crossing,
  IdealLap,
  Lap,
  LayoutDefinition,
  RangeMs,
  Position,
  RecordedLap,
  RecordedSessionSummary,
  RecordingTelemetry,
  ResolvedTiming,
  Sector,
  Session,
  SessionSummary,
  TimingLine,
  TimingOptions,
} from './types.js'

// Local tangent plane for short track segments. Bearings are clockwise from north.
const rad = Math.PI / 180
export const wrap = (d: number) => (((d % 360) + 540) % 360) - 180
export function vector(a: Position, b: Position) {
  return {
    x: wrap(b.longitude - a.longitude) * Math.cos(((a.latitude + b.latitude) * rad) / 2) * 111195,
    y: (b.latitude - a.latitude) * 111195,
  }
}
export function distance(a: Position, b: Position) {
  const { x, y } = vector(a, b)
  return Math.hypot(x, y)
}
export function heading(a: Position, b: Position) {
  const { x, y } = vector(a, b)
  return Math.atan2(x, y) / rad
}
export function mix(a: Position, b: Position, t: number): Position {
  return {
    latitude: a.latitude + (b.latitude - a.latitude) * t,
    longitude: wrap(a.longitude + wrap(b.longitude - a.longitude) * t),
  }
}
function valid(p: Position | null): p is Position {
  return (
    !!p &&
    finite(p.latitude) &&
    finite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180
  )
}
export type Fix = AnalysisSample & { elapsedMs: number; position: Position }
export function usable(s: AnalysisSample): s is Fix {
  return (
    finite(s.elapsedMs) &&
    valid(s.position) &&
    s.gpsQuality.valid !== false &&
    !('satellites' in s && s.satellites === 0)
  )
}
function lineKey(l: TimingLine) {
  return [l.kind, l.from.latitude, l.from.longitude, l.to.latitude, l.to.longitude, l.directionDegrees]
}
function digest(c: Omit<Circuit, 'layoutDigest'>) {
  return hash(
    JSON.stringify([
      c.route.map((p) => [p.latitude, p.longitude]),
      lineKey(c.start),
      c.splits.map(lineKey),
      c.finish && lineKey(c.finish),
    ]),
  )
}
function validateLine(l: TimingLine, kind?: string) {
  input(l && valid(l.from) && valid(l.to) && distance(l.from, l.to) > 0, 'Invalid gate endpoints')
  if (kind) input(l.kind === kind && finite(l.directionDegrees), 'Expected a directed ' + kind + ' line')
  if (l.directionDegrees !== undefined)
    input(finite(l.directionDegrees) && l.directionDegrees >= 0 && l.directionDegrees < 360)
}
function checkCircuit(c: Circuit) {
  validateLine(c.start, 'start')
  for (const l of c.splits) validateLine(l, 'split')
  if (c.finish) validateLine(c.finish, 'finish')
  if (
    c.route.length < 2 ||
    !c.route.every(valid) ||
    c.layoutDigest !== digest(c) ||
    Math.abs(lengths(c.route).at(-1)! - c.lengthM) > 1e-6
  )
    fail('INCOMPATIBLE_LAYOUT', 'Layout changed')
}
function timing(o: TimingOptions): ResolvedTiming {
  const a = {
    directionToleranceDegrees: o.directionToleranceDegrees ?? 45,
    minLapMs: o.minLapMs ?? 0,
    maxGapMs: o.maxGapMs ?? 250,
    pitRanges: (o.pitRanges ?? []).map((r) => ({ ...r })),
  }
  input(
    finite(a.maxGapMs) &&
      a.maxGapMs > 0 &&
      finite(a.directionToleranceDegrees) &&
      a.directionToleranceDegrees >= 0 &&
      a.directionToleranceDegrees <= 180 &&
      finite(a.minLapMs) &&
      a.minLapMs >= 0,
  )
  a.pitRanges.forEach(range)
  return freeze(a)
}
const cross = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.y - a.y * b.x
export function detectCrossings(
  session: Session,
  lines: readonly TimingLine[],
  o: TimingOptions = {},
): readonly Crossing[] {
  const t = timing(o)
  const hits: Crossing[] = []
  for (const raw of lines) {
    validateLine(raw)
    const line = structuredClone(raw)
    const axis = vector(line.from, line.to)
    const size = axis.x ** 2 + axis.y ** 2
    let a: Fix | undefined, on: Fix | undefined, last: Fix | undefined
    let side = 0
    for (const b of session.samples) {
      if (!usable(b)) {
        a = on = last = undefined
        continue
      }
      if (
        b.breakBefore ||
        (last && (b.elapsedMs <= last.elapsedMs || b.elapsedMs - last.elapsedMs > t.maxGapMs))
      )
        a = on = undefined
      last = b
      const q = vector(line.from, b.position)
      const sign = cross(axis, q)
      if (Math.abs(sign) < 1e-7) {
        on ??= b
        continue
      }
      if (a && side * sign < 0 && b.elapsedMs - a.elapsedMs <= t.maxGapMs) {
        const f = side / (side - sign)
        const hit = on?.position ?? mix(a.position, b.position, f)
        const p = vector(line.from, hit)
        const along = (axis.x * p.x + axis.y * p.y) / size
        const directed =
          line.directionDegrees === undefined ||
          Math.abs(wrap(heading(a.position, b.position) - line.directionDegrees)) <=
            t.directionToleranceDegrees
        if (along >= -1e-9 && along <= 1 + 1e-9 && directed) {
          const elapsedMs = quant(on?.elapsedMs ?? a.elapsedMs + f * (b.elapsedMs - a.elapsedMs))
          hits.push({ line, elapsedMs, beforeIndex: a.index, afterIndex: b.index, interpolated: !on })
        }
      }
      a = b
      side = sign
      on = undefined
    }
  }
  return freeze(hits.sort((a, b) => a.elapsedMs - b.elapsedMs))
}
export function lengths(points: readonly Position[]) {
  const out = [0]
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + distance(points[i - 1], points[i]))
  return out
}
export function createCircuit(session: Session, layout: LayoutDefinition): Circuit {
  input(layout.id && layout.name)
  validateLine(layout.start, 'start')
  if (layout.finish) validateLine(layout.finish, 'finish')
  for (const l of layout.splits ?? []) validateLine(l, 'split')
  const requested = layout.referenceLap
  if (requested) range(requested)
  const lines = [layout.start, ...(layout.splits ?? []), ...(layout.finish ? [layout.finish] : [])]
  const hits = detectCrossings(session, lines).filter(
    (h) => !requested || (h.elapsedMs >= requested.startMs && h.elapsedMs <= requested.endMs),
  )
  const traversals: RangeMs[] = []
  const expected = [layout.start, ...(layout.splits ?? []), layout.finish ?? layout.start]
  for (let i = 0; i <= hits.length - expected.length; i++) {
    if (
      expected.every(
        (l, j) =>
          JSON.stringify(lineKey(l)) === JSON.stringify(lineKey(hits[i + j].line)) &&
          (!j || hits[i + j].elapsedMs > hits[i + j - 1].elapsedMs),
      )
    )
      traversals.push({ startMs: hits[i].elapsedMs, endMs: hits[i + expected.length - 1].elapsedMs })
  }
  if (!traversals.length) fail('INSUFFICIENT_DATA', 'A complete directed traversal is required')
  if (traversals.length !== 1) fail('INVALID_INPUT', 'Specify a single reference lap')
  const interval = traversals[0]
  const route: Position[] = []
  let previous: Fix | undefined
  for (const s of session.samples) {
    if (!usable(s)) {
      if (s.elapsedMs !== null && s.elapsedMs >= interval.startMs && s.elapsedMs <= interval.endMs)
        fail('INSUFFICIENT_DATA', 'Missing reference fix')
      previous = undefined
      continue
    }
    if (
      previous &&
      s.elapsedMs > interval.startMs &&
      previous.elapsedMs < interval.endMs &&
      (s.breakBefore || s.elapsedMs - previous.elapsedMs > 250)
    )
      fail('INSUFFICIENT_DATA', 'Gap in reference route')
    if (previous && !s.breakBefore && s.elapsedMs > previous.elapsedMs) {
      for (const time of [interval.startMs, interval.endMs])
        if (time > previous.elapsedMs && time < s.elapsedMs)
          route.push(
            mix(
              previous.position,
              s.position,
              (time - previous.elapsedMs) / (s.elapsedMs - previous.elapsedMs),
            ),
          )
    }
    if (s.elapsedMs >= interval.startMs && s.elapsedMs <= interval.endMs) {
      if (route.length && (!previous || s.breakBefore || s.elapsedMs <= previous.elapsedMs))
        fail('INSUFFICIENT_DATA', 'Discontinuous reference route')
      if (!route.length || distance(route.at(-1)!, s.position) > 0.001) route.push({ ...s.position })
    }
    previous = s
  }
  if (route.length < 2) fail('INSUFFICIENT_DATA', 'Too few positions for a route')
  const shape = {
    id: layout.id,
    name: layout.name,
    start: structuredClone(layout.start),
    finish: structuredClone(layout.finish ?? null),
    splits: structuredClone(layout.splits ?? []),
    route,
    lengthM: lengths(route).at(-1)!,
  }
  return freeze({ ...shape, layoutDigest: digest(shape) })
}
export function projection(p: Position, a: Position, b: Position) {
  const d = vector(a, b),
    v = vector(a, p)
  const k = Math.min(1, Math.max(0, (v.x * d.x + v.y * d.y) / (d.x * d.x + d.y * d.y || 1)))
  return { fraction: k, error: Math.hypot(v.x - d.x * k, v.y - d.y * k) }
}
export function detectCircuit(session: Session, catalogue: readonly Circuit[]): CircuitMatch {
  const fixes = session.samples.filter(usable)
  if (!fixes.length) return { status: 'unknown', reason: 'NO_POSITION' }
  const candidates = catalogue.filter((c) => {
    checkCircuit(c)
    if (!detectCrossings(session, [c.start]).length) return false
    let count = 0,
      hits = 0
    for (let i = 0; i < fixes.length; i += Math.ceil(fixes.length / 128)) {
      count++
      const p = fixes[i].position
      if (c.route.some((b, j) => j > 0 && projection(p, c.route[j - 1], b).error <= 30)) hits++
    }
    return count >= 3 && hits / count >= 0.75
  })
  if (!candidates.length) return { status: 'unknown', reason: 'NO_MATCH' }
  return candidates.length === 1
    ? { status: 'confirmed', circuit: candidates[0] }
    : { status: 'ambiguous', candidates }
}
export function detectCorners(c: Circuit): readonly Corner[] {
  checkCircuit(c)
  const points = c.route,
    arc = lengths(points),
    corners: Corner[] = []
  let left = 0,
    right = 1
  for (let i = 1; i < points.length - 1; i++) {
    while (left + 1 < i && arc[i] - arc[left + 1] >= 12) left++
    right = Math.max(i + 1, right)
    while (right + 1 < arc.length && arc[right] - arc[i] < 12) right++
    const turn = wrap(heading(points[i], points[right]) - heading(points[left], points[i]))
    if (Math.abs(turn) < 15) continue
    const direction = turn > 0 ? 'right' : 'left'
    const last = corners.at(-1)
    if (last && last.direction === direction && last.exitM >= arc[i]) {
      corners[corners.length - 1] = { ...last, exitM: arc[right], apexM: (last.entryM + arc[right]) / 2 }
    } else
      corners.push({
        circuitId: c.id,
        layoutDigest: c.layoutDigest,
        entryM: arc[left],
        apexM: arc[i],
        exitM: arc[right],
        direction,
      })
  }
  return freeze(corners)
}
interface LapState {
  data: readonly AnalysisSample[]
  session: Session
  source?: Bound
  track: Circuit
  options: ResolvedTiming
  splits: readonly (Crossing | undefined)[]
}
const states = new WeakMap<Lap, LapState>()
export function state(l: Lap) {
  return states.get(l) ?? fail('INVALID_HANDLE', 'Expected an issued measured lap')
}
export function compatible(a: Lap, b: Lap) {
  state(a)
  state(b)
  if (a.layoutDigest !== b.layoutDigest || a.circuitId !== b.circuitId)
    fail('INCOMPATIBLE_LAYOUT', 'Different routes or timing lines')
}
export function detectLaps(s: RecordingTelemetry, c: Circuit, o?: TimingOptions): readonly RecordedLap[]
export function detectLaps(s: Session, c: Circuit, o?: TimingOptions): readonly Lap[]
export function detectLaps(s: Session, c: Circuit, o: TimingOptions = {}): readonly Lap[] {
  checkCircuit(c)
  const source = owners.get(s)
  const data = source ? s.samples : freeze(structuredClone(s.samples))
  const options = timing(o),
    track = freeze(structuredClone(c))
  const { start, finish, splits } = track
  const lines = [start, ...splits, ...(finish ? [finish] : [])]
  const hits = detectCrossings({ samples: data, gates: s.gates }, lines, options)
  const timed = data.filter((p): p is AnalysisSample & { elapsedMs: number } => finite(p.elapsedMs))
  if (!hits.length || !timed.length) return []
  const laps: Lap[] = []
  const sessionId = source?.recording.telemetry.sessionId ?? randomUUID()
  let beginning = timed[0].elapsedMs
  let events: Crossing[] = []
  function push(end: number, closed: boolean) {
    if (end <= beginning) return
    const full = closed && events[0]?.line.kind === 'start'
    const mid = events.filter((h) => h.line.kind === 'split')
    const found = splits.map((l) =>
      mid.find((e) => e.line === l || JSON.stringify(lineKey(e.line)) === JSON.stringify(lineKey(l))),
    )
    const ordered =
      mid.length === splits.length &&
      found.every((e, i) => e === mid[i]) &&
      events.every((e, i) => !i || events[i - 1].elapsedMs < e.elapsedMs)
    const pit = options.pitRanges.some((r) => r.startMs < end && r.endMs > beginning)
    const broken =
      full &&
      timed.some(
        (row, i) =>
          row.elapsedMs > beginning &&
          row.elapsedMs <= end &&
          (row.breakBefore ||
            !usable(row) ||
            (i > 0 && row.elapsedMs - timed[i - 1].elapsedMs > options.maxGapMs)),
      )
    const reason = pit ? 'PIT' : broken ? 'GAP' : !full ? 'PARTIAL' : !ordered ? 'MISSED_GATE' : null
    const lap = freeze({
      sessionId,
      index: laps.length,
      circuitId: track.id,
      layoutDigest: track.layoutDigest,
      startMs: beginning,
      endMs: end,
      crossings: events,
      ...(reason
        ? { complete: false, durationMs: null, reason }
        : { complete: true, durationMs: quant(end - beginning) }),
    }) as unknown as Lap
    states.set(lap, { data, session: s, source, track, options, splits: found })
    laps.push(lap)
  }
  for (const hit of hits) {
    const t = hit.elapsedMs
    if (hit.line.kind === 'start') {
      const running = events[0]?.line.kind === 'start'
      if (running && t - beginning < options.minLapMs) continue
      if (!finish && running) events.push(hit)
      push(t, !finish && running)
      events = [hit]
      beginning = t
    } else if (hit.line.kind === 'finish' && events[0]?.line.kind === 'start') {
      if (t - beginning < options.minLapMs) continue
      events.push(hit)
      push(t, true)
      events = []
      beginning = t
    } else if (hit.line.kind === 'split') events.push(hit)
  }
  push(timed.at(-1)!.elapsedMs, false)
  return Object.freeze(laps)
}
export function calculateSectors(l: Lap): readonly Sector[] {
  const st = state(l)
  const end = l.crossings.at(-1)
  const times = [
    l.crossings[0]?.line.kind === 'start' ? l.startMs : undefined,
    ...st.splits.map((s) => s?.elapsedMs),
    end?.elapsedMs === l.endMs && end.line.kind !== 'split' ? l.endMs : undefined,
  ]
  return freeze(
    times.slice(1).map((to, i) => {
      const from = times[i]
      const valid =
        to !== undefined &&
        from !== undefined &&
        to > from &&
        !st.data.some((s) => s.breakBefore && s.elapsedMs !== null && s.elapsedMs > from && s.elapsedMs <= to)
      return {
        lap: l,
        index: i,
        range: valid ? { startMs: from, endMs: to } : null,
        durationMs: valid ? quant(to - from) : null,
      }
    }),
  )
}
export function summariseSession(laps: readonly RecordedLap[]): RecordedSessionSummary
export function summariseSession(laps: readonly Lap[]): SessionSummary
export function summariseSession(laps: readonly Lap[]): SessionSummary {
  let fastest: CompleteLap | null = null,
    total = 0,
    count = 0
  for (const l of laps) {
    compatible(laps[0], l)
    if (state(laps[0]).session !== state(l).session) fail('SOURCE_MISMATCH', 'Multiple sessions')
    if (l.complete) {
      count++
      total += l.durationMs
      if (!fastest || fastest.durationMs > l.durationMs) fastest = l
    }
  }
  const mean = count ? total / count : null
  const variance =
    mean === null ? null : laps.reduce((v, l) => (l.complete ? v + (l.durationMs - mean) ** 2 : v), 0) / count
  return freeze({
    total: laps.length,
    complete: count,
    fastest,
    meanMs: mean,
    standardDeviationMs: variance === null ? null : Math.sqrt(variance),
  })
}
export function createIdealLap(laps: readonly CompleteLap[]): IdealLap | null {
  if (!laps.length) return null
  const best: Sector[] = []
  for (const l of laps) {
    compatible(laps[0], l)
    input(l.complete)
    for (const s of calculateSectors(l))
      if (s.durationMs !== null && (!best[s.index] || best[s.index].durationMs! > s.durationMs))
        best[s.index] = s
  }
  if (best.filter(Boolean).length !== state(laps[0]).track.splits.length + 1) return null
  return freeze({
    circuitId: laps[0].circuitId,
    layoutDigest: laps[0].layoutDigest,
    durationMs: quant(best.reduce((n, s) => n + s.durationMs!, 0)),
    sectors: best as unknown as IdealLap['sectors'],
  })
}
