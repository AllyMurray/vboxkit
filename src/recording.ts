import { basename, dirname, extname, join, resolve } from 'node:path'
import { lstat, readdir } from 'node:fs/promises'
import { check, fail, freeze, input, io, progress } from './core.js'
import { readMetadata, readTelemetry, streamTelemetry } from './parser.js'
import { probe } from './media.js'
import { VBoxKitError } from './types.js'
import type {
  Recording,
  RecordingFiles,
  RecordingInfo,
  RecordingInput,
  RecordingIssue,
  DiscoverySource,
  Discovery,
  IOOptions,
  InspectOptions,
  ReadOptions,
  ValidationReport,
  VideoSegment,
  LogSummary,
  Sample,
  RecordingTelemetry,
} from './types.js'

const movie = /\.(?:avi|mp4)$/i
const log = /\.vbo$/i
const stem = (path: string) => basename(path, extname(path)).toLowerCase()
const clean = (s: string) => s.toLowerCase().replace(/[-_]+$/, '')
function baseNames(path: string, base: string | null) {
  return [...new Set([clean(base ?? ''), clean(stem(path))].filter(Boolean))]
}
function numberOf(path: string, roots: string[]) {
  const key = stem(path)
  if (roots.includes(key)) return -1
  for (const root of roots) {
    const suffix = key.slice(root.length)
    if (key.startsWith(root) && /^[-_]?\d+$/.test(suffix)) return Number(suffix.replace(/^[-_]/, ''))
  }
  return null
}
async function scan(dir: string, recurse: boolean, o: IOOptions, paths: string[]) {
  check(o)
  const stat = await lstat(dir)
  input(stat.isDirectory(), 'Expected a real directory')
  for (const e of await readdir(dir, { withFileTypes: true })) {
    check(o)
    if (e.name.startsWith('.') || e.isSymbolicLink()) continue
    const path = join(dir, e.name)
    if (e.isDirectory() && recurse) await scan(path, true, o, paths)
    if (e.isFile() && (movie.test(path) || log.test(path))) paths.push(path)
  }
}
export async function discoverRecordings(source: DiscoverySource, o: IOOptions = {}): Promise<Discovery> {
  return io(async () => {
    check(o)
    input(source && typeof source === 'object' && 'directory' in source !== 'files' in source)
    const paths: string[] = []
    if ('files' in source) {
      input(Array.isArray(source.files) && !('recursive' in source))
      for (const p of new Set(source.files)) {
        check(o)
        input(typeof p === 'string' && p.length > 0)
        if (!basename(p).startsWith('.') && (movie.test(p) || log.test(p)) && (await lstat(p)).isFile())
          paths.push(resolve(p))
      }
    } else {
      input(typeof source.directory === 'string' && !!source.directory)
      await scan(resolve(source.directory), source.recursive ?? false, o, paths)
    }
    const issues: RecordingIssue[] = [],
      recordings: RecordingFiles[] = []
    const videos = [...new Set(paths)].filter((p) => movie.test(p)).sort()
    const used = new Set<string>()
    const logs = [...new Set(paths)].filter((p) => log.test(p)).sort()
    progress(o, 'scan', 0, logs.length, 'files')
    for (const path of logs) {
      let base = null
      try {
        base = (await readMetadata(path, { signal: o.signal })).videoBaseName
      } catch (e) {
        if (!(e instanceof VBoxKitError) || (e.code !== 'INVALID_LOG' && e.code !== 'UNSUPPORTED_FORMAT'))
          throw e
        issues.push({ code: e.code, message: e.message, path })
      }
      const roots = baseNames(path, base)
      const matches = videos.filter((p) => numberOf(p, roots) !== null)
      const local = matches.filter((p) => dirname(p) === dirname(path))
      const selected =
        local.length || logs.some((l) => l !== path && stem(l) === stem(path)) ? local : matches
      for (const v of selected) used.add(v)
      recordings.push({ logPath: path, videoCandidates: selected })
      progress(o, 'scan', recordings.length, logs.length, 'files')
    }
    for (const path of videos)
      if (!used.has(path) && /^vbox/i.test(basename(path)))
        issues.push({ code: 'ORPHAN_VIDEO', path, message: 'No matching log' })
    return freeze({ recordings, issues })
  })
}
export async function stamp(path: string) {
  const s = await lstat(path, { bigint: true })
  if (!s.isFile()) fail('INVALID_INPUT', 'Expected a regular file without a symlink')
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
}
export interface Bound {
  recording: Recording
  stamps: Map<string, string>
  window: [number, number]
}
export const recordings = new WeakMap<Recording, Bound>()
export const owners = new WeakMap<object, Bound>()
export function bound(recording: Recording) {
  return recordings.get(recording) ?? fail('INVALID_HANDLE', 'Expected an opened recording')
}
async function inspect(arg: RecordingInput, o: ReadOptions, load: boolean) {
  return io(async () => {
    check(o)
    const path = typeof arg === 'string' ? arg : arg?.logPath
    input(typeof path === 'string' && !!path)
    const logPath = resolve(path)
    const id = await stamp(logPath)
    const meta = await readMetadata(logPath, o)
    const roots = baseNames(logPath, meta.videoBaseName)
    const candidates: string[] = []
    if (typeof arg === 'string') {
      for (const e of await readdir(dirname(logPath), { withFileTypes: true })) {
        if (e.isFile() && movie.test(e.name) && numberOf(e.name, roots) !== null)
          candidates.push(join(dirname(logPath), e.name))
      }
    } else {
      input(Array.isArray(arg.videoCandidates))
      for (const p of new Set(arg.videoCandidates)) {
        input(typeof p === 'string' && movie.test(p))
        candidates.push(resolve(p))
      }
    }
    candidates.sort()
    const files = { logPath, videoCandidates: candidates }
    const spans = new Map<
      number,
      { firstSample: number | null; lastSample: number | null; lastLocal: number }
    >()
    const issues = [...meta.issues]
    const observe = (s: Sample) => {
      if (!s.video) return
      const { fileIndex, localMs } = s.video
      const existing = spans.get(fileIndex)
      if (existing && localMs < existing.lastLocal)
        issues.push({
          code: 'INVALID_VIDEO_TIMING',
          message: 'Local video clock regressed',
          fileIndex,
          sampleIndex: s.index,
        })
      spans.set(fileIndex, {
        firstSample: existing ? existing.firstSample : s.elapsedMs,
        lastSample: s.elapsedMs,
        lastLocal: localMs,
      })
    }
    const telemetry = load ? await readTelemetry(logPath, o) : null
    let summary: LogSummary | undefined
    if (telemetry && o.startMs === undefined && o.endMs === undefined) {
      for (const s of telemetry.samples) observe(s)
      for (const issue of telemetry.issues.slice(meta.issues.length)) issues.push(issue)
      summary = telemetry.summary
    } else {
      const { includeSource: _source, startMs: _start, endMs: _end, ...all } = o
      for await (const event of streamTelemetry(logPath, all)) {
        if (event.kind === 'samples') for (const s of event.samples) observe(s)
        if (event.kind === 'issue') issues.push(event.issue)
        if (event.kind === 'end') summary = event.summary
      }
    }
    if (!summary) fail('INVALID_LOG', 'No data')
    if (!spans.size) issues.push({ code: 'NO_VIDEO_TIMING', message: 'No trusted video clock' })
    const segments: VideoSegment[] = []
    const stamps = new Map([[logPath, id]])
    for (const [fileIndex, v] of [...spans].sort(([a], [b]) => a - b)) {
      check(o)
      const choices = candidates.filter((p) => {
        const n = numberOf(p, roots)
        return n === fileIndex || (n === -1 && spans.size === 1)
      })
      const found: string[] = []
      for (const p of choices) {
        try {
          stamps.set(p, await stamp(p))
          found.push(p)
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
        }
      }
      const info = {
        fileIndex,
        candidates: found,
        firstElapsedMs: v.firstSample,
        lastElapsedMs: v.lastSample,
      }
      if (found.length === 1) segments.push({ ...info, status: 'matched', path: found[0] })
      else {
        segments.push({ ...info, status: found.length ? 'ambiguous' : 'missing', path: null })
        issues.push({
          code: found.length ? 'AMBIGUOUS_VIDEO' : 'MISSING_VIDEO',
          message: 'Video requires a unique match',
          fileIndex,
        })
      }
    }
    if ((await stamp(logPath)) !== id) fail('SOURCE_CHANGED', 'Log changed during inspection')
    check(o)
    return { info: freeze({ files, summary, issues, segments }), stamps, telemetry, spans }
  })
}
export async function inspectRecording(arg: RecordingInput, o: InspectOptions = {}): Promise<RecordingInfo> {
  return (await inspect(arg, o, false)).info
}
export async function openRecording(arg: RecordingInput, o: ReadOptions = {}): Promise<Recording> {
  const { info, stamps, telemetry } = await inspect(arg, o, true)
  const { firstUtcMs, dateSource } = info.summary
  const recording = freeze({
    ...info,
    telemetry: telemetry as RecordingTelemetry,
    interpretation: {
      encoding: o.encoding ?? 'utf-8',
      firstUtcDate: firstUtcMs === null ? null : new Date(firstUtcMs).toISOString().slice(0, 10),
      dateSource,
      gapThresholdMs: o.gapThresholdMs ?? null,
    },
  }) as unknown as Recording
  const state: Bound = { recording, stamps, window: [o.startMs ?? 0, o.endMs ?? Infinity] }
  recordings.set(recording, state)
  owners.set(recording.telemetry, state)
  return recording
}
export async function validateRecording(
  arg: RecordingInput,
  o: InspectOptions = {},
): Promise<ValidationReport> {
  progress(o, 'validate', 0, 1, 'files')
  try {
    const { info: r, spans } = await inspect(arg, o, false)
    const issues = [...r.issues]
    let video: ValidationReport['video'] = !r.segments.length
      ? 'absent'
      : r.segments.some((s) => s.status !== 'matched') ||
          issues.some((x) => x.code === 'INVALID_VIDEO_TIMING' || x.code === 'NO_VIDEO_TIMING')
        ? 'incomplete'
        : 'complete'
    for (const seg of r.segments) {
      if (!seg.path) continue
      try {
        const meta = await probe(seg.path, o)
        if (spans.get(seg.fileIndex)!.lastLocal >= meta.durationMs) {
          video = 'incomplete'
          issues.push({
            code: 'INVALID_VIDEO_TIMING',
            fileIndex: seg.fileIndex,
            message: 'Video reference exceeds the available duration',
          })
        }
      } catch (e) {
        if (!(e instanceof VBoxKitError) || e.code !== 'UNSUPPORTED_FORMAT') throw e
        if (video === 'complete') video = 'unverified'
        issues.push({ code: 'UNSUPPORTED_FORMAT', fileIndex: seg.fileIndex, message: e.message })
      }
    }
    progress(o, 'validate', 1, 1, 'files')
    return {
      usableLog: true,
      issues,
      video,
      utc: r.summary.firstUtcMs === null ? 'unknown' : r.summary.lastUtcMs === null ? 'partial' : 'complete',
    }
  } catch (e) {
    if (e instanceof VBoxKitError && (e.code === 'INVALID_LOG' || e.code === 'UNSUPPORTED_FORMAT'))
      return {
        usableLog: false,
        utc: 'unknown',
        video: 'unverified',
        issues: [{ code: e.code, message: e.message }],
      }
    throw e
  }
}
