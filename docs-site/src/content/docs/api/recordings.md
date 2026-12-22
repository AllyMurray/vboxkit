---
title: Recordings
description: Signatures and return values for recording discovery, inspection, opening and validation.
---

`RecordingInput` accepts a path or a `RecordingFiles` object with `logPath` and `videoCandidates`. A path permits sibling lookup. The list in a files object is exhaustive. An empty list disables media discovery.

## discoverRecordings

`discoverRecordings(source: DiscoverySource, options?: IOOptions): Promise<Discovery>`

Pass either `{ directory, recursive? }` or `{ files }`. Recursion defaults to false. Explicit file lists avoid directory traversal. The result contains `recordings` and discovery-level `issues`. Each recording is a `RecordingFiles` input you can inspect or open.

## inspectRecording

`inspectRecording(input: RecordingInput, options?: InspectOptions): Promise<RecordingInfo>`

Returns `files`, `summary`, `segments` and `issues`. Each segment retains its original `fileIndex` and candidate paths. Only `status: 'matched'` supplies a path. Missing and ambiguous segments have a null path. The first and last observed elapsed times describe sample coverage.

`InspectOptions` combines [log options](/vboxkit/api/telemetry/#log-options) with [I/O options](/vboxkit/api/#shared-conventions).

## openRecording

`openRecording(input: RecordingInput, options?: ReadOptions): Promise<Recording>`

Adds `telemetry` and `interpretation` to the inspection data and records source identity. There is no close step. Keep the returned object for `videoAt` and `trim`, and pass its `telemetry` directly to `detectLaps` for exportable laps. Copying the fields loses that association.

## validateRecording

`validateRecording(input: RecordingInput, options?: InspectOptions): Promise<ValidationReport>`

Checks the log and probes matched video. Inspect the independent fields before choosing the next step.

| Field | Values |
| --- | --- |
| `usableLog` | Boolean indicating whether the log could be interpreted |
| `video` | `complete`, `incomplete`, `absent` or `unverified` |
| `utc` | `complete`, `partial` or `unknown` |
| `issues` | Log and video diagnostics, including invalid timing |

See [Find logs and video](/vboxkit/guides/recordings/) for examples.
