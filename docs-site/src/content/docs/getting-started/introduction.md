---
title: Introduction
description: Choose the right VBoxKit entry point for a log, a recording or a measured lap.
---

VBoxKit is a TypeScript library for working with Racelogic VBOX data on your own machine. Start with a `.vbo` log. If the recorder also saved video, keep its original files alongside the log.

## Choose an entry point

| You have | Start with | You get |
| --- | --- | --- |
| Text or bytes in memory | [parseTelemetry](/vboxkit/api/telemetry/#parsetelemetry) | Samples and diagnostics |
| A single log file | [readTelemetry](/vboxkit/api/telemetry/#readtelemetry) | A session you can analyse |
| More rows than fit in memory | [streamTelemetry](/vboxkit/api/telemetry/#streamtelemetry) | An asynchronous stream of batches |
| A folder of sessions | [discoverRecordings](/vboxkit/api/recordings/#discoverrecordings) | Logs and candidate media files |
| A log with video or a lap to export | [openRecording](/vboxkit/api/recordings/#openrecording) | A recording linked to the source files |

## Follow a lap through the library

1. [Open a recording](/vboxkit/guides/recordings/) with position data enabled.
2. [Build a layout and time the session](/vboxkit/guides/lap-timing/) using verified timing lines.
3. [Compare complete laps](/vboxkit/guides/comparisons/) or [export the fastest one](/vboxkit/examples/lap-export/).

For a first run without recorder files, try the [quick start](/vboxkit/getting-started/quick-start/).

## Protect your recording

Keep the original card intact and work on a copy. By default, samples omit positions and raw rows. File paths, channel names and timestamps can still identify a session. Pass only the fields your display needs to a browser or renderer.

Recorder checks have covered parsing, single-segment trimming and file lookup in Circuit Tools. Confirm visual synchronisation and device compatibility with your own setup. Device reference file generation remains disabled.
