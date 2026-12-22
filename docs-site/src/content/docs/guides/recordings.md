---
title: Find logs and video
description: Discover recorder files, resolve missing or ambiguous video and validate a recording.
---

## Scan a folder

Discovery looks for VBO logs, MP4 and AVI files. It skips hidden entries and symlinks during a directory scan. Enable recursion to include subdirectories.

```ts
import { discoverRecordings, inspectRecording } from 'vboxkit'

const found = await discoverRecordings({
  directory: './input',
  recursive: true,
})

for (const files of found.recordings) {
  const info = await inspectRecording(files)
  for (const segment of info.segments) {
    console.log(segment.fileIndex, segment.status)
  }
}
console.log(found.issues.map(issue => issue.code))
```

Discovery groups potential matches by the log name and recorded video base. Inspection uses the original file indices in the log. When file 2 is missing, file 3 keeps its number. Never infer the index from the array position.

## Restrict file access

A log path permits sibling video discovery. Pass an explicit list to restrict the search to selected files. Use an empty `videoCandidates` array to open only the log. An allowlist cannot make a file match the wrong base name or index.

```ts
import { openRecording, validateRecording } from 'vboxkit'

const files = {
  logPath: './input/Run.vbo',
  videoCandidates: ['./input/Run_0001.mp4', './input/Run_0002.mp4'],
}
const report = await validateRecording(files)
if (report.usableLog && report.video === 'complete') {
  const run = await openRecording(files)
  console.log(run.telemetry.samples.length)
}
```

Validation probes matched media. If you only need the candidate names and sample bounds, use inspection. A complete report still leaves [cut boundaries](/vboxkit/guides/exports/) to check.

## Resolve a missing match

Check `info.issues` for the affected `fileIndex`. For `AMBIGUOUS_VIDEO`, inspect the candidates and supply one verified file per index. For `MISSING_VIDEO`, restore the original file or choose a log-only workflow. Reopen the recording after changing the file set.
