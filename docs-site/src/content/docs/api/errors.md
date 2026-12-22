---
title: Errors and issues
description: Look up VBoxKit exceptions, recoverable log issues and lookup failure reasons.
---

## VBoxKitError

Catch `VBoxKitError` and branch on `code`. Human-readable messages may change. A failed export may include a `verification` report. See [cancellation and progress](/vboxkit/guides/troubleshooting/#monitor-and-cancel-an-operation) for a catch block.

| Code | What to check |
| --- | --- |
| `INVALID_INPUT` | Validate option combinations, channel indices, dates and line endpoints. |
| `INVALID_RANGE` | Use a nonempty range within the available time window. |
| `INVALID_LOG` | Check the column names, data section and usable rows. |
| `UNSUPPORTED_FORMAT` | Check the input format or the restriction on reference files. |
| `IO_ERROR` | Check file access, executable paths and the underlying cause. |
| `ABORTED` | Start a new operation with a fresh signal if needed. |
| `INSUFFICIENT_DATA` | Supply a complete traversal with continuous usable positions. |
| `INCOMPATIBLE_LAYOUT` | Check the circuit ID, route, timing lines and direction. |
| `SOURCE_MISMATCH` | Keep session summaries within one source. |
| `SOURCE_CHANGED` | Reopen the original files and repeat the analysis. |
| `OUTPUT_EXISTS` | Choose a new destination. |
| `UNSAFE_DESTINATION` | Move outside source trees and remove path aliases. |
| `MISSING_MEDIA` | Resolve the required media or explicitly select log-only. |
| `UNSUPPORTED_CUT` | Check media boundaries, codecs, clock continuity and retained fixes. |
| `VERIFICATION_FAILED` | Inspect the first failed check before retrying. |
| `INVALID_MANIFEST` | Retrieve the complete original manifest from trusted storage. |
| `UNSUPPORTED_FILESYSTEM` | Check platform support, the bundled helper and exclusive rename support. |
| `INVALID_HANDLE` | Reopen and reanalyse with the original objects in this process. |

## Recoverable diagnostics

A `RecordingIssue` includes `code` and `message`. It can include a path, one-based line, sample index or file index.

- `UNKNOWN_DATE`, `TIME_GAP` and `CLOCK_RESET` describe timing limitations.
- `INVALID_ROW` and `INVALID_VALUE` identify malformed data. Inspection and validation may also report `INVALID_LOG` or `UNSUPPORTED_FORMAT`.
- `MISSING_VIDEO`, `AMBIGUOUS_VIDEO` and `ORPHAN_VIDEO` describe file matching.
- `NO_VIDEO_TIMING` and `INVALID_VIDEO_TIMING` concern the references within a log.

[Lookup misses](/vboxkit/api/timeline/#videoat) return a reason with `matched: false`. [Alignment issues](/vboxkit/api/timeline/#aligntelemetry) identify affected logs or segments. Neither requires catching an exception.
