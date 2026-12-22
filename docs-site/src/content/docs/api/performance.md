---
title: Performance and channels
description: Align laps, compare speeds, analyse corners and calculate custom telemetry channels.
---

## alignLaps

`alignLaps(reference: CompleteLap, candidate: CompleteLap, options?: ComparisonOptions): LapAlignment`

Both laps must use the same layout. Choose `alignment` from `position` (default), `distance` or `time`. The first two use metres on the x-axis. Time uses milliseconds. The default `maxGapMs` is the smaller of the two laps' timing limits.

Each point carries the elapsed time relative to each lap start, sample brackets and continuity information. Equal bracket indices indicate an observed fix. A null time has no bracket.

## compareLaps

`compareLaps(reference: CompleteLap, candidate: CompleteLap, options?: ComparisonOptions): LapComparison`

Adds `finishDeltaMs` plus per-point `deltaMs` and `speedDeltaKmh`. All differences are candidate minus reference. Time alignment leaves pointwise time deltas null. See [Compare laps](/vboxkit/guides/comparisons/).

## analyseCorner

`analyseCorner(lap: CompleteLap, corner: Corner): CornerAnalysis`

Returns `entryKmh`, `minimumKmh`, `apexKmh`, `exitKmh` and `durationMs`. A missing reading can leave a speed null. A gap can prevent establishing a minimum or duration. Use a corner on the lap's circuit with entry, apex and exit in increasing distance order.

## calculateChannel

`calculateChannel(session: Session, calculation: ChannelCalculation): ChannelSeries`

| Calculation | Output |
| --- | --- |
| `longitudinalG` | Acceleration from speed change over time |
| `lateralG` | Estimated turning acceleration from speed and heading change |
| `combinedG` | Magnitude of the two acceleration components |
| `distanceM` | Integrated speed, restarting at discontinuities |
| `{ name, unit, calculate }` | Custom function of an `AnalysisSample` returning a finite number or null |

Points retain `sampleIndex`, `elapsedMs` and `breakBefore`. Treat acceleration as an estimate.

## summariseChannel

`summariseChannel(series: ChannelSeries, options?: { range?: RangeMs, bins?: number }): ChannelSummary`

Returns `count`, `missing`, `min`, `max`, `mean` and a histogram. The optional range is on the original elapsed clock. The default is 10 bins. Choose an integer from 1 to 1,000,000.

```ts
import { calculateChannel, readTelemetry, summariseChannel } from 'vboxkit'

const session = await readTelemetry('./input/Run.vbo')
const speed = calculateChannel(session, {
  name: 'Speed',
  unit: 'm/s',
  calculate: s => s.speedKmh === null ? null : s.speedKmh / 3.6,
})
const report = summariseChannel(speed, { bins: 8 })
console.log(report.mean, report.missing)
```
