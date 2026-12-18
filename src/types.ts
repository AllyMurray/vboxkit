// Private fields exclude object literals and spread copies. Runtime identity is also required.
export {}
declare class RecordingIdentity {
  private constructor()
  private readonly recordingBrand: void
}
declare class SourceIdentity {
  private constructor()
  private readonly sourceBrand: void
}
declare class LapIdentity {
  private constructor()
  private readonly lapBrand: void
}
declare class RecordedIdentity {
  private constructor()
  private readonly recordedBrand: void
}

export type BreakReason = 'gap' | 'reset' | 'invalid' | 'source' | 'segment' | 'conflict'
export interface Continuity {
  /** Separation from the preceding row. Retain even at a batch or window boundary. */
  readonly breakBefore: BreakReason | null
}

export interface IOOptions {
  readonly signal?: AbortSignal
  readonly onProgress?: (event: ProgressEvent) => void
}
export interface ProgressEvent {
  readonly phase: 'scan' | 'inspect' | 'read' | 'validate' | 'write' | 'verify'
  /** Per phase, in the stated unit. Unknown totals stay null. */
  readonly completed: number
  readonly total: number | null
  readonly unit: 'files' | 'bytes'
}

/** Pick one source. Explicit lists never trigger directory traversal. */
export type DiscoverySource =
  | { readonly directory: string; readonly recursive?: boolean; readonly files?: never }
  | { readonly files: readonly string[]; readonly directory?: never; readonly recursive?: never }
export interface Discovery {
  readonly recordings: readonly RecordingFiles[]
  readonly issues: readonly RecordingIssue[]
}
export interface RecordingFiles {
  readonly logPath: string
  /** The complete candidate allowlist. Empty means log only. */
  readonly videoCandidates: readonly string[]
}
/** A path permits sibling lookup. Pass RecordingFiles to restrict candidates. */
export type RecordingInput = string | RecordingFiles

export interface RecordingIssue {
  readonly code:
    | 'MISSING_VIDEO'
    | 'AMBIGUOUS_VIDEO'
    | 'ORPHAN_VIDEO'
    | 'NO_VIDEO_TIMING'
    | 'TIME_GAP'
    | 'CLOCK_RESET'
    | 'UNKNOWN_DATE'
    | 'INVALID_VALUE'
    | 'INVALID_ROW'
    | 'INVALID_LOG'
    | 'UNSUPPORTED_FORMAT'
    | 'INVALID_VIDEO_TIMING'
  readonly message: string
  readonly path?: string
  /** One-based source line, if known. */
  readonly line?: number
  readonly sampleIndex?: number
  readonly fileIndex?: number
}
export interface Channel {
  /** Zero-based column number, unique even for duplicate names. */
  readonly index: number
  readonly name: string
  readonly unit: string | null
  /** Unknown fields require position consent. */
  readonly sensitivity: 'position' | 'non-position' | 'unknown'
  /** Use unknown when the log does not identify a channel’s origin. */
  readonly origin: 'standard' | 'can' | 'custom' | 'unknown'
}
/** Only explicitly recorded properties. No inferred frequency or serial number. */
export interface DeviceMetadata {
  readonly model: string | null
  readonly firmware: string | null
  readonly nominalRateHz: number | null
}
export interface GpsQuality {
  /** No guess from the satellite count alone. */
  readonly valid: boolean | null
  readonly horizontalAccuracyM: number | null
  readonly hdop: number | null
}
/** Sensitive full input. May contain locations, identifiers and free text. */
export interface SourceLog {
  /** Byte input keeps an independent copy. Decoded strings cannot recover file bytes. */
  readonly original:
    | { readonly kind: 'bytes'; readonly bytes: Uint8Array }
    | { readonly kind: 'text'; readonly text: string }
  /** Includes unrecognised and repeated sections in file order. */
  readonly sections: readonly SourceSection[]
}
export interface SourceSection {
  readonly name: string
  /** One-based line containing the section heading. */
  readonly line: number
}
export interface SourceRow {
  readonly line: number
  /** Original unrounded tokens in column order, including time and video references. */
  readonly fields: readonly string[]
}
export interface LogOptions {
  /** Verified UTC day of the first usable row, YYYY-MM-DD. Overrides log date. */
  readonly utcDate?: string
  /** Default UTF-8. Used for byte and file inputs only. */
  readonly encoding?: 'utf-8' | 'latin1'
  /** Optional positive threshold for flagging adjacent sample gaps. */
  readonly gapThresholdMs?: number
}
export interface InspectOptions extends LogOptions, IOOptions {}
/** Source retention is explicit, sensitive and restricted to whole-log reads. */
export type TelemetryOptions = LogOptions & {
  /** Numeric extras by original column index. Defaults to none.
   * Without location consent, only confirmed non-position extras are exposed. */
  readonly extraChannels?: readonly number[] | 'all'
} & (
    | {
        readonly includeSource?: false
        /** Defaults to false. No position or gate coordinates without consent. */
        readonly includePosition?: boolean
        /** Half-open window relative to the original first valid row. */
        readonly startMs?: number
        readonly endMs?: number
      }
    | {
        readonly includeSource: true
        readonly includePosition: true
        readonly startMs?: never
        readonly endMs?: never
      }
  )
export type ReadOptions = TelemetryOptions & IOOptions
/** Describes the full log, including when only a window was requested. */
export interface LogSummary {
  readonly device: DeviceMetadata
  readonly channels: readonly Channel[]
  readonly sampleCount: number
  readonly dateSource: 'log' | 'caller' | 'unknown'
  readonly firstUtcMs: number | null
  readonly lastUtcMs: number | null
  /** Elapsed time of the last usable row. Unknown after an unresolved reset. */
  readonly lastElapsedMs: number | null
}
export interface RecordingInfo {
  readonly files: RecordingFiles
  readonly summary: LogSummary
  readonly segments: readonly VideoSegment[]
  /** All log and media diagnostics. */
  readonly issues: readonly RecordingIssue[]
}
export type VideoSegment = {
  /** Original avifileindex. Missing segments never shift other indices. */
  readonly fileIndex: number
  /** Inclusive observed sample bounds on the original log clock. */
  readonly firstElapsedMs: number | null
  readonly lastElapsedMs: number | null
  readonly candidates: readonly string[]
} & (
  | { readonly status: 'matched'; readonly path: string }
  | { readonly status: 'missing' | 'ambiguous'; readonly path: null }
)
/** One snapshot, with no open file handle or close step. */
export interface Recording extends RecordingInfo, RecordingIdentity {
  readonly telemetry: RecordingTelemetry
  readonly interpretation: LogInterpretation
}
/** Only openRecording issues a link to the recording's immutable source snapshot. */
export interface RecordingTelemetry extends Telemetry, SourceIdentity {}
export interface Telemetry {
  /** Opaque local correlation key. It cannot prove identity. */
  readonly sessionId: string
  /** Null unless full source retention was requested. */
  readonly source: SourceLog | null
  readonly summary: LogSummary
  readonly gates: readonly Gate[]
  /** File order. Only rows in the requested window, if specified. */
  readonly samples: readonly Sample[]
  /** Log diagnostics only. */
  readonly issues: readonly RecordingIssue[]
}
export interface Position {
  readonly latitude: number
  /** Decimal degrees, positive east. */
  readonly longitude: number
}
/** Only returned with includePosition. */
export interface Gate {
  readonly kind: 'start' | 'split' | 'finish' | 'other'
  readonly label: string
  /** Original four numeric fields in file order, before unit conversion. */
  readonly rawEndpoints: readonly [number, number, number, number]
  readonly from: Position
  readonly to: Position
}
export interface Sample extends Continuity {
  /** Zero-based usable row index in the complete log. */
  readonly index: number
  /** From the first usable row. Unknown after an unresolved clock reset. */
  readonly elapsedMs: number | null
  readonly timeOfDayMs: number
  /** Unix epoch milliseconds, or null without a reliable UTC anchor. */
  readonly utcMs: number | null
  readonly speedKmh: number | null
  readonly headingDegrees: number | null
  readonly altitudeM: number | null
  readonly satellites: number | null
  readonly gpsQuality: GpsQuality
  /** Null unless includeSource is true. Never estimate timing from raw tokens. */
  readonly sourceRow: SourceRow | null
  readonly position: Position | null
  /** Requires trustworthy timing but does not require the video on disk. */
  readonly video: VideoTime | null
  readonly extra: Readonly<Partial<Record<number, number | null>>>
}
export interface VideoTime {
  readonly fileIndex: number
  /** Offset within the referenced VBOX video. */
  readonly localMs: number
}
export interface VideoPosition extends VideoTime {
  readonly path: string
}

/** A segment from any camera. Its local clock begins at zero. */
export interface MediaSegment {
  readonly startUtcMs: number | null
  readonly durationMs: number
  readonly offsetMs: number
}
export interface AlignedSample extends Continuity {
  /** Indices into the original input arrays, both zero-based. */
  readonly sourceIndex: number
  readonly segmentIndex: number
  readonly localMs: number
  readonly playbackMs: number
  readonly sample: Sample
}
export type AlignmentIssue =
  | { readonly code: 'UNANCHORED_SEGMENT'; readonly segmentIndex: number }
  | { readonly code: 'UNANCHORED_LOG' | 'NO_OVERLAP'; readonly sourceIndex: number }
  /** Closed conflict interval, including a single shared instant. */
  | {
      readonly code: 'OVERLAPPING_LOGS'
      readonly sourceIndices: readonly number[]
      readonly segmentIndex: number
      readonly startUtcMs: number
      readonly endUtcMsInclusive: number
    }
export interface Alignment {
  readonly segments: readonly MediaSegment[]
  /** Ordered by playbackMs. No rows are synthesised for gaps or conflicts. */
  readonly samples: readonly AlignedSample[]
  readonly issues: readonly AlignmentIssue[]
}
export type SampleQuery =
  | { readonly clock: 'elapsed'; readonly elapsedMs: number }
  | { readonly clock: 'utc'; readonly utcMs: number }
  | ({ readonly clock: 'video' } & VideoTime)
export interface PlaybackQuery {
  readonly clock: 'playback'
  readonly playbackMs: number
}
export interface LookupOptions {
  /** Exact by default. Nearest within tolerance, earlier on an equal distance. */
  readonly toleranceMs?: number
}
export type LookupMiss = {
  readonly matched: false
  readonly reason:
    | 'NO_UTC'
    | 'NO_VIDEO_TIMING'
    | 'OUT_OF_RANGE'
    | 'GAP'
    | 'AMBIGUOUS_TIME'
    | 'OUTSIDE_TOLERANCE'
}
export interface SampleMatch {
  readonly matched: true
  readonly sample: Sample
  /** Selected sample time minus requested time in the query clock. */
  readonly deltaMs: number
}
export type SampleResult = SampleMatch | LookupMiss
export type PlaybackResult = (SampleMatch & AlignedSample) | LookupMiss
export type VideoResult =
  | (SampleMatch & { readonly position: VideoPosition })
  | LookupMiss
  | {
      readonly matched: false
      readonly reason: 'MISSING_VIDEO' | 'AMBIGUOUS_VIDEO'
      readonly fileIndex: number
    }

export type VBoxKitErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_RANGE'
  | 'INVALID_LOG'
  | 'UNSUPPORTED_FORMAT'
  | 'IO_ERROR'
  | 'ABORTED'
  | 'INSUFFICIENT_DATA'
  | 'INCOMPATIBLE_LAYOUT'
  | 'SOURCE_MISMATCH'
  | 'SOURCE_CHANGED'
  | 'OUTPUT_EXISTS'
  | 'UNSAFE_DESTINATION'
  | 'MISSING_MEDIA'
  | 'UNSUPPORTED_CUT'
  | 'VERIFICATION_FAILED'
  | 'INVALID_MANIFEST'
  | 'UNSUPPORTED_FILESYSTEM'
  | 'INVALID_HANDLE'
export class VBoxKitError extends Error {
  constructor(
    readonly code: VBoxKitErrorCode,
    message: string,
    options?: ErrorOptions,
    readonly verification?: VerificationReport,
  ) {
    super(message, options)
    this.name = 'VBoxKitError'
  }
}

// Reading, streaming and validation
export interface RecordingMetadata {
  readonly device: DeviceMetadata
  readonly channels: readonly Channel[]
  readonly gates: readonly Gate[]
  readonly videoBaseName: string | null
  readonly issues: readonly RecordingIssue[]
}
export type MetadataOptions = InspectOptions & { readonly includePosition?: boolean }
export type StreamOptions = LogOptions &
  IOOptions & {
    readonly startMs?: number
    readonly endMs?: number
    readonly includePosition?: boolean
    readonly extraChannels?: readonly number[] | 'all'
    readonly batchSize?: number
    readonly includeSource?: never
  }
export type StreamEvent =
  | { readonly kind: 'metadata'; readonly metadata: RecordingMetadata }
  | { readonly kind: 'samples'; readonly samples: readonly Sample[] }
  | { readonly kind: 'issue'; readonly issue: RecordingIssue }
  | { readonly kind: 'end'; readonly summary: LogSummary }
export interface ValidationReport {
  readonly usableLog: boolean
  readonly video: 'complete' | 'incomplete' | 'absent' | 'unverified'
  readonly utc: 'complete' | 'partial' | 'unknown'
  readonly issues: readonly RecordingIssue[]
}

// The analysis functions accept compatible data from other loggers.
export interface AnalysisSample extends Continuity {
  readonly index: number
  readonly elapsedMs: number | null
  readonly position: Position | null
  readonly speedKmh: number | null
  readonly headingDegrees: number | null
  readonly gpsQuality: GpsQuality
  readonly extra?: Readonly<Partial<Record<number, number | null>>>
}
export interface Session {
  readonly samples: readonly AnalysisSample[]
  readonly gates: readonly TimingLine[]
  /** Adapters supply breakBefore on each row. No file access is implied. */
  readonly sessionId?: string
}
export interface TimingLine {
  readonly kind: 'start' | 'split' | 'finish' | 'other'
  readonly label: string
  readonly from: Position
  readonly to: Position
  readonly directionDegrees?: number
}
export type DirectedLine<K extends 'start' | 'split' | 'finish'> = TimingLine & {
  readonly kind: K
  readonly directionDegrees: number
}
export interface RangeMs {
  readonly startMs: number
  readonly endMs: number
}
export interface LayoutDefinition {
  /** Stable identifier for the exact layout, direction and timing lines. */
  readonly id: string
  readonly name: string
  readonly start: DirectedLine<'start'>
  readonly splits?: readonly DirectedLine<'split'>[]
  /** If absent, return to the start line to complete a lap. */
  readonly finish?: DirectedLine<'finish'>
  readonly referenceLap?: RangeMs
}
export interface Circuit {
  /** Derived from ordered route, direction and timing geometry. Recomputed before use. */
  readonly layoutDigest: string
  readonly id: string
  readonly name: string
  readonly route: readonly Position[]
  readonly lengthM: number
  readonly start: DirectedLine<'start'>
  readonly finish: DirectedLine<'finish'> | null
  readonly splits: readonly DirectedLine<'split'>[]
}
export type CircuitMatch =
  | { readonly status: 'confirmed'; readonly circuit: Circuit }
  | { readonly status: 'ambiguous'; readonly candidates: readonly Circuit[] }
  | { readonly status: 'unknown'; readonly reason: 'NO_MATCH' | 'NO_POSITION' }
export interface Corner {
  readonly circuitId: string
  readonly layoutDigest: string
  readonly entryM: number
  readonly apexM: number
  readonly exitM: number
  readonly direction: 'left' | 'right'
}
export interface Crossing {
  readonly line: TimingLine
  readonly elapsedMs: number
  readonly beforeIndex: number
  readonly afterIndex: number
  readonly interpolated: boolean
}
export interface ResolvedTiming {
  readonly maxGapMs: number
  readonly minLapMs: number
  readonly directionToleranceDegrees: number
  readonly pitRanges: readonly RangeMs[]
}
export interface TimingOptions {
  /** Confirmed pit intervals on the original elapsed clock. Default empty. */
  readonly pitRanges?: readonly RangeMs[]
  /** Defaults to 45 degrees either side of the required travel direction. */
  readonly directionToleranceDegrees?: number
  /** Upper bound for estimating a crossing between two valid fixes. */
  readonly maxGapMs?: number
  readonly minLapMs?: number
}

// Lap timing
/** Runtime retains a private snapshot. The public object does not embed the session. */
export type Lap = LapIdentity &
  RangeMs & {
    readonly sessionId: string
    readonly circuitId: string
    readonly layoutDigest: string
    readonly index: number
  } & (
    | {
        readonly complete: true
        readonly durationMs: number
        readonly crossings: readonly [Crossing, Crossing, ...Crossing[]]
      }
    | {
        readonly complete: false
        readonly durationMs: null
        readonly crossings: readonly Crossing[]
        readonly reason: 'PARTIAL' | 'GAP' | 'MISSED_GATE' | 'PIT'
      }
  )
export type CompleteLap = Extract<Lap, { readonly complete: true }>
/** Only laps from a live RecordingTelemetry qualify for file export. */
export type RecordedLap = Lap & RecordedIdentity
export type RecordedCompleteLap = CompleteLap & RecordedIdentity
export interface Sector {
  readonly index: number
  readonly lap: Lap
  /** Null when a boundary cannot be established. */
  readonly range: RangeMs | null
  readonly durationMs: number | null
}
export interface SessionSummary {
  readonly total: number
  readonly complete: number
  readonly fastest: CompleteLap | null
  readonly meanMs: number | null
  readonly standardDeviationMs: number | null
}
/** Retain file provenance when all laps came from the same opened recording. */
export interface RecordedSessionSummary extends SessionSummary {
  readonly fastest: RecordedCompleteLap | null
}
export interface IdealLap {
  readonly circuitId: string
  readonly layoutDigest: string
  readonly durationMs: number
  /** Every selected sector points back to a measured source interval. */
  readonly sectors: readonly (Sector & {
    readonly lap: CompleteLap
    readonly durationMs: number
    readonly range: RangeMs
  })[]
}

// Performance analysis
export type ComparisonOptions = {
  readonly alignment?: 'position' | 'distance' | 'time'
  readonly maxGapMs?: number
}
export interface LapPair {
  readonly reference: CompleteLap
  readonly candidate: CompleteLap
}
/** Original session indices. Equal for an observed fix, otherwise the adjacent pair. */
export interface SampleBracket {
  readonly beforeIndex: number
  readonly afterIndex: number
}
export type LapPoint = Continuity & {
  /** Position and distance use metres. Time uses milliseconds. Each side is relative to its lap start. */
  readonly x: number
} & (
    | { readonly referenceMs: number; readonly referenceFixes: SampleBracket }
    | { readonly referenceMs: null; readonly referenceFixes: null }
  ) &
  (
    | { readonly candidateMs: number; readonly candidateFixes: SampleBracket }
    | { readonly candidateMs: null; readonly candidateFixes: null }
  )
export interface LapAlignment extends LapPair {
  readonly axis: 'position' | 'distance' | 'time'
  readonly points: readonly LapPoint[]
}
export interface LapComparison extends LapPair {
  readonly axis: 'position' | 'distance' | 'time'
  readonly finishDeltaMs: number
  readonly points: readonly (LapPoint & {
    /** Candidate minus reference, only at comparable track points. */
    readonly deltaMs: number | null
    readonly speedDeltaKmh: number | null
  })[]
}
export interface CornerAnalysis {
  readonly entryKmh: number | null
  readonly minimumKmh: number | null
  readonly apexKmh: number | null
  readonly exitKmh: number | null
  readonly durationMs: number | null
}
export type ChannelCalculation =
  | 'longitudinalG'
  | 'lateralG'
  | 'combinedG'
  | 'distanceM'
  | {
      readonly name: string
      readonly unit: string
      readonly calculate: (sample: AnalysisSample) => number | null
    }
export interface ChannelSeries {
  readonly name: string
  readonly unit: string | null
  readonly points: readonly {
    readonly breakBefore: BreakReason | null
    readonly sampleIndex: number
    readonly elapsedMs: number | null
    readonly value: number | null
  }[]
}
export interface ChannelSummary {
  readonly count: number
  readonly missing: number
  readonly min: number | null
  readonly max: number | null
  readonly mean: number | null
  readonly histogram: readonly {
    readonly lower: number
    readonly upper: number
    readonly count: number
  }[]
}

// New, exclusive destinations. Verification and publication are mandatory.
export interface OutputOptions extends IOOptions {
  /** New package directory outside all protected source trees.
   * Each tree starts at the resolved parent of the log or a selected source video.
   * The destination parent must exist. No overwrites, symlink traversal or aliases. */
  readonly destination: string
  readonly overwrite?: never
  /** Default required. A log-only package deliberately contains no video. */
  readonly media?: 'required' | 'log-only'
}
export interface CutOptions extends OutputOptions {
  /** Default exact. Expansion requires explicit consent. Never contract a range. */
  readonly boundary?: 'exact' | 'expand'
}
export interface ReferenceOptions extends IOOptions {
  /** New .ref file under an existing parent outside all protected source trees.
   * The profile version is a VBoxKit identifier. */
  readonly destination: string
  readonly profile: 'vbox-laptimer-ref/1'
  readonly overwrite?: never
}
/** Persistent path and content evidence. Live filesystem identity is checked at commit.
 * Reverification cannot distinguish byte-identical replacements at the same path. */
export interface FileDigest {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
}
export type LogFile = FileDigest & { readonly role: 'log' }
export type VideoFile = FileDigest & {
  readonly role: 'video'
  readonly fileIndex: number
}
export type ReferenceFile = FileDigest & { readonly role: 'reference' }
export interface SegmentMap {
  readonly sourceIndex: number
  readonly outputIndex: number
  /** Half-open ranges on the respective file-local clocks. */
  readonly sourceLocal: RangeMs
  readonly outputLocal: RangeMs
  /** Actual physical coverage on the original log clock. */
  readonly elapsed: RangeMs
}
export interface LogInterpretation {
  readonly encoding: 'utf-8' | 'latin1'
  readonly firstUtcDate: string | null
  readonly dateSource: 'log' | 'caller' | 'unknown'
  readonly gapThresholdMs: number | null
}
export interface ManifestBase {
  readonly version: 1
  readonly destination: string
  readonly sourceType: 'file'
  readonly interpretation: LogInterpretation
}
export type PackageFiles =
  | {
      readonly media: 'required'
      readonly sources: readonly [LogFile, VideoFile, ...VideoFile[]]
      readonly outputs: readonly [LogFile, VideoFile, ...VideoFile[]]
      readonly segments: readonly [SegmentMap, ...SegmentMap[]]
    }
  | {
      readonly media: 'log-only'
      readonly sources: readonly [LogFile]
      readonly outputs: readonly [LogFile]
      readonly segments: readonly []
    }
export interface RowEvidence {
  /** Inclusive original sample indices retained in the output log. */
  readonly firstIndex: number
  readonly lastIndex: number
  readonly firstElapsedMs: number
  readonly lastElapsedMs: number
}
export interface LapEvidence {
  readonly layoutDigest: string
  readonly lapIndex: number
  readonly start: Crossing
  readonly finish: Crossing
  readonly splits: readonly Crossing[]
  readonly timing: ResolvedTiming
}
export interface CutEvidence {
  readonly boundary: 'exact' | 'expand'
  /** Requested logical interval and actual selection on the original clock. */
  readonly requested: RangeMs
  readonly actual: RangeMs
  /** Extra support fixes are evidence, never additional lap time. */
  readonly rows: RowEvidence
}
export type ExportManifest = ManifestBase &
  (
    | (PackageFiles & {
        readonly kind: 'recording'
        readonly profile: 'vbo-copy/1'
        readonly requested: null
        readonly actual: null
      })
    | (PackageFiles & CutEvidence & { readonly kind: 'trim'; readonly profile: 'vbo-cut/1' })
    | (PackageFiles &
        CutEvidence & { readonly kind: 'lap'; readonly profile: 'vbo-cut/1'; readonly measured: LapEvidence })
    | {
        readonly kind: 'reference'
        readonly profile: 'vbox-laptimer-ref/1'
        readonly media: 'reference'
        readonly measured: LapEvidence
        readonly sources: readonly [LogFile]
        readonly outputs: readonly [ReferenceFile]
        readonly segments: readonly []
        readonly requested: RangeMs
        readonly actual: RangeMs
      }
  )
export type CheckName =
  | 'manifest'
  | 'sources'
  | 'files'
  | 'timing'
  | 'references'
  | 'playback'
  | 'reference-format'
export type PassedCheck<N extends CheckName> = {
  readonly name: N
  readonly status: 'passed'
  readonly detail: string
}
export type VerificationCheck = {
  readonly name: CheckName
  readonly status: 'passed' | 'failed'
  readonly detail: string
}
export type BaseChecks = readonly [
  PassedCheck<'manifest'>,
  PassedCheck<'sources'>,
  PassedCheck<'files'>,
  PassedCheck<'timing'>,
  PassedCheck<'references'>,
]
export type Verified = { readonly passed: true } & (
  | { readonly media: 'required'; readonly checks: readonly [...BaseChecks, PassedCheck<'playback'>] }
  | { readonly media: 'log-only'; readonly checks: BaseChecks }
  | {
      readonly media: 'reference'
      readonly checks: readonly [...BaseChecks, PassedCheck<'reference-format'>]
    }
)
export type VerificationReport =
  | Verified
  | {
      readonly passed: false
      /** A failure always identifies at least one failed check. */
      readonly checks: readonly [VerificationCheck & { readonly status: 'failed' }, ...VerificationCheck[]]
    }
export type ExportResult<K extends ExportManifest['kind'] = ExportManifest['kind']> = {
  [M in ExportManifest['media']]: {
    readonly manifest: Extract<ExportManifest, { kind: K; media: M }>
    readonly verification: Extract<Verified, { media: M }>
  }
}[K extends 'reference' ? 'reference' : 'required' | 'log-only']
