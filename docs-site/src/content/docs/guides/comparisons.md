---
title: Compare laps
description: Choose a comparison axis and interpret lap deltas, gaps and corner speeds.
---

Start with two complete laps returned by [detectLaps](/vboxkit/api/laps/#detectlaps). They may come from separate sessions if both used the same layout. Pass the benchmark first.

## Read the delta

```ts
import { compareLaps, type CompleteLap } from 'vboxkit'

export function compare(reference: CompleteLap, candidate: CompleteLap) {
  const result = compareLaps(reference, candidate)
  console.log('Finish delta in ms', result.finishDeltaMs)
  return result.points.map(point => ({
    metres: point.x,
    seconds: point.deltaMs === null ? null : point.deltaMs / 1000,
    newSpan: point.breakBefore !== null,
  }))
}
```

VBoxKit subtracts the reference time from the candidate time. A finish delta of +320 ms means the candidate finished 0.320 seconds slower. At an intermediate point the same sign means the candidate arrived later.

## Choose an axis

- **Position** projects fixes onto the reference route. Use this default to compare progress at the same part of a corner.
- **Distance** compares metres travelled since the start. Different racing lines can put the cars in different places at the same distance.
- **Time** compares performance at equal elapsed milliseconds. The pointwise `deltaMs` is always `null` here. The finish delta still compares measured lap durations.

Leave gaps visible. A null time or sample bracket on one side means that side lacks evidence at that point. To inspect the original fixes, use `referenceFixes` and `candidateFixes` in their respective sessions.

## Investigate one corner

Use `detectCorners(circuit)` for estimated entry, apex and exit distances. Pick one corner and pass it with each lap to `analyseCorner`. Compare minimum speed with apex speed. The slowest point may come before or after the estimated apex. Inspect the underlying trace before drawing a conclusion.

See the [performance reference](/vboxkit/api/performance/) for channel calculations and histogram options.
