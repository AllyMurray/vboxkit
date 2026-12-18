import { publicationHelper } from './platform.js'
import { basename, join, resolve } from 'node:path'
import { copyFile, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { check, fail, freeze, hash, input, io, progress, quant, range } from './core.js'
import { cutMedia } from './media.js'
import { bound, openRecording, type Bound } from './recording.js'
import { readTelemetry } from './parser.js'
import { cutLog, mapMedia, original, readOptions, selection, support } from './plan.js'
import { assertSource, digest, stagePackage } from './storage.js'
import { state } from './laps.js'
import { verifyExport } from './verify.js'
import { VBoxKitError } from './types.js'
import type {
  OutputOptions,
  CutOptions,
  LogOptions,
  RecordingInput,
  Recording,
  RangeMs,
  RecordedCompleteLap,
  ReferenceOptions,
  ExportResult,
  LapEvidence,
  ExportManifest,
  SegmentMap,
  VideoFile,
  LogFile,
} from './types.js'

function destination(o: CutOptions | ReferenceOptions) {
  check(o)
  input(
    typeof o.destination === 'string' &&
      o.destination.length > 0 &&
      !o.destination.includes('\0') &&
      !('overwrite' in o),
  )
  if (o.destination.split('/').includes('..')) fail('UNSAFE_DESTINATION', 'Parent traversal is not permitted')
  return resolve(o.destination)
}
function measuredLap(lap: RecordedCompleteLap) {
  const st = state(lap)
  if (!st.source || !lap.complete || lap.durationMs <= 0)
    fail('INVALID_HANDLE', 'Expected a complete lap from an opened recording')
  const measured: LapEvidence = {
    layoutDigest: lap.layoutDigest,
    lapIndex: lap.index,
    start: lap.crossings[0],
    finish: lap.crossings.at(-1)!,
    splits: lap.crossings.slice(1, -1),
    timing: st.options,
  }
  return { source: st.source, measured }
}
async function fromInput(arg: RecordingInput | Recording, o: CutOptions & LogOptions) {
  if (arg && typeof arg === 'object' && ('telemetry' in arg || 'files' in arg)) {
    const st = bound(arg as Recording)
    const i = st.recording.interpretation
    input(
      (o.encoding === undefined || i.encoding === o.encoding) &&
        (o.utcDate === undefined || i.firstUtcDate === o.utcDate) &&
        (o.gapThresholdMs === undefined || i.gapThresholdMs === o.gapThresholdMs),
      'Conflicting recording options',
    )
    return st
  }
  return bound(
    await openRecording(arg, {
      signal: o.signal,
      encoding: o.encoding,
      utcDate: o.utcDate,
      gapThresholdMs: o.gapThresholdMs,
    }),
  )
}
type Kind = 'recording' | 'trim' | 'lap'
async function write<K extends Kind>(
  kind: K,
  st: Bound,
  requested: RangeMs | null,
  o: CutOptions,
  measured?: LapEvidence,
): Promise<ExportResult<K>> {
  const dest = destination(o)
  const binary = await publicationHelper()
  const media = o.media ?? 'required',
    boundary = o.boundary ?? 'exact'
  input((media === 'required' || media === 'log-only') && (boundary === 'exact' || boundary === 'expand'))
  const { recording: r, stamps, window } = st
  const log = r.files.logPath
  input(/\.vbo$/i.test(log), 'A VBO file is required')
  const interpretation = r.interpretation
  await assertSource(log, stamps.get(log))
  const t = await readTelemetry(log, readOptions(interpretation, o))
  const raw = original(t)
  const mediaPaths = new Map<number, string>()
  if (media === 'required')
    for (const s of r.segments) {
      if (s.path) {
        await assertSource(s.path, stamps.get(s.path))
        mediaPaths.set(s.fileIndex, s.path)
      }
    }
  let actual = requested
  let segments: SegmentMap[] = []
  if (requested) {
    range(requested)
    if (requested.startMs < window[0] || requested.endMs > window[1])
      fail('INVALID_RANGE', 'Request outside the loaded window')
    if (t.issues.some((i) => i.code === 'INVALID_ROW' || i.code === 'CLOCK_RESET'))
      fail('UNSUPPORTED_CUT', 'Cannot safely cut malformed or reset clocks')
    if (media === 'log-only' && requested.endMs > t.summary.lastElapsedMs!)
      fail('INVALID_RANGE', 'Request exceeds known log duration')
  }
  if (media === 'required') {
    const plan = await mapMedia(t, mediaPaths, requested ? support(t, requested, measured) : null, o)
    segments = plan.maps
    if (requested) {
      actual = plan.actual
      if (boundary === 'exact' && (actual.startMs !== requested.startMs || actual.endMs !== requested.endMs))
        fail('UNSUPPORTED_CUT', 'Exact interval is not independently decodable with all required fixes')
      if (actual.startMs < window[0] || actual.endMs > window[1])
        fail('INVALID_RANGE', 'Expanded interval outside the loaded window')
    }
  }
  const rows = actual ? selection(t, actual, measured) : undefined
  const bytes = rows ? cutLog(t, interpretation, rows, segments) : raw
  const sources: [LogFile, ...VideoFile[]] = [{ role: 'log', ...(await digest(log, o)) }]
  if (sources[0].sha256 !== hash(raw)) fail('SOURCE_CHANGED', 'Log changed during planning')
  for (const s of segments)
    sources.push({
      role: 'video',
      fileIndex: s.sourceIndex,
      ...(await digest(mediaPaths.get(s.sourceIndex)!, o)),
    })
  return stagePackage(
    dest,
    sources.map((f) => f.path),
    o,
    binary,
    async (dir, own) => {
      const outputs: (VideoFile | LogFile)[] = []
      for (const [n, f] of sources.entries()) {
        check(o)
        await assertSource(f.path, stamps.get(f.path))
        const s = segments[n - 1]
        const name = !requested
          ? basename(f.path)
          : n === 0
            ? 'Clip.vbo'
            : 'Clip_' + String(s.outputIndex).padStart(4, '0') + '.mp4'
        const path = join(dir, name)
        // Claim only successfully created private files. An unknown leftover
        // after a failed external process is safer to leave for inspection.
        if (n === 0) await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
        else if (requested) await cutMedia(f.path, path, s.sourceLocal, o)
        else await copyFile(f.path, path, constants.COPYFILE_EXCL)
        await own(name)
        const d = await digest(path, o)
        outputs.push(n ? { role: 'video', fileIndex: s.outputIndex, ...d } : { role: 'log', ...d })
      }
      const staged = {
        version: 1,
        destination: dir,
        sourceType: 'file',
        interpretation,
        sources,
        outputs,
        segments,
        media,
        kind,
        profile: requested ? 'vbo-cut/1' : 'vbo-copy/1',
        requested,
        actual,
        ...(rows ? { rows, boundary } : {}),
        ...(measured ? { measured } : {}),
      } as unknown as ExportManifest
      progress(o, 'write', outputs.length, sources.length, 'files')
      const verification = await verifyExport(staged, o)
      for (const f of sources) await assertSource(f.path, stamps.get(f.path))
      if (!verification.passed)
        throw new VBoxKitError(
          'VERIFICATION_FAILED',
          'Failed ' + verification.checks[0].name + ' before publication',
          undefined,
          verification,
        )
      for (const f of outputs) {
        if ((await digest(f.path, o)).sha256 !== f.sha256) fail('VERIFICATION_FAILED', 'Staged file changed')
      }
      for (const f of sources) {
        await assertSource(f.path, stamps.get(f.path))
        if ((await digest(f.path, o)).sha256 !== f.sha256)
          fail('SOURCE_CHANGED', 'Source changed before commit')
      }
      for (const f of sources) await assertSource(f.path, stamps.get(f.path))
      const manifest = {
        ...staged,
        destination: dest,
        outputs: outputs.map((f) => ({ ...f, path: join(dest, basename(f.path)) })),
      }
      return freeze({ manifest, verification }) as unknown as ExportResult<K>
    },
  )
}

export async function writeRecording(
  arg: RecordingInput,
  options: OutputOptions & LogOptions,
): Promise<ExportResult<'recording'>> {
  const o = { ...options }
  return io(async () => write('recording', await fromInput(arg, o), null, o))
}
export async function trim(
  arg: RecordingInput | Recording,
  r: RangeMs,
  options: CutOptions & LogOptions,
): Promise<ExportResult<'trim'>> {
  range(r)
  const interval = { startMs: quant(r.startMs), endMs: quant(r.endMs) }
  const o = { ...options }
  return io(async () => write('trim', await fromInput(arg, o), interval, o))
}
export async function exportLap(lap: RecordedCompleteLap, options: CutOptions): Promise<ExportResult<'lap'>> {
  const { source, measured } = measuredLap(lap)
  return io(() => write('lap', source, { startMs: lap.startMs, endMs: lap.endMs }, { ...options }, measured))
}
export async function exportReferenceLap(
  lap: RecordedCompleteLap,
  o: ReferenceOptions,
): Promise<ExportResult<'reference'>> {
  measuredLap(lap)
  input(o.profile === 'vbox-laptimer-ref/1' && /\.ref$/i.test(destination(o)))
  fail('UNSUPPORTED_FORMAT', 'Reference encoding awaits verified hardware fixtures')
}
