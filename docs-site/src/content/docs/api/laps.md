---
title: Laps and sectors
description: Time complete and partial laps, rank a session and combine the best measured sectors.
---

## detectLaps

- `detectLaps(session: Session, circuit: Circuit, options?: TimingOptions): readonly Lap[]`
- `detectLaps(session: RecordingTelemetry, circuit: Circuit, options?: TimingOptions): readonly RecordedLap[]`

The original telemetry from `openRecording` preserves the link needed for file export. Use `lap.complete` to narrow the result. Complete laps have a duration and crossing evidence. Incomplete laps have `durationMs: null` and a reason of `PARTIAL`, `GAP`, `MISSED_GATE` or `PIT`. A session with no crossings can return an empty array.

### Timing options

| Option | Default | Purpose |
| --- | --- | --- |
| `maxGapMs` | 250 | Maximum gap for a crossing estimate and lap continuity |
| `directionToleranceDegrees` | 45 | Accepted angle either side of the line's required bearing |
| `minLapMs` | 0 | Ignore premature completion crossings |
| `pitRanges` | Empty array | Exclude laps overlapping confirmed pit intervals |

## calculateSectors

`calculateSectors(lap: Lap): readonly Sector[]`

Returns one interval per consecutive pair of timing boundaries. Each sector retains its source lap and zero-based index. An unavailable boundary or a break can leave `range` and `durationMs` null.

## summariseSession

`summariseSession(laps: readonly Lap[]): SessionSummary`

Pass laps from one session and layout. `total` counts every lap. Only complete laps contribute to `complete`, `fastest`, `meanMs` and `standardDeviationMs`. With none complete, the last three fields are null. Passing recorded laps gives a `RecordedSessionSummary` whose fastest lap can be exported.

## createIdealLap

`createIdealLap(laps: readonly CompleteLap[]): IdealLap | null`

Chooses the fastest measured sector at each index from compatible complete laps. The ideal time is the sum of the chosen durations. Each selected sector references its measured source interval. If any sector lacks evidence the result is null. An ideal lap cannot be passed to `exportLap`.

Try [Measure two sectors](/vboxkit/examples/sectors/).
