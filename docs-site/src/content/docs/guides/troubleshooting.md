---
title: Troubleshooting
description: Diagnose timing gaps, rejected cuts, missing native tools and failed verification.
---

## A lookup missed a sample

Read the returned `reason`. `OUTSIDE_TOLERANCE` means a nearby observation was too far away. Choose a tolerance appropriate to your sampling rate. A wider tolerance cannot bridge `GAP`, choose between duplicate times or extend the available range.

For `NO_UTC`, check `summary.dateSource`. For `NO_VIDEO_TIMING`, look at the original media columns and segment issues. A missing video file is a separate problem. Resolve the [file candidates](/vboxkit/guides/recordings/) first.

## No complete lap was found

Check for positions and inspect the directed crossings. Verify the car's travel direction, split order and the reference window. A lap can cross the line and still be excluded after a gap or a confirmed pit interval. Check `lap.reason` on incomplete results.

## A cut failed

1. Check that FFmpeg and ffprobe are on the application's path.
2. Run `validateRecording` and inspect any `INVALID_VIDEO_TIMING` entries. Adjacent files may disagree at a join.
3. For `UNSUPPORTED_CUT`, check the format, clock continuity and [keyframe rules](/vboxkit/guides/exports/). Try an interior interval when references near the end extend beyond the recording.
4. For `UNSUPPORTED_FILESYSTEM`, check your platform, helper executable permissions and the destination filesystem.

## Monitor and cancel an operation

```ts
import { readTelemetry, VBoxKitError } from 'vboxkit'

const controller = new AbortController()
const stop = () => controller.abort()
process.once('SIGINT', stop)

try {
  await readTelemetry('./input/Run.vbo', {
    signal: controller.signal,
    onProgress({ phase, completed, total, unit }) {
      console.log(phase, completed, 'of', total ?? 'unknown', unit)
    },
  })
} catch (error) {
  if (!(error instanceof VBoxKitError) || error.code !== 'ABORTED') throw error
  console.log('Read cancelled')
} finally {
  process.off('SIGINT', stop)
}
```

Cancellation is honoured until an export commits. If another process changes files during cleanup, an uncertain staging directory can remain. Inspect it before removing anything. For `VERIFICATION_FAILED`, look at `error.verification?.checks[0]` and keep the originals intact.

The [error reference](/vboxkit/api/errors/) covers every exception code.
