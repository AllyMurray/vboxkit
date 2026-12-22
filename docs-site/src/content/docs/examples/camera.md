---
title: Align camera segments
description: Look up telemetry after joining two camera files with a recording gap.
---

The first camera file lasts 300 ms. The second starts 500 ms after the first, leaving a 200 ms gap in real time. The player places the two files back to back.

```js
import { alignTelemetry, parseTelemetry, sampleAt } from 'vboxkit'

const log = parseTelemetry(`File created on 01/01/2000
[column names]
time velocity
[data]
120000.000 41
120000.100 42
120000.200 43
120000.300 44
120000.400 45
120000.500 46
120000.600 47
`)

const start = Date.UTC(2000, 0, 1, 12)
const timeline = alignTelemetry([log], [
  { startUtcMs: start, durationMs: 300, offsetMs: 0 },
  { startUtcMs: start + 500, durationMs: 200, offsetMs: 300 },
])
const hit = sampleAt(timeline, { clock: 'playback', playbackMs: 400 })
if (hit.matched) {
  console.log(hit.segmentIndex, hit.localMs, hit.sample.speedKmh)
}
```

Expect `1 100 47`. At playback time 400 ms, the player is 100 ms into segment index 1. That corresponds to 600 ms of elapsed recording time. The 45 km/h reading at elapsed time 400 ms has no corresponding camera frame.

For your own footage, verify each file's UTC start and duration independently. Inspect `timeline.issues` for unanchored or conflicting sources.
