---
title: Quick start
description: Parse a three-row VBO log and look up a speed without a recorder or video file.
---

After [installation](/vboxkit/getting-started/installation/), save this as `first-run.mjs`. The input is a short VBO log recorded at noon, with one speed reading every 100 ms.

```js
import { parseTelemetry, sampleAt } from 'vboxkit'

const run = parseTelemetry(`File created on 01/01/2000
[column names]
time velocity
[data]
120000.000 36
120000.100 39
120000.200 42
`)

const hit = sampleAt(run, { clock: 'elapsed', elapsedMs: 100 })
if (hit.matched) {
  console.log(hit.sample.speedKmh, hit.deltaMs)
} else {
  console.log(hit.reason)
}
```

```sh
node first-run.mjs
```

The result is `39 0`. The middle row reports 39 km/h and matches the requested time exactly. Try `150` instead. The default lookup returns `OUTSIDE_TOLERANCE`. A third argument of `{ toleranceMs: 50 }` picks the earlier row and gives a delta of −50 ms.

## Read your own file

Put a copy of a log in `input/Run.vbo`. Run this from the directory containing `input/`.

```ts
import { readTelemetry } from 'vboxkit'

const log = await readTelemetry('./input/Run.vbo')
console.log(log.summary.sampleCount, log.summary.dateSource)
console.table(log.issues.map(({ code, line }) => ({ code, line })))
```

The summary covers the entire log. Check the reported issues before plotting a continuous trace. A missing date still lets you work with elapsed time.

For video paths use [openRecording](/vboxkit/guides/recordings/). For large files, try the [streaming speed report](/vboxkit/examples/speed-report/).
