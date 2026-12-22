# VBoxKit

Read Racelogic VBOX logs in TypeScript or JavaScript. Match telemetry to video,
compare laps and export verified clips without re-encoding the video.

[Documentation](https://allymurray.github.io/vboxkit/) ·
[Quick start](https://allymurray.github.io/vboxkit/getting-started/quick-start/) ·
[API reference](https://allymurray.github.io/vboxkit/api/) ·
[Examples](https://allymurray.github.io/vboxkit/examples/sectors/)

## Install

VBoxKit is an ESM library for Node.js 22+ and Bun with no runtime npm dependencies.

**npm**

```sh
npm install vboxkit
```

**Bun**

```sh
bun add vboxkit
```

Video operations need FFmpeg and ffprobe on your `PATH`. Exports support macOS
and Linux on x64 and arm64. See the [installation guide](https://allymurray.github.io/vboxkit/getting-started/installation/)
for platform requirements.

## Read your first log

Save this as `first-run.mjs` to look up the speed 100 ms into a short VBO log.

```js
import { parseTelemetry, sampleAt } from 'vboxkit'

const log = parseTelemetry(`[column names]
time velocity
[data]
120000.000 36
120000.100 39
120000.200 42
`)

const hit = sampleAt(log, { clock: 'elapsed', elapsedMs: 100 })
if (hit.matched) console.log(hit.sample.speedKmh)
```

Run `node first-run.mjs` or `bun first-run.mjs`. It prints `39`, the speed in km/h.
For your own file, import `readTelemetry` and use `await readTelemetry('./Run.vbo')`
in place of `parseTelemetry(...)`.

## Guides

- [Read channels and control access to GPS data](https://allymurray.github.io/vboxkit/guides/telemetry/)
- [Synchronise telemetry with video](https://allymurray.github.io/vboxkit/guides/synchronisation/)
- [Measure laps and sectors](https://allymurray.github.io/vboxkit/guides/lap-timing/)
- [Compare laps](https://allymurray.github.io/vboxkit/guides/comparisons/)
- [Export and verify clips](https://allymurray.github.io/vboxkit/guides/exports/)

Work on copies of your recordings. Check video synchronisation and playback on
your device before sharing a clip. Exports can include GPS data.

## Build and test from source

Use Node.js 24, the Bun version in `.bun-version`, a C compiler, ffprobe and
FFmpeg with libx264 and AAC support.

```sh
bun install --frozen-lockfile
bun run check
bun run lint
bun run test
bun run test:node
bun run test:package
```

For the docs site, run `(cd docs-site && bun install --frozen-lockfile)` then
`bun run docs:dev`. See the [maintainer guide](https://github.com/AllyMurray/vboxkit/blob/main/RELEASING.md)
for documentation checks and releases.

## License

[MIT](https://github.com/AllyMurray/vboxkit/blob/main/LICENSE)
