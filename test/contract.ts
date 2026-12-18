import {
  alignTelemetry,
  discoverRecordings,
  inspectRecording,
  openRecording,
  parseTelemetry,
  readTelemetry,
  sampleAt,
  videoAt,
  type Sample,
  type RecordingFiles,
  type MediaSegment,
} from 'vboxkit'

const scan = await discoverRecordings({ directory: '.', recursive: true })
const files: RecordingFiles = scan.recordings[0] ?? { logPath: 'run.vbo', videoCandidates: [] }
const summary = await inspectRecording(files)
const run = await openRecording(files)
const data = await readTelemetry(files.logPath)
const raw = parseTelemetry(new Uint8Array(1), { encoding: 'latin1' })
const segments: MediaSegment[] = [{ startUtcMs: null, durationMs: 100, offsetMs: 0 }]
const view = alignTelemetry([run.telemetry, data, raw], segments)
const hit = sampleAt(view, { clock: 'playback', playbackMs: 0 })
if (hit.matched) {
  const local: number = hit.localMs
  const rawSample: Sample = hit.sample
  // @ts-expect-error Speed can be unknown even on a successful lookup
  const speed: number = rawSample.speedKmh
  // @ts-expect-error Position is private by default and can be absent
  const lat: number = rawSample.position.latitude
} else {
  // @ts-expect-error A failed lookup has no sample
  hit.sample
}
const seek = videoAt(run, { clock: 'utc', utcMs: 1000 })
if (seek.matched) {
  const path: string = seek.position.path
  const target: number = seek.position.localMs
} else if (seek.reason === 'MISSING_VIDEO') {
  const missing: number = seek.fileIndex
}
// @ts-expect-error A file list cannot also trigger directory traversal
discoverRecordings({ directory: '.', files: [] })
// @ts-expect-error File time alone is ambiguous across clips
sampleAt(data, { clock: 'video', localMs: 100 })
// @ts-expect-error A log does not have an external playback timeline
sampleAt(data, { clock: 'playback', playbackMs: 10 })
// @ts-expect-error The camera timeline needs its playback clock
sampleAt(view, { clock: 'elapsed', elapsedMs: 10 })
// @ts-expect-error An inspected log has no loaded sample index
videoAt(summary, { clock: 'elapsed', elapsedMs: 10 })
// @ts-expect-error A sample cannot be combined with an unrelated recording
videoAt(run, data.samples[0]!)
// @ts-expect-error A lookup must be checked before using the path
seek.position.path
// @ts-expect-error A readonly source cannot be modified
run.telemetry.samples.push(data.samples[0]!)
// @ts-expect-error Each camera clip needs its own anchor or an explicit null
alignTelemetry([data], [{ offsetMs: 0, durationMs: 100 }])

// Draft 3. Retaining raw inputs requires consent for the entire log.
const retained = await readTelemetry('run.vbo', {
  includePosition: true,
  includeSource: true,
  extraChannels: 'all',
})
if (retained.source?.original.kind === 'bytes') {
  const bytes: Uint8Array = retained.source.original.bytes
}
const channel = retained.summary.channels.find((item) => item.origin === 'can')
if (channel) {
  const raw: string | undefined = retained.samples[0]?.sourceRow?.fields[channel.index]
}
// @ts-expect-error Preserving the raw log necessarily includes position fields
parseTelemetry('text', { includeSource: true })
// @ts-expect-error A bounded read cannot silently retain the full source
openRecording('run.vbo', { includePosition: true, includeSource: true, startMs: 2000 })
// @ts-expect-error Missing fix quality remains unknown
const valid: boolean = retained.samples[0]!.gpsQuality.valid

// Draft 4. All 30 functions in the first release, with safe output contracts.
import {
  detectLaps,
  detectCircuit,
  createIdealLap,
  compareLaps,
  streamTelemetry,
  trim,
  exportLap,
  verifyExport,
  writeRecording,
  type Circuit,
  type CompleteLap,
  type Lap,
  type ExportResult,
} from 'vboxkit'
declare const track: Circuit
declare const unknownLap: Lap
declare const timed: CompleteLap
declare const receipt: ExportResult
const timing = detectLaps(run.telemetry, track)
const eligible = timing.filter((lap) => lap.complete)
const fastestSectors = createIdealLap(eligible)
const selected = detectCircuit(raw, [track])
if (selected.status === 'confirmed') detectLaps(data, selected.circuit)
declare const measured: import('vboxkit').RecordedCompleteLap
const out = await exportLap(measured, { destination: './new-output' })
const success: true = out.verification.passed
await verifyExport(receipt.manifest)
// @ts-expect-error Never allow overwriting an existing destination
writeRecording(files, { destination: './copy', overwrite: true })
// @ts-expect-error All exports require a new destination
exportLap(measured, {})
// @ts-expect-error Incomplete laps cannot be exported as measured laps
exportLap(unknownLap, { destination: './new' })
// @ts-expect-error A composite lap cannot stand in for a measured lap
exportLap(fastestSectors!, { destination: './new' })
// @ts-expect-error Only compare eligible laps
compareLaps(unknownLap, timed)
// @ts-expect-error Trimming cannot omit a range boundary
trim(files, { startMs: 5 }, { destination: './new' })
// @ts-expect-error The incremental reader must not retain the full source
streamTelemetry('run.vbo', { includeSource: true })
// @ts-expect-error A circuit match must be confirmed
selected.circuit

// Draft 5. Provenance, verified output and timing boundaries.
import {
  createCircuit,
  exportReferenceLap,
  type ExportManifest,
  type Verified,
  type VerificationReport,
  type Recording,
  type AnalysisSample,
  type LapEvidence,
  type ChannelSeries,
  type RecordedCompleteLap,
  type RecordingTelemetry,
} from 'vboxkit'
declare const other: Recording
const measuredFromRun = detectLaps(run.telemetry, track, { pitRanges: [{ startMs: 0, endMs: 750 }] })
const firstMeasured = measuredFromRun.find((l) => l.complete)
if (firstMeasured) {
  await exportLap(firstMeasured, { destination: './new-lap' })
  await exportReferenceLap(firstMeasured, { destination: './new.ref', profile: 'vbox-laptimer-ref/1' })
}
// @ts-expect-error A copy cannot be used to pair a recording with unrelated telemetry
videoAt({ ...run, telemetry: other.telemetry }, { clock: 'elapsed', elapsedMs: 0 })
// @ts-expect-error A recording handle and lap must never be supplied independently
exportLap(other, measured, { destination: './outputs' })
// @ts-expect-error An adapter cannot mint an exportable measured lap
exportLap(timed, { destination: './fake' })
// @ts-expect-error A copied bound lap loses its private identity
exportReferenceLap({ ...measured, endMs: 1 }, { destination: './new.ref', profile: 'vbox-laptimer-ref/1' })
const fabricated: RecordedCompleteLap = {
  sessionId: 'made-up',
  circuitId: 'bad',
  layoutDigest: 'bad',
  index: 0,
  startMs: 5,
  endMs: 1,
  durationMs: 3,
  complete: true,
  // @ts-expect-error A caller cannot forge a measured lap with empty evidence
  crossings: [],
}
// @ts-expect-error A copied recording snapshot must not grant export rights
const bogusSource: RecordingTelemetry = { ...run.telemetry }
// @ts-expect-error A split is not a start gate
createCircuit(data, { id: 'id', name: 'name', start: { ...track.start, kind: 'split' } })
// @ts-expect-error Invalid manifest from Draft 4
verifyExport({ kind: 'lap', destination: './fake', sources: [], outputs: [], requested: null, actual: null })
const contradiction: Verified = {
  passed: true,
  media: 'required',
  // @ts-expect-error A failed check cannot appear in a passing report
  checks: [{ name: 'files', status: 'failed', detail: 'wrong hash' }],
}
// @ts-expect-error A passing report needs evidence
const missingChecks: VerificationReport = { passed: true, media: 'log-only', checks: [] }
// @ts-expect-error A reference requires an explicit output profile
exportReferenceLap(measured, { destination: './lap.ref' })
// @ts-expect-error Exports always require input files
const badSources: ExportManifest = { ...out.manifest, sources: [] }
// @ts-expect-error Empty output inventories are forbidden
const badFiles: ExportManifest = { ...out.manifest, outputs: [] }
// @ts-expect-error A measured lap requires a time interval
const badRange: ExportManifest = { ...out.manifest, requested: null }
// @ts-expect-error Lap results must not carry the raw input session
measured.session.samples
// @ts-expect-error Brand constructors are not public runtime exports
import { RecordingIdentity } from 'vboxkit'
declare const curve: ChannelSeries
const markers = [data.samples[0]?.breakBefore, view.samples[0]?.breakBefore, curve.points[0]?.breakBefore]
const successCheck: true = out.verification.passed
const lapKind: 'lap' = out.manifest.kind
if (out.manifest.media === 'required') {
  const exists: number = out.manifest.segments[0].sourceIndex
}

// Preserve provenance through common consumer operations.
import { summariseSession } from 'vboxkit'
const best = summariseSession(detectLaps(run.telemetry, track)).fastest
if (best) {
  await exportLap(best, { destination: './fastest' })
  await exportReferenceLap(best, { destination: './best.ref', profile: 'vbox-laptimer-ref/1' })
}
const externalBest = summariseSession(detectLaps(data, track)).fastest
if (externalBest) {
  // @ts-expect-error A summary cannot convert an external session to an exportable recording
  exportLap(externalBest, { destination: './unbound' })
}

import type { LapPoint, BaseChecks } from 'vboxkit'
declare const point: LapPoint
declare const base: BaseChecks
if (point.referenceMs !== null) {
  const index: number = point.referenceFixes.beforeIndex
}
const validLogCheck: Verified = { passed: true, media: 'log-only', checks: base }
// @ts-expect-error Media verification cannot omit playback
const noPlayback: Verified = { passed: true, media: 'required', checks: base }
// @ts-expect-error Reference verification cannot omit format validation
const noFormat: Verified = { passed: true, media: 'reference', checks: base }
// @ts-expect-error A timed observation requires source evidence
const noBrackets: LapPoint = {
  x: 0,
  breakBefore: null,
  referenceMs: 1,
  referenceFixes: null,
  candidateMs: null,
  candidateFixes: null,
}
