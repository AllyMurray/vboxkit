---
title: Circuits and crossings
description: Define a circuit, match a route and identify timing-line crossings and corners.
---

A `Session` supplies `samples` and `gates`. You can pass VBoxKit telemetry or provide compatible `AnalysisSample` objects from another logger. Preserve `breakBefore` and unknown measurements in adapters.

## createCircuit

`createCircuit(session: Session, layout: LayoutDefinition): Circuit`

Build a reusable route from one continuous, directed traversal. Supply a stable `id`, a `name` and a directed `start`. Add `splits` in driving order. Supply `finish` for point-to-point timing. Omit it to close the lap at the start.

A directed line has a `kind`, `label`, `from` and `to` positions, and `directionDegrees` from 0 up to, but excluding, 360. If multiple traversals qualify, supply `referenceLap` with elapsed bounds covering one. Route construction rejects missing fixes and gaps exceeding 250 ms.

The resulting circuit has an ordered `route`, `lengthM`, timing lines and `layoutDigest`. Rebuild it when you change the layout.

## detectCircuit

`detectCircuit(session: Session, catalogue: readonly Circuit[]): CircuitMatch`

Inspect `status`. A `confirmed` match supplies one `circuit`. An `ambiguous` result lists `candidates`. An `unknown` result gives `NO_POSITION` or `NO_MATCH`. Route proximity is an estimate. Confirm the layout and driving direction before scoring.

## detectCrossings

`detectCrossings(session: Session, lines: readonly TimingLine[], options?: TimingOptions): readonly Crossing[]`

Finds crossings of finite lines in time order. The result includes the line, `elapsedMs`, bracketing sample indices and an `interpolated` flag. A touch followed by a return to the same side does not count. Supply direction to reject a crossing in reverse.

See [timing options](/vboxkit/api/laps/#timing-options) and the [worked example](/vboxkit/examples/sectors/).

## detectCorners

`detectCorners(circuit: Circuit): readonly Corner[]`

Estimates left and right turns from the route. Each corner has `entryM`, `apexM` and `exitM` along that circuit. A straight course can yield an empty array. Use [analyseCorner](/vboxkit/api/performance/#analysecorner) with a compatible lap.
