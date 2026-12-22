---
title: Installation
description: Install the ESM package and choose the tools needed for analysis, media and export.
---

## Install the package

Use Node.js 22 or newer with ES modules, or Bun. [The npm package](https://www.npmjs.com/package/vboxkit) includes TypeScript declarations and has no runtime npm dependencies.

```sh
npm install vboxkit
```

With Bun, run the following command instead.

```sh
bun add vboxkit
```

Save JavaScript examples as `.mjs` files or set `"type": "module"` in the consuming project's `package.json`. In TypeScript projects using Node, use `NodeNext` module resolution. Import public functions and types from `vboxkit`.

## Check your environment

| Operation | Requirements |
| --- | --- |
| Parse, read, analyse, look up timestamps | Node.js or Bun |
| Probe and verify video, copy media or cut clips | Local `ffprobe` and `ffmpeg` on `PATH` |
| Write an export, including log-only | macOS or Linux on x64 or arm64, with a filesystem supporting exclusive directory rename |

For video work, run both commands in the same environment as your application.

```sh
ffmpeg -version
ffprobe -version
```

The package includes the native helper for each supported export platform. No installation scripts or compiler are required. If you bundle the library, keep the appropriate executable in `dist/native/` beside the compiled modules. A missing helper blocks exports. Reading and analysis remain available.

## Build from source

Contributors also need a C compiler, the Bun version in `.bun-version`, Node.js and FFmpeg with libx264 and AAC encoding for the media tests. Follow the [repository checks](https://github.com/AllyMurray/vboxkit#build-and-test-from-source) to build and test a local package.
