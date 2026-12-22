# VBoxKit

VBoxKit is a TypeScript library for reading Racelogic VBOX logs, synchronising video, measuring laps and exporting verified copies. The public API is ESM for Node.js 22+ and Bun. There are no runtime npm dependencies.

[Documentation](https://allymurray.github.io/vboxkit/) · [Quick start](https://allymurray.github.io/vboxkit/getting-started/quick-start/) · [API reference](https://allymurray.github.io/vboxkit/api/) · [Examples](https://allymurray.github.io/vboxkit/examples/sectors/)

## Install

Install [VBoxKit from npm](https://www.npmjs.com/package/vboxkit) with your package manager.

```sh
npm install vboxkit
```

```sh
bun add vboxkit
```

You can read telemetry and analyse laps as soon as the package is installed. For video operations, make FFmpeg and ffprobe available on your PATH.

```js
import { readTelemetry } from 'vboxkit'

const log = await readTelemetry('./input/Run.vbo')
console.log(log.samples.length)
```

## Compatibility

Automated tests use synthetic telemetry and generated video. Additional checks on copied recorder files covered log parsing, single-segment trimming and video lookup in Circuit Tools. Device compatibility, visual synchronisation and cuts across inconsistent video joins remain unverified. Use disposable copies when evaluating exports.

## Build and test from source

Use the Bun release pinned in `.bun-version`, Node.js 24 and a C compiler. The test suite also requires FFmpeg with libx264 and AAC encoding, plus ffprobe. Run these commands from this directory.

```sh
bun install --frozen-lockfile
bun run check
bun run lint
bun run test
bun run test:node
bun run test:package
```

The build produces `dist/index.js`, declarations and a local exclusive-rename helper on macOS or Linux. The npm archive includes precompiled helpers for Apple Silicon and Intel Macs and for Linux arm64 and x64. Consumers need no compiler or install scripts. Source checkouts use a compiler for local tests. Bundlers must keep the appropriate executable under `native/` beside the compiled storage module. Other platforms can use the reading and analysis APIs. Publication fails if the helper or filesystem cannot guarantee exclusive creation.

All test inputs live under a fresh directory in the ignored `build/` tree. The media tests exercise two video segments, AAC, a second trim, rejection of unsafe exact cuts and reanalysis of a measured 20-second lap inside a 21-second clip.

## Documentation site

The [Astro Starlight site](docs-site/) has its own Bun lockfile. From the repository root, install the site dependencies separately and start the development server.

```sh
(cd docs-site && bun install --frozen-lockfile)
bun run docs:dev
```

Open the server's `/vboxkit/` path. Edit pages under `docs-site/src/content/docs/` and navigation in `docs-site/astro.config.mjs`. For a production preview with search, run the following commands after the source build.

```sh
bun run docs:check
bun run docs:build
bun run docs:preview
```

The example check compiles TypeScript snippets, runs the self-contained JavaScript examples and checks API coverage. The production build checks internal links and writes the Pages artifact to `docs-site/dist/`. See [Releasing VBoxKit](RELEASING.md) for the Changesets workflow, npm approval and documentation deployment.

## Read and synchronise

```ts
import { openRecording, sampleAt, videoAt, alignTelemetry } from 'vboxkit'

const run = await openRecording('./input/Run.vbo')
const target = videoAt(run, { clock: 'elapsed', elapsedMs: 12_000 }, { toleranceMs: 50 })
if (target.matched) {
  console.log(target.position.fileIndex, target.position.localMs)
}

const camera = alignTelemetry([run.telemetry], [
  { startUtcMs: Date.UTC(2000, 0, 1, 12), durationMs: 3750, offsetMs: 0 },
  { startUtcMs: Date.UTC(2000, 0, 1, 12, 0, 5), durationMs: 4000, offsetMs: 3750 },
])
const hit = sampleAt(camera, { clock: 'playback', playbackMs: 4250 })
console.log(hit.matched ? hit.sample.speedKmh : hit.reason)
```

Passing a log path allows sibling video discovery. Pass `{ logPath, videoCandidates: [] }` to restrict the search to the log. An explicit file list is an allowlist. Duplicate or missing candidates stay unresolved. Video indices retain their original values.

Times are milliseconds. A range includes its start and excludes its end. A lookup defaults to an exact sample. A tolerance permits the nearest sample within a continuous span, with the earlier sample winning a tie. A missing value is `null`. Each camera segment uses its own UTC start and local clock. An unanchored log needs a verified `utcDate` in YYYY-MM-DD form to align to UTC. File modification times never establish the recording day.

The parser follows the [Racelogic VBO file structure](https://developers.racelogic.co.uk/Portal/Tutorials/tutorialVBOfilestructure.html). Position is opt-in. Use `includePosition: true` for positions and gates. A full raw snapshot additionally needs `includeSource: true` on an unbounded read. Treat channel names, files, raw rows, routes, crossing evidence and manifests as sensitive. Restrict the data passed to a renderer.

## Analyse a lap

```ts
import { openRecording, createCircuit, detectLaps, summariseSession } from 'vboxkit'

const run = await openRecording('./input/Run.vbo', { includePosition: true })
const start = run.telemetry.gates.find(g => g.kind === 'start')
if (!start) throw new Error('Supply a surveyed start line for this layout')

// Substitute a verified direction and an interval containing one full traversal.
const layout = createCircuit(run.telemetry, {
  id: 'club-forward',
  name: 'Club circuit',
  start: { ...start, kind: 'start', directionDegrees: 90 },
  referenceLap: { startMs: 0, endMs: 92_000 },
})
const laps = detectLaps(run.telemetry, layout)
const { fastest } = summariseSession(laps)
console.log(fastest?.durationMs)
```

For a point-to-point course supply a directed finish. For a closed circuit the next directed start completes the lap. Provide splits in course order. A complete lap needs valid fixes, continuous timing and all required crossings. Confirmed pit ranges exclude affected laps from rankings. Detection, route matching, corner identification and acceleration calculations are estimates. Compare a candidate with a reference on the same layout. A positive finish delta means the candidate was slower.

## Export and verify

Create a separate output parent such as `./exports` first. The package directory itself must be new and outside every selected source tree.

```ts
import { trim, verifyExport } from 'vboxkit'

const result = await trim('./input/Run.vbo', { startMs: 12_000, endMs: 38_000 }, {
  destination: './exports/clip',
  boundary: 'expand',
})
console.log(result.manifest.requested, result.manifest.actual)
const report = await verifyExport(result.manifest)
if (!report.passed) console.warn(report.checks[0])
```

- Video is required by default. Use `media: 'log-only'` explicitly to export only telemetry. A whole-log copy preserves the original bytes, including external references. A log-only cut clears video links.
- Video operations use local FFmpeg and ffprobe executables. Cuts use stream copy on supported non-fragmented MP4 with one H.264 track and optional synchronised AAC-LC. AVI can be discovered and copied with verifiable timing. AVI cuts are unsupported.
- The default `boundary: 'exact'` rejects unsafe cuts. Explicit expansion permits enclosing video keyframes or the end of a file. Recorder video can start before the log. If a selected sample refers beyond its video or adjacent video clocks disagree, the cut is rejected. A valid interior interval can still be exported. A measured lap also retains the fixes needed to reproduce its crossings. Scored time stays separate from physical video coverage.
- Call `exportLap(fastest, options)` with a complete lap originating from a live recording. A copied object, restored JSON or a lap built from a standalone log cannot authorise an export. Reopen and reanalyse after restarting the process.
- Exports use a private stage, check file identities and SHA-256 digests, reopen the log, check references and decode packaged streams before an exclusive rename. Cut verification compares both encoded video packets and decoded pictures with the source. It may need to decode the original from the beginning. An existing destination is never replaced. Cancellation is honoured until commit. Ownership checks can leave an uncertain or interrupted stage for manual inspection.
- The result contains a serialisable manifest. Store it securely outside the export directory if needed. Only pass trusted manifests to `verifyExport`. They contain absolute paths and authorise local reads. Verification checks content and timing, without authenticating who supplied the manifest. It cannot detect a byte-identical replacement after export.
- File operations accept `signal` and `onProgress`. Catch `VBoxKitError` and branch on `code`. Examples include `ABORTED`, `OUTPUT_EXISTS`, `SOURCE_CHANGED`, `UNSUPPORTED_CUT` and `VERIFICATION_FAILED`.

## Public API

| Area | Functions |
| --- | --- |
| Recordings | `discoverRecordings`, `inspectRecording`, `openRecording`, `validateRecording` |
| Log data | `readMetadata`, `readChannels`, `parseTelemetry`, `readTelemetry`, `streamTelemetry` |
| Synchronisation | `sampleAt`, `videoAt`, `alignTelemetry` |
| Circuits | `createCircuit`, `detectCircuit`, `detectCorners`, `detectCrossings` |
| Timing | `detectLaps`, `calculateSectors`, `summariseSession`, `createIdealLap` |
| Performance | `alignLaps`, `compareLaps`, `analyseCorner`, `calculateChannel`, `summariseChannel` |
| Outputs | `writeRecording`, `trim`, `exportLap`, `exportReferenceLap`, `verifyExport` |

**Reference lap export is gated.** `exportReferenceLap` validates the live lap and requested profile, then rejects with `UNSUPPORTED_FORMAT` without creating a file. Enabling it requires a known-good reference lap, a midnight rollover case and successful loading on the intended device. See the [Circuit Tools reference lap instructions](https://en.racelogic.support/motorsport/discontinued-legacy/software/circuit-tools-2/kb/how-to-create-a-reference-lap-using-circuit-tools/).

The [public types](src/types.ts) define options and results. The [compile-time contract tests](test/contract.ts) include examples of invalid calls that TypeScript must reject.
