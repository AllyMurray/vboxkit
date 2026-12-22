---
title: Exports and verification
description: Write whole recordings, cut clips, export measured laps and verify trusted manifests.
---

All supported writers return `{ manifest, verification }` after successful verification and exclusive creation of the destination. Use [a separate output tree](/vboxkit/guides/exports/#prepare-a-destination). Existing destinations are never overwritten.

## Output options

| Field | Behaviour |
| --- | --- |
| `destination` | Required new package directory under an existing parent |
| `media` | `'required'` by default, or `'log-only'` to omit video |
| `boundary` | Cuts only. `'exact'` by default or `'expand'` to permit enclosing coverage |
| `signal`, `onProgress` | [I/O options](/vboxkit/api/#shared-conventions) |

## writeRecording

`writeRecording(input: RecordingInput, options: OutputOptions & LogOptions): Promise<ExportResult<'recording'>>`

Copies the whole recording. Profile `vbo-copy/1` has null requested and actual ranges. A log-only copy preserves original video references.

## trim

`trim(input: RecordingInput | Recording, range: RangeMs, options: CutOptions & LogOptions): Promise<ExportResult<'trim'>>`

Cuts on the original elapsed clock. Profile `vbo-cut/1` records `requested`, `actual`, retained `rows` and `segments` mapping source and output media. An opened recording's interpretation must agree with any log options supplied. Both requested and expanded coverage must fit the loaded window.

## exportLap

`exportLap(lap: RecordedCompleteLap, options: CutOptions): Promise<ExportResult<'lap'>>`

Requires a complete lap derived from a live recording. The manifest also records `measured` with start, finish, splits, timing settings and layout digest. The scored duration can be shorter than the physical clip. See [Export the fastest lap](/vboxkit/examples/lap-export/).

## exportReferenceLap

`exportReferenceLap(lap: RecordedCompleteLap, options: ReferenceOptions): Promise<ExportResult<'reference'>>`

:::caution[Reference encoding is disabled]
The function checks the live lap, `.ref` destination and `vbox-laptimer-ref/1` profile, then rejects with `UNSUPPORTED_FORMAT`. It creates no file. Hardware validation is still required. For a measured package use `exportLap`.
:::

## verifyExport

`verifyExport(manifest: ExportManifest, options?: IOOptions): Promise<VerificationReport>`

Only pass a trusted manifest. Its absolute paths authorise local reads of the sources and outputs. A malformed manifest throws `INVALID_MANIFEST`. A failed evidence check returns `passed: false` with the failed check first. Both success and failure include `checks`.

Checks cover the manifest, source and output inventory, timing and references. Packages with video also require playback checks. Keep the manifest outside the package, since adding files changes the inventory.
