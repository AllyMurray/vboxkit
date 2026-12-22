---
title: Time laps and sectors
description: Build a directed course, inspect crossings and exclude pit intervals from rankings.
---

## Check the timing line

Lap detection needs positions. Read with `includePosition: true`. Use a surveyed gate across the track and verify the heading of travel at that gate. Set the direction to the car's bearing as it crosses.

This example assumes an eastbound crossing and a reference window containing exactly one full lap. Replace both values with measurements for your layout.

```ts
import {
  createCircuit, detectCrossings, detectLaps,
  openRecording, summariseSession,
} from 'vboxkit'

const recording = await openRecording('./input/Run.vbo', { includePosition: true })
const session = recording.telemetry
const gate = session.gates.find(g => g.kind === 'start')
if (!gate) throw new Error('This layout needs a surveyed start line')

const start = { ...gate, kind: 'start' as const, directionDegrees: 90 }
console.table(detectCrossings(session, [start]).map(c => c.elapsedMs))

const circuit = createCircuit(session, {
  id: 'club-east',
  name: 'Club circuit',
  start,
  referenceLap: { startMs: 0, endMs: 92_000 },
})
const laps = detectLaps(session, circuit)
const summary = summariseSession(laps)
console.log(summary.complete, summary.fastest?.durationMs)
```

## Identify a full traversal

For a closed circuit the next directed start crossing ends the lap. For a point-to-point course provide a separate directed finish. Add directed `splits` in driving order. A reference needs a continuous traversal through all the expected lines. Narrow `referenceLap` if multiple traversals qualify.

Use the same circuit object for subsequent sessions. A matching name alone cannot establish that the direction, route and gate geometry agree.

## Review unranked laps

- `PARTIAL` often occurs before the first start or after the last crossing.
- `GAP` means the timed interval lacks continuous evidence.
- `MISSED_GATE` calls for checking split order, direction and endpoints.
- `PIT` indicates overlap with a supplied pit range. Supply confirmed `pitRanges` on the original elapsed clock.

Keep incomplete laps for diagnostics. Use `summary.fastest` for the best complete lap. The [sector example](/vboxkit/examples/sectors/) has a known result you can reproduce without hardware.
