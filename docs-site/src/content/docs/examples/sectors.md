---
title: Measure two sectors
description: Reproduce a 400 ms point-to-point run with two equal sectors using synthetic positions.
---

This short synthetic run crosses a start, split and finish while travelling east. Save it as `sectors.mjs` to exercise timing without a recorder or media tools.

```js
import {
  calculateSectors, createCircuit, detectLaps,
  parseTelemetry, summariseSession,
} from 'vboxkit'

const session = parseTelemetry(`File created on 01/01/2000
[column names]
time velocity lat long sats heading
[data]
120000.000 36 0  0.003 8 90
120000.100 37 0  0.000 8 90
120000.200 38 0 -0.003 8 90
120000.300 39 0 -0.006 8 90
120000.400 40 0 -0.009 8 90
120000.500 41 0 -0.012 8 90
120000.600 42 0 -0.015 8 90
`, { includePosition: true })

const line = (kind, longitude) => ({
  kind, label: kind, directionDegrees: 90,
  from: { latitude: -0.001, longitude },
  to: { latitude: 0.001, longitude },
})
const track = createCircuit(session, {
  id: 'straight-east',
  name: 'Test straight',
  start: line('start', 0),
  splits: [line('split', 0.0001)],
  finish: line('finish', 0.0002),
})

const laps = detectLaps(session, track)
const { fastest } = summariseSession(laps)
if (fastest) {
  console.log(fastest.durationMs)
  console.log(calculateSectors(fastest).map(s => s.durationMs))
}
```

The raw longitude column uses minutes positive west. Parsed positions and line endpoints use degrees positive east. The three crossings occur at 100, 300 and 500 ms. The complete lap lasts 400 ms and each sector lasts 200 ms. The initial and trailing portions are partial laps.

Try passing `{ pitRanges: [{ startMs: 200, endMs: 300 }] }` as the third argument to `detectLaps`. The measured interval is excluded and `fastest` becomes null.
