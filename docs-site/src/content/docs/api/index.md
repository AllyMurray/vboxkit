---
title: API overview
description: Browse every public VBoxKit function by task and find the shared conventions.
---

Import functions, `VBoxKitError` and types from `vboxkit`. The package exposes one ESM entry point. Each reference page lists the accepted inputs, returned values and relevant options.

| Area | Functions |
| --- | --- |
| [Recordings](/vboxkit/api/recordings/) | `discoverRecordings`, `inspectRecording`, `openRecording`, `validateRecording` |
| [Telemetry](/vboxkit/api/telemetry/) | `readMetadata`, `readChannels`, `parseTelemetry`, `readTelemetry`, `streamTelemetry` |
| [Timeline](/vboxkit/api/timeline/) | `sampleAt`, `videoAt`, `alignTelemetry` |
| [Circuits](/vboxkit/api/circuits/) | `createCircuit`, `detectCircuit`, `detectCrossings`, `detectCorners` |
| [Laps](/vboxkit/api/laps/) | `detectLaps`, `calculateSectors`, `summariseSession`, `createIdealLap` |
| [Performance](/vboxkit/api/performance/) | `alignLaps`, `compareLaps`, `analyseCorner`, `calculateChannel`, `summariseChannel` |
| [Exports](/vboxkit/api/exports/) | `writeRecording`, `trim`, `exportLap`, `exportReferenceLap`, `verifyExport` |

## Shared conventions

- Time values are milliseconds. A `RangeMs` contains `startMs` and `endMs`. Read windows and cuts include the start and exclude the end.
- Samples use kilometres per hour, metres and decimal degrees. A missing measurement is `null`. An unrequested extra channel may be absent from the map.
- Treat returned records and arrays as read-only. Keep the issued objects for operations that need the original recording or lap.
- `IOOptions` accepts an `AbortSignal` and an `onProgress` callback. Progress counts files or bytes within one phase. The total can be `null`.

For full type definitions see [the public types](https://github.com/AllyMurray/vboxkit/blob/main/src/types.ts). For exceptions and recoverable diagnostics see [Errors and issues](/vboxkit/api/errors/).
