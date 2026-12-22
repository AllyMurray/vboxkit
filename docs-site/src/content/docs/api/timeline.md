---
title: Timeline
description: Query log and video clocks, inspect lookup misses and align camera segments.
---

## sampleAt

- `sampleAt(data: Telemetry, query: SampleQuery, options?: LookupOptions): SampleResult`
- `sampleAt(data: Alignment, query: PlaybackQuery, options?: LookupOptions): PlaybackResult`

A telemetry query uses `elapsed`, `utc` or `video`. An alignment uses `playback`. See [clock fields](/vboxkit/guides/synchronisation/#pick-a-clock).

The default `toleranceMs` is zero. Within a continuous span the nearest sample wins, with ties going to the earlier sample. A match contains `sample` and `deltaMs`, the selected time minus the requested time. Playback matches also include source and segment indices and both local and playback times.

## videoAt

`videoAt(recording: Recording, query: SampleQuery, options?: LookupOptions): VideoResult`

Requires the original opened recording. A hit adds `position` with `fileIndex`, `localMs` and `path`. Use `matched` to narrow the result. A missing or ambiguous video miss also identifies the file index.

| Miss reason | Meaning |
| --- | --- |
| `NO_UTC` | The requested clock lacks a UTC anchor |
| `NO_VIDEO_TIMING` | Video timing is absent or unreliable |
| `OUT_OF_RANGE` | Time falls outside available data |
| `GAP` | A discontinuity separates neighbouring observations |
| `AMBIGUOUS_TIME` | Multiple readings or overlapping logs prevent a unique choice |
| `OUTSIDE_TOLERANCE` | No eligible observation is close enough |
| `MISSING_VIDEO`, `AMBIGUOUS_VIDEO` | No unique file resolves the matched reference |

## alignTelemetry

`alignTelemetry(sources: readonly Telemetry[], segments: readonly MediaSegment[]): Alignment`

Each segment supplies `startUtcMs`, positive `durationMs` and `offsetMs` on the playback timeline. Playback intervals must be ordered and disjoint. The result preserves segment order and sorts observed samples by playback time.

Check `issues` for `UNANCHORED_LOG`, `UNANCHORED_SEGMENT`, `NO_OVERLAP` or `OVERLAPPING_LOGS`. Conflicting readings are omitted. The reported conflict interval includes both endpoints. See the [camera example](/vboxkit/examples/camera/).
