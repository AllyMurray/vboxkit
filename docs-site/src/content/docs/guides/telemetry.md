---
title: Read telemetry and channels
description: Choose a time window, handle missing data and opt in to location or raw input.
---

## Inspect columns first

Channel names can repeat. Use the zero-based index to request numeric extras, then look up the values by that same index. The first sample in a window retains its original log index.

```ts
import { readChannels, readTelemetry } from 'vboxkit'

const path = './input/Run.vbo'
const channels = await readChannels(path)
const selected = channels.filter(c => c.sensitivity === 'non-position')
const log = await readTelemetry(path, {
  startMs: 10_000,
  endMs: 20_000,
  extraChannels: selected.map(c => c.index),
})
for (const sample of log.samples) {
  if (sample.breakBefore) console.log('New span', sample.breakBefore)
  console.log(sample.elapsedMs, sample.speedKmh, sample.extra)
}
```

The window includes 10 seconds and stops just before 20 seconds. Time remains relative to the first usable row of the full log. The summary still describes the full input.

## Draw a truthful trace

A speed of zero is a measurement. A `null` speed is missing. Start a new line after a non-null `breakBefore`, including at the beginning of a stream batch. A clock reset can leave `elapsedMs` unknown. Do not infer continuity from consecutive indices.

The default gap threshold is 2.5 sample periods when the log declares a rate, otherwise 250 ms. Set `gapThresholdMs` only when you know the expected sampling interval.

## Control sensitive fields

- With default options, positions are `null` and the gate list is empty. Even `extraChannels: 'all'` limits numeric extras to known non-position channels.
- Set `includePosition: true` to use coordinates, timing gates and requested extras of unknown sensitivity. Longitude in a parsed position is positive east.
- To keep the full input and row tokens, set both `includeSource: true` and `includePosition: true`. Omit window bounds and use a whole-log read. Byte inputs preserve the original bytes. Text cannot reconstruct the original encoding.

For long sessions use [streamTelemetry](/vboxkit/api/telemetry/#streamtelemetry). Streaming cannot retain source data.
