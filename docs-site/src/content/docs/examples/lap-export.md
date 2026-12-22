---
title: Export the fastest lap
description: Export the best complete lap from an opened recording and recheck its evidence.
---

Use a [verified circuit](/vboxkit/guides/lap-timing/) for this layout. Create the parent directory `./exports/` outside the recording's source tree. The function below expects a new destination, uses video and allows a wider physical clip.

```ts
import {
  detectLaps, exportLap, openRecording,
  summariseSession, verifyExport, type Circuit,
} from 'vboxkit'

export async function saveFastest(path: string, circuit: Circuit) {
  const run = await openRecording(path, { includePosition: true })
  const laps = detectLaps(run.telemetry, circuit)
  const { fastest } = summariseSession(laps)
  if (!fastest) throw new Error('No complete lap in this session')

  const { manifest } = await exportLap(fastest, {
    destination: './exports/best',
    boundary: 'expand',
  })
  const report = await verifyExport(manifest)
  if (!report.passed) throw new Error(report.checks[0].detail)

  return {
    scoredMs: fastest.durationMs,
    coverageMs: manifest.actual.endMs - manifest.actual.startMs,
    manifest,
  }
}
```

The scored time comes from the directed crossings. The physical interval may include extra fixes to reproduce those crossings and extra video for decoding. Present both durations separately.

To save only telemetry, set `media: 'log-only'` on the export. Keep the live lap through the export call. If the process restarts, reopen and reanalyse the recording. A saved manifest can be [verified again](/vboxkit/api/exports/#verifyexport), but saved lap JSON cannot authorise another export.
