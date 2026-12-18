import { randomUUID } from 'node:crypto'
import { open, type FileHandle } from 'node:fs/promises'
import { StringDecoder } from 'node:string_decoder'
import type {
  BreakReason,
  Channel,
  Gate,
  InspectOptions,
  LogSummary,
  MetadataOptions,
  ReadOptions,
  RecordingIssue,
  RecordingMetadata,
  Sample,
  SourceSection,
  StreamEvent,
  StreamOptions,
  Telemetry,
  TelemetryOptions,
  Position,
} from './types.js'
import { VBoxKitError } from './types.js'
import { check, fail, freeze, input, io, progress, quant } from './core.js'

const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
const num = (s?: string) => (s && numeric.test(s) && Number.isFinite(+s) ? +s : null)
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const day = 86_400_000
const aliases: Record<string, string[]> = {
  time: ['time', 'utctime'],
  lat: ['lat', 'latitude'],
  lon: ['long', 'lon', 'longitude'],
  speed: ['velocity', 'speed', 'velocitykmh', 'speedkmh'],
  sats: ['sats', 'satellites'],
  heading: ['heading', 'course'],
  height: ['height', 'altitude'],
  hdop: ['hdop'],
  accuracy: ['horizontalaccuracy', 'hacc'],
  valid: ['gpsvalid', 'fixvalid'],
  file: ['avifileindex'],
  offset: ['avitime', 'avisynctime'],
}
const known = new Set(Object.values(aliases).flat())
const safeExtras = new Set([
  'rpm',
  'enginerpm',
  'gear',
  'throttle',
  'brake',
  'brakepos',
  'watertemp',
  'steeringangle',
  'vertvel',
  'dgps',
])
const units: Record<string, string> = {
  time: 'UTC',
  speed: 'km/h',
  lat: 'arcmin',
  lon: 'arcmin',
  height: 'm',
  heading: 'deg',
  offset: 'ms',
}
function dateMs(iso: string) {
  const t = Date.parse(iso + 'T00:00:00Z')
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) &&
    Number.isFinite(t) &&
    new Date(t).toISOString().slice(0, 10) === iso
    ? t
    : null
}
function parseTime(s: string) {
  const m = /^(\d{1,2})(\d\d)(\d\d)(?:\.(\d+))?$/.exec(s)
  if (!m || +m[1] >= 24 || +m[2] >= 60 || +m[3] >= 60) return null
  return quant((+m[1] * 3600 + +m[2] * 60 + +m[3] + Number('0.' + (m[4] || 0))) * 1000)
}
function coords(lat: number | null, lon: number | null): Position | null {
  if (lat === null || lon === null || Math.abs(lat) > 5400 || Math.abs(lon) > 10800) return null
  return { latitude: lat / 60, longitude: -lon / 60 }
}
function checkOptions(o: ReadOptions) {
  input(
    !o.includeSource || (o.includePosition === true && o.startMs === undefined && o.endMs === undefined),
    'Source requires position consent and an unbounded read',
  )
  if (o.encoding !== undefined) input(['utf-8', 'latin1'].includes(o.encoding))
  if (o.utcDate !== undefined) input(dateMs(o.utcDate) !== null, 'Expected valid YYYY-MM-DD')
  if (o.gapThresholdMs !== undefined) input(Number.isFinite(o.gapThresholdMs) && o.gapThresholdMs > 0)
  if (
    (o.startMs !== undefined && (!Number.isFinite(o.startMs) || o.startMs < 0)) ||
    (o.endMs !== undefined && (!Number.isFinite(o.endMs) || quant(o.endMs) <= quant(o.startMs ?? 0)))
  )
    fail('INVALID_RANGE', 'Invalid read window')
}
type Header = Record<string, string[]>
function metadata(h: Header, o: ReadOptions) {
  const names = (h['column names'] ?? []).join(' ').trim().split(/\s+/).filter(Boolean)
  if (!names.length) fail('INVALID_LOG', 'Missing column names')
  const keys = names.map(norm)
  const columns: Record<string, number> = {}
  for (const [role, list] of Object.entries(aliases)) columns[role] = keys.findIndex((k) => list.includes(k))
  if (columns.time < 0) fail('UNSUPPORTED_FORMAT', 'Missing UTC time column')
  const issues: RecordingIssue[] = []
  const header = [...(h.preamble ?? []), ...(h.comments ?? [])]
  const info = header.join('\n')
  const capture = (re: RegExp) => info.match(re)?.[1]?.trim() || null
  const rate = num(capture(/(?:sample|log|logging)\s*rate\s*[:=]?\s*(\d+(?:\.\d+)?)/i) ?? '')
  const device = {
    model: capture(/^(?:device model|model|device)\s*[:=]\s*([^\r\n]+)/im),
    firmware: capture(/^firmware(?: version)?\s*[:=]\s*([^\r\n]+)/im),
    nominalRateHz: rate && rate > 0 ? rate : null,
  }
  const d = info.match(/file created on\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i)
  const date =
    o.utcDate !== undefined
      ? dateMs(o.utcDate)
      : d
        ? dateMs(d[3] + '-' + d[2].padStart(2, '0') + '-' + d[1].padStart(2, '0'))
        : null
  if (date === null) issues.push({ code: 'UNKNOWN_DATE', message: 'No reliable UTC day' })
  const base = (h.avi ?? []).find(Boolean)
  const videoBaseName = base && !/[\/\\:\0]/.test(base) && !base.startsWith('.') ? base : null
  const gates: Gate[] = []
  if (o.includePosition === true)
    for (const line of h.laptiming ?? []) {
      const [name, a, b, c, d, ...rest] = line.split(/\s+/)
      const from = coords(num(b), num(a)),
        to = coords(num(d), num(c))
      if (!from || !to) continue
      const k = norm(name)
      gates.push({
        kind: k.startsWith('start')
          ? 'start'
          : k.startsWith('split')
            ? 'split'
            : k === 'finish'
              ? 'finish'
              : 'other',
        label: rest.join(' ').replace(/^¬\s*/, '') || name,
        rawEndpoints: [+a, +b, +c, +d],
        from,
        to,
      })
    }
  const extras = o.extraChannels ?? []
  input(
    extras === 'all' ||
      (Array.isArray(extras) && extras.every((i) => Number.isInteger(i) && i >= 0 && i < names.length)),
    'Unknown channel index',
  )
  const unitLines = h['channel units'] ?? []
  let nextUnit = 0
  const channels: Channel[] = keys.map((k, index) => {
    const role = Object.keys(columns).find((r) => columns[r] === index)
    const position = /latitud|longitud|^(gps)?(lat|lon|long)\d*$|easting|northing/.test(k)
    const standard = known.has(k) || k === 'vertvel' || k === 'dgps'
    const can = /^can\d*[_-]/i.test(names[index]) || /^can\b/i.test(h.header?.[index] ?? '')
    const unit =
      unitLines.length === names.length ? unitLines[index] : !standard ? unitLines[nextUnit++] : null
    return {
      index,
      name: names[index],
      unit: unit || (role ? units[role] : null) || null,
      sensitivity: position ? 'position' : standard || safeExtras.has(k) ? 'non-position' : 'unknown',
      origin: standard ? 'standard' : can ? 'can' : h.header?.[index] ? 'custom' : 'unknown',
    }
  })
  const selected = channels.filter(
    (c) =>
      (extras === 'all' || extras.includes(c.index)) &&
      !Object.values(columns).includes(c.index) &&
      c.sensitivity !== 'position' &&
      (o.includePosition === true || c.sensitivity === 'non-position'),
  )
  const meta: RecordingMetadata = { channels, device, gates, videoBaseName, issues }
  return { columns, date, selected, meta }
}

// Both memory and streaming reads use this state machine. No time is carried
// across an unexplained reset. An invalid reading never becomes a zero.
class Decoder {
  private h: Header = Object.create(null)
  private section = 'preamble'
  private m?: ReturnType<typeof metadata>
  private line = 0
  private count = 0
  private start?: number
  private previous?: number
  private rollover = 0
  private reset = false
  private gap: BreakReason | null = null
  private last: Sample | null = null
  private firstUtc: number | null = null
  private threshold = 250
  private o: ReadOptions
  readonly sections: SourceSection[] = []
  readonly pending: RecordingIssue[] = []
  constructor(o: ReadOptions) {
    checkOptions(o)
    this.o = { ...o }
  }
  get header() {
    return this.m?.meta
  }
  private issue(code: RecordingIssue['code'], message: string, index?: number) {
    this.pending.push({
      code,
      message,
      line: this.line,
      ...(index === undefined ? {} : { sampleIndex: index }),
    })
  }
  feed(raw: string): Sample | undefined {
    this.line++
    const text = raw.trim()
    const tag = text.match(/^\[([^\]]+)\]$/)
    if (tag) {
      if (this.m && tag[1].trim().toLowerCase() === 'data') fail('UNSUPPORTED_FORMAT', 'Multiple data blocks')
      this.section = tag[1].trim().toLowerCase()
      if (this.o.includeSource) this.sections.push({ name: tag[1], line: this.line })
      if (this.section === 'data') {
        this.m = metadata(this.h, this.o)
        const hz = this.m.meta.device.nominalRateHz
        this.threshold = this.o.gapThresholdMs ?? (hz ? 2500 / hz : 250)
      }
      return
    }
    if (!this.m) {
      if (text || this.section === 'channel units') (this.h[this.section] ??= []).push(text)
      return
    }
    if (!text || this.section !== 'data') return
    const { columns: c, date, meta, selected } = this.m
    if (/^#\s*(?:break|gap)\s*$/i.test(text)) {
      this.gap = 'gap'
      this.issue('TIME_GAP', 'Explicit break in recording')
      return
    }
    const fields = text.split(/\s+/)
    const tod = parseTime(fields[c.time])
    if (tod === null || tod >= day || fields.length !== meta.channels.length) {
      this.issue('INVALID_ROW', 'Malformed data row')
      this.gap = 'invalid'
      return
    }
    const index = this.count++
    let br = this.gap
    this.gap = null
    if (this.previous !== undefined) {
      let delta = quant(tod - this.previous)
      if (delta < 0 && this.previous >= day - 60000 && tod < 60000) {
        this.rollover += day
        delta += day
      }
      if (delta < 0) {
        this.reset = true
        br = 'reset'
        this.issue('CLOCK_RESET', 'Unresolved backwards time jump', index)
      } else if (delta > this.threshold) {
        br ??= 'gap'
        this.issue('TIME_GAP', 'Interval exceeds sample threshold', index)
      }
    }
    this.previous = tod
    this.start ??= tod
    const elapsedMs = this.reset ? null : quant(tod + this.rollover - this.start)
    const utcMs = date === null || this.reset ? null : quant(date + this.rollover + tod)
    if (!index) this.firstUtc = utcMs
    let bad = false
    const get = (i: number, min = -Infinity, max = Infinity, integer = false) => {
      if (i < 0) return null
      const v = num(fields[i])
      if (v === null || v < min || v > max || (integer && !Number.isSafeInteger(v))) {
        bad = true
        return null
      }
      return v
    }
    const fix = get(c.valid, 0, 1, true)
    const fileIndex = get(c.file, 0, Infinity, true)
    const offset = get(c.offset)
    const video =
      fileIndex !== null && offset !== null && offset >= 0 && offset < 1e12
        ? { fileIndex, localMs: quant(offset) }
        : null
    if (!video && (c.file >= 0 || c.offset >= 0))
      this.issue('NO_VIDEO_TIMING', 'No usable segment offset', index)
    const extra: Record<number, number | null> = {}
    for (const channel of selected) extra[channel.index] = get(channel.index)
    const position =
      this.o.includePosition === true ? coords(get(c.lat, -5400, 5400), get(c.lon, -10800, 10800)) : null
    const sample: Sample = {
      index,
      breakBefore: br,
      elapsedMs,
      timeOfDayMs: tod,
      utcMs,
      speedKmh: get(c.speed, 0),
      headingDegrees: get(c.heading, 0, 360),
      altitudeM: get(c.height),
      satellites: get(c.sats, 0, Infinity, true),
      position,
      video,
      extra,
      gpsQuality: {
        valid: fix === null ? null : !!fix,
        horizontalAccuracyM: get(c.accuracy, 0),
        hdop: get(c.hdop, 0),
      },
      sourceRow: this.o.includeSource ? { line: this.line, fields } : null,
    }
    if (bad) this.issue('INVALID_VALUE', 'One or more invalid sensor readings', index)
    this.last = sample
    if (this.o.startMs !== undefined || this.o.endMs !== undefined) {
      if (
        elapsedMs === null ||
        elapsedMs < quant(this.o.startMs ?? 0) ||
        (this.o.endMs !== undefined && elapsedMs >= quant(this.o.endMs))
      )
        return
    }
    return sample
  }
  end(): LogSummary {
    if (!this.m || !this.last) fail('INVALID_LOG', 'Missing data or no usable time rows')
    return {
      channels: this.m.meta.channels,
      device: this.m.meta.device,
      sampleCount: this.count,
      dateSource: this.o.utcDate ? 'caller' : this.m.date === null ? 'unknown' : 'log',
      firstUtcMs: this.firstUtc,
      lastUtcMs: this.last.utcMs,
      lastElapsedMs: this.last.elapsedMs,
    }
  }
}

export function parseTelemetry(data: string | Uint8Array, o: TelemetryOptions = {}): Telemetry {
  input(typeof data === 'string' || data instanceof Uint8Array, 'Expected text or bytes')
  const d = new Decoder(o)
  const text = typeof data === 'string' ? data : Buffer.from(data).toString(o.encoding ?? 'utf8')
  const samples: Sample[] = []
  for (const line of text.split(/\r\n|\r|\n/)) {
    const s = d.feed(line)
    if (s) samples.push(s)
  }
  const summary = d.end()
  return freeze({
    sessionId: randomUUID(),
    summary,
    gates: d.header!.gates,
    samples,
    source: o.includeSource
      ? {
          original:
            typeof data === 'string'
              ? { kind: 'text', text }
              : { kind: 'bytes', bytes: new Uint8Array(data) },
          sections: d.sections,
        }
      : null,
    issues: [...d.header!.issues, ...d.pending],
  })
}
async function* chunks(path: string, o: InspectOptions, phase: 'read' | 'inspect') {
  let file: FileHandle | undefined
  try {
    check(o)
    file = await open(path, 'r')
    const total = (await file.stat()).size
    let completed = 0
    progress(o, phase, 0, total)
    while (true) {
      check(o)
      const b = Buffer.allocUnsafe(65536)
      const { bytesRead } = await file.read(b, 0, b.length, null)
      if (!bytesRead) break
      completed += bytesRead
      progress(o, phase, completed, total)
      yield b.subarray(0, bytesRead)
    }
  } catch (cause) {
    if (cause instanceof VBoxKitError) throw cause
    throw new VBoxKitError('IO_ERROR', 'Cannot read recording', { cause })
  } finally {
    await file?.close()
  }
}
async function* lines(path: string, o: InspectOptions, phase: 'read' | 'inspect') {
  const decoder = new StringDecoder(o.encoding ?? 'utf8')
  let tail = ''
  for await (const b of chunks(path, o, phase)) {
    const raw = tail + decoder.write(b)
    const split = raw.split(/\r\n|\n|\r(?!$)/)
    tail = split.pop()!
    if (tail.length > 8 * 1024 * 1024) fail('INVALID_LOG', 'Line too long')
    for (const line of split) yield line
  }
  yield tail + decoder.end()
}
export async function readMetadata(path: string, o: MetadataOptions = {}): Promise<RecordingMetadata> {
  return io(async () => {
    const d = new Decoder(o)
    for await (const line of lines(path, o, 'inspect')) {
      d.feed(line)
      if (d.header) return freeze(d.header)
    }
    fail('INVALID_LOG', 'No data section')
  })
}
export async function readChannels(path: string, o: InspectOptions = {}): Promise<readonly Channel[]> {
  return (await readMetadata(path, o)).channels
}
export async function* streamTelemetry(path: string, o: StreamOptions = {}): AsyncIterable<StreamEvent> {
  input(!(o as ReadOptions).includeSource, 'Streaming cannot retain source data')
  const size = o.batchSize ?? 1024
  input(Number.isSafeInteger(size) && size > 0)
  const d = new Decoder(o)
  let batch: Sample[] = []
  let started = false
  for await (const line of lines(path, o, 'read')) {
    check(o)
    const sample = d.feed(line)
    if (!started && d.header) {
      started = true
      yield { kind: 'metadata', metadata: freeze(d.header) }
    }
    for (const issue of d.pending.splice(0)) yield { kind: 'issue', issue: freeze(issue) }
    if (sample) batch.push(sample)
    if (batch.length >= size) {
      yield { kind: 'samples', samples: freeze(batch) }
      batch = []
    }
  }
  check(o)
  if (batch.length) yield { kind: 'samples', samples: freeze(batch) }
  check(o)
  yield { kind: 'end', summary: freeze(d.end()) }
}
export async function readTelemetry(path: string, o: ReadOptions = {}): Promise<Telemetry> {
  checkOptions(o)
  if (o.includeSource) {
    const parts: Buffer[] = []
    for await (const b of chunks(path, o, 'read')) parts.push(b)
    return parseTelemetry(Buffer.concat(parts), o)
  }
  const samples: Sample[] = [],
    issues: RecordingIssue[] = []
  let gates: readonly Gate[] = []
  const { includeSource: _source, ...stream } = o
  for await (const e of streamTelemetry(path, stream)) {
    if (e.kind === 'metadata') {
      gates = e.metadata.gates
      issues.push(...e.metadata.issues)
    }
    if (e.kind === 'samples') for (const s of e.samples) samples.push(s)
    if (e.kind === 'issue') issues.push(e.issue)
    if (e.kind === 'end')
      return freeze({ samples, gates, summary: e.summary, issues, sessionId: randomUUID(), source: null })
  }
  return fail('INVALID_LOG', 'Empty log')
}
