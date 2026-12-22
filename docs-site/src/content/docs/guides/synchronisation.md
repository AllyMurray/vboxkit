---
title: Synchronise video
description: Find the recorded video position for an elapsed time and align other cameras using UTC.
---

## Pick a clock

| Clock | Zero point | Input |
| --- | --- | --- |
| `elapsed` | First usable log row | `elapsedMs` |
| `utc` | Unix epoch | `utcMs` |
| `video` | Beginning of one VBOX media file | `fileIndex` and `localMs` |
| `playback` | Beginning of a composed camera timeline | `playbackMs` |

All values are milliseconds. Recorder video can begin before the first log row. Seeking to the same number of elapsed milliseconds in a video can put a player on the wrong frame.

## Seek a player to the recorded sample

```ts
import { openRecording, videoAt } from 'vboxkit'

const run = await openRecording('./input/Run.vbo')
const hit = videoAt(run, { clock: 'elapsed', elapsedMs: 12_025 }, {
  toleranceMs: 50,
})
if (hit.matched) {
  const { fileIndex, localMs } = hit.position
  console.log('File', fileIndex, 'Seek to', localMs / 1000, 'seconds')
} else {
  console.warn(hit.reason)
}
```

`videoAt` needs a resolved path. To read speed at a known video time without opening media, call `sampleAt` on telemetry with the `video` clock. The sample's `video` field can exist even when its file is absent.

## Add a second camera

Establish the UTC day of the first usable row. If the log lacks it, pass a verified `utcDate` to the reader. File modification time can change when copying a recording.

Supply the start UTC, duration and playback offset of **each** camera file to `alignTelemetry`. Keep segments in playback order. A gap between recordings can disappear when files are joined for playback, so a single offset for all files is unreliable.

Try the [two-camera-segment example](/vboxkit/examples/camera/). It maps two files onto a continuous playback clock while leaving a gap in recorded time.
