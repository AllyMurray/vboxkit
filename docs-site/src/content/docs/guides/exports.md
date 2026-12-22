---
title: Export and verify clips
description: Choose a safe destination, handle keyframe boundaries and check a saved export.
---

## Prepare a destination

Work on a copy. Put a log and its selected videos in `./input/` and create `./exports/` beside it. The export directory itself must be new. It must lie outside the resolved parent tree of every selected source file. Avoid symlinks, aliases and `..` components.

```sh
mkdir -p exports
```

## Cut a time range

This example requests 12 to 38 seconds on the elapsed log clock and permits a wider cut. Use a recording that covers the interval, including extra media needed at the edges.

```ts
import { trim, verifyExport } from 'vboxkit'

const { manifest } = await trim(
  './input/Run.vbo',
  { startMs: 12_000, endMs: 38_000 },
  { destination: './exports/clip', boundary: 'expand' },
)
console.log(manifest.requested, manifest.actual)
const report = await verifyExport(manifest)
if (!report.passed) console.warn(report.checks[0])
```

The default `boundary: 'exact'` rejects a range that cannot be decoded independently or would lose required evidence. Expansion allows enclosing keyframes or the file end. It cannot repair conflicting clocks, unsupported codecs or a recording window that excludes the extra footage.

## Choose what to keep

| Goal | Call | Result |
| --- | --- | --- |
| Preserve a recording | `writeRecording` | Whole log and matched videos |
| Keep a time interval | `trim` | Selected rows and a mapping between media segments |
| Preserve a lap time | `exportLap` | Measured crossing evidence and supporting fixes |

Video is required by default. For a telemetry-only package, choose `media: 'log-only'`. A whole-log copy preserves every byte, including original external references. A log-only cut clears video links. Exports can include locations even when your display omitted them.

Media cuts use stream copy on supported non-fragmented MP4 with one H.264 track and optional synchronised AAC-LC. AVI with verifiable timing can be copied whole. AVI cuts are unsupported.

## Keep the evidence

VBoxKit writes to a private staging directory, reopens the log, checks hashes and references and decodes packaged media before making the destination visible. For cuts it compares encoded packets and decoded pictures. This may require decoding from the start of the original file.

Store the returned manifest securely **outside** the package. It holds absolute paths and permits local reads. Pass only trusted manifests to `verifyExport`. Keep the originals available at their original paths. Reverification can detect changed bytes but cannot identify who supplied the manifest or detect a byte-identical replacement.

For a scored lap, see [Export the fastest lap](/vboxkit/examples/lap-export/).
