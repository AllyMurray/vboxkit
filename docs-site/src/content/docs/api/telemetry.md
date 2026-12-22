---
title: Telemetry
description: Read metadata, parse byte input, request extra channels or stream sample batches.
---

## Log options

| Option | Meaning |
| --- | --- |
| `utcDate` | Verified UTC day of the first usable row in `YYYY-MM-DD` format. Overrides the log date. |
| `encoding` | `utf-8` by default, or `latin1` for file and byte inputs. |
| `gapThresholdMs` | Positive threshold above which successive rows form a timing gap. |

`TelemetryOptions` adds `startMs`, `endMs`, `includePosition` and `extraChannels`. Request extra numeric columns by index or with `'all'`. Raw retention via `includeSource: true` requires position access and a whole-log read. See [sensitive fields](/vboxkit/guides/telemetry/#control-sensitive-fields).

## readMetadata

`readMetadata(path: string, options?: MetadataOptions): Promise<RecordingMetadata>`

Reads the recorded device information, channels, video base name, issues and optional gates. Use `includePosition: true` for gate endpoints. Undeclared model, firmware and nominal sample rate remain null.

## readChannels

`readChannels(path: string, options?: InspectOptions): Promise<readonly Channel[]>`

Returns the column index, name, unit, sensitivity and origin for each channel. Use indices to distinguish duplicate names. Standard fields such as speed appear on the sample itself.

## parseTelemetry

`parseTelemetry(data: string | Uint8Array, options?: TelemetryOptions): Telemetry`

Parses in memory synchronously. The result has `sessionId`, `summary`, `samples`, `gates`, `issues` and an optional source snapshot in `source`. A decoded string has no original byte representation. See the [three-row example](/vboxkit/getting-started/quick-start/).

## readTelemetry

`readTelemetry(path: string, options?: ReadOptions): Promise<Telemetry>`

Reads from disk and adds cancellation and progress to the parsing options. The summary covers the full log, including when `samples` contains only a window.

A `Sample` retains the original zero-based index, elapsed time, time of day, UTC, `breakBefore`, speed, heading, altitude, satellites, GPS quality, position, video time, extras and optional source row. Unavailable fields can be null. Source line numbers are one-based.

## streamTelemetry

`streamTelemetry(path: string, options?: StreamOptions): AsyncIterable<StreamEvent>`

Iterate with `for await`. The stream emits `metadata`, `samples` batches and `issue` events, then an `end` event with a full summary. The default `batchSize` is 1,024. Supply a positive integer to change it. Window, position, extra channel and I/O options are supported. Raw source retention is unavailable.

See [Stream a speed report](/vboxkit/examples/speed-report/).
