---
title: Stream a speed report
description: Calculate peak speed and count missing readings without retaining an entire recording.
---

Place a log at `./input/Run.vbo`. This example keeps one batch at a time. It counts a stationary sample as a reading and skips missing speeds.

```ts
import { streamTelemetry } from 'vboxkit'

let peak: number | null = null
let missing = 0
for await (const event of streamTelemetry('./input/Run.vbo', { batchSize: 512 })) {
  if (event.kind === 'issue') console.warn(event.issue.code)
  if (event.kind === 'samples') {
    for (const sample of event.samples) {
      const speed = sample.speedKmh
      if (speed === null) missing++
      else if (peak === null || speed > peak) peak = speed
    }
  }
  if (event.kind === 'end') {
    console.log({ rows: event.summary.sampleCount, missing, peakKmh: peak })
  }
}
```

The peak stays null when no speed is available. To limit the calculation, supply `startMs` and `endMs`. In that case, count the samples in each batch if you want a window row count. The end summary always counts the full log.

For a histogram on a smaller session, see [summariseChannel](/vboxkit/api/performance/#summarisechannel).
