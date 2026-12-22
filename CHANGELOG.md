# VBoxKit changelog

## 0.1.3

### Patch Changes

- 9228f02: Shorten the npm README to a runnable telemetry example, installation steps and links to the [VBoxKit guides and API reference](https://allymurray.github.io/vboxkit/).

## 0.1.2

### Patch Changes

- 0151332: Link the package homepage and README to the new [VBoxKit documentation](https://allymurray.github.io/vboxkit/), with guides, runnable examples and a complete API reference.

## 0.1.1

- Add npm and Bun installation instructions and clarify the tools required for telemetry, video and source builds. The public API and runtime code are unchanged.

## 0.1.0

- Read, inspect and stream Racelogic VBO logs. Match video segments and align independent camera timelines using UTC.
- Analyse laps, sectors, corners and telemetry. Keep missing readings and ambiguous matches visible.
- Export and verify recording copies, supported MP4 cuts and measured laps using exclusive destinations.
- Supply precompiled publication helpers for macOS and Linux on x64 and arm64.
- Keep reference lap encoding disabled until validated with a device and a known-good reference file.
