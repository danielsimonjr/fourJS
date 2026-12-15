# @fourjs/diagnostics

Use `ReplayRecorder` and `ReplayPlayer` to reproduce a simulation, checksums
to compare state and debug drawing to inspect the result. See [replay flow](../../docs/Architecture/DATAFLOW.md#serialization--replay-flow),
the [motor example](../../examples/flagship/motor-digital-twin/main.ts)
and [specification §33–34, §41 and §84–85](../../docs/SPECIFICATION.md).

## What's here

- **Checksums (§33)** — use `hashFloats` for a sequence of numbers, `hashText` for UTF-16 code units, or `createChecksum` to append either in chunks. The shared [numeric encoder](../core/src/checksum.ts) in `@fourjs/core` also powers rigid and soft-body replay checksums.
- **Replay (§34)** — `ReplayRecorder` and `ReplayPlayer` over a duck-typed `ReplayTarget` (any `PhysicsWorld`-shaped host; `applyInput` optional), plus the versioned recording envelope: `encodeReplayRecording` / `decodeReplayRecording` / `validateReplayRecording`, `isReplayCompatible` / `assertReplayCompatible`, `MINIMUM_REPLAY_FORMAT_VERSION` / `LATEST_REPLAY_FORMAT_VERSION` / `SUPPORTED_REPLAY_FORMAT_VERSIONS` (a document declares the _lowest_ version that can express it, so the version it carries is not always the latest — `REPLAY_FORMAT_VERSION` survives as a deprecated alias of `LATEST_…`), and strict canonical base64 (`encodeBase64` / `decodeBase64`). Recording is non-perturbing; replays are checksum-verified bit-identical.
- **§96 untrusted text** — `decodeReplayRecording(text, limits?)` takes `UntrustedJsonLimits` (`maximumTextLength`, `maximumDepth`; finite defaults) and refuses an over-budget or over-deep recording with `UNTRUSTED_INPUT_REJECTED` before `cloneJsonValue` recurses into it. `validateReplayRecording` is deliberately unguarded — recorders hand it live values.
- **Debug draw (§41)** — `DebugDrawBuffer` (world-space line list, 7 floats per vertex) fed by duck-typed collectors: `collectBodyOrigins`, `collectBodyVelocities`, `collectCentersOfMass`, `collectContactPoints`, `collectContactImpulses`, `collectJointAnchors`, and `collectAppliedForces`.
- **Debug draw → render (§84/§113, R-35)** — `debugDrawStreams(buffer, out?)` de-interleaves the buffer into `positions` + `colors` `Float32Array`s sized exactly as `BufferGeometry` requires (this package has no `geometry` edge in the frozen §3.1 matrix, so it emits arrays, not a geometry); `applyDebugDrawStreams(streams, geometry)` re-points or `markDirty()`s a duck-typed sink. With `mode: "lines"` and `UnlitMaterial({ vertexColors: true })` the whole overlay is **one draw call** at any segment count.
- **Solver statistics** — `solverStatistics` / `solverJointStatistics` over the adapter access seams.
- **§84 frame statistics** — `createFrameStats` / `copyFrameStats` / `resetFrameStats` plus the recorders `recordRenderStatistics` and `recordResourceMemory`, which is what `Application.stats` is assembled from.
- **§83/§85 development warnings and validation** — the opt-in, caller-driven family: `auditFrameAllocations`, `auditResourceLeaks` / `auditFinalizedLeaks`, the disposal tracker (`trackDisposable` / `trackedDisposableId` / `disposeTracked` / `reportFinalized` / `resetLeakRegistry`), the assertions (`assertFinite`, `assertFiniteVec3`, `assertNoSceneGraphCycle`), the scene validators (`validateSceneNode` / `validateSceneSubtree`) and the numerical-stability warnings (`warnCoordinateEnvelope`, `warnUnstableScale`, `warnSingularScale`, `warnImpossibleMass`, `warnImpossibleInertia`, `warnVersionMismatch`). Every one of them returns its production no-op without touching its arguments when `DEV` is `false`.
- **Rollback** — `RollbackBuffer`, the §34 state ring the replay path rewinds through.

## Debug-draw availability

The exported `DEBUG_DRAW_STAGED` list is empty. Centre-of-mass markers, per-segment colours, joint anchors and applied force vectors are available. Snapshot restores compare adapter identity and version and, when recorded, world configuration. Replay files carry adapter identity and version.

_Corrected 2026-09-19 (dogfood cycle 9): this paragraph ended "The §84 `app.stats.*` overlay surface is not implemented." It shipped on 2026-08-08 with the dev/production build split. `Application.stats` is a `FrameStats | null` — `null` unless `new Application({ stats: true })` asked for it, and always `null` in a production build, so a program reading `app.stats?.drawCalls` compiles and runs in both. Measured from a consumer seat in Chrome against the staged, packed, installed packages: `app.stats.drawCalls` was **4** and `app.stats.triangles` **4620** for a four-draw scene. What is genuinely absent is a **drawn** overlay widget; the numbers are there._

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/diagnostics`; publishes as `@danielsimonjr/fourjs-diagnostics`.

## Joint anchors and applied forces

Pass a `PhysicsWorld` to `collectJointAnchors(world, buffer)` to mark both attachment points and draw their links to the connected bodies. The bundled Rapier, Box2D and PhysJS adapters supply live local anchors. Third-party adapters can implement `SolverJointAccess.getJointAnchors`; a world using an adapter without this read contributes no joint geometry.

Set `world.captureAppliedForces = true` before stepping to record applied centre-of-mass and point force commands. After the step, `collectAppliedForces(world, buffer, { scale: 0.1 })` draws each input from its world-space application point, with 0.1 units of line length per newton. Forces applied at the centre of mass accumulate by body. Each point load keeps its own point and vector. Gravity, contact impulses, torques and joint reactions are separate quantities. A new step replaces the samples. Disabling capture, restoring a snapshot or disposing the world clears them. Failed steps publish no partial frame.

```ts
world.captureAppliedForces = true;
body.applyForceAtPoint(force, point);
world.step(1 / 60);
buffer.clear();
collectJointAnchors(world, buffer);
collectAppliedForces(world, buffer, { scale: 0.1 });
const streams = debugDrawStreams(buffer);
```

## Host overlays (§84)

Provide a `DiagnosticProviders` table under `DIAGNOSTIC_PROVIDERS` on a plugin host. Draw the registered providers into an `OverlaySurface` in registration order. The surface can be a canvas context. Use `drawRenderGraph` with the graph's passes or `drawOverlayBoxes` with projected batch bounds, atlas regions or layout boxes. The line stream also supports `collectPivot` and `collectLinearLimits`.

Clear a `PixelOverlay` each frame. Call `sample(x, y, pickingId?)` for every covered fragment before depth rejection, supplying an ID only for successful picking writes. Drawing in overdraw mode visualizes sample counts. Picking mode previews the low 24 bits, and `pickingIdAt` returns the full ID. This requires external instrumentation. A final color buffer alone cannot supply these samples.

### Collider outlines (§84)

Use the composition helper from `fourJS/diagnostics` to connect the scene's physics components to a line buffer. This keeps the standalone diagnostics package independent of physics and geometry.

```ts
import {
  collectColliderShapes,
  DebugDrawBuffer,
  debugDrawStreams,
} from "fourJS/diagnostics";

const lines = new DebugDrawBuffer();
lines.clear();
const drawn = collectColliderShapes(scene, lines, {
  dimension: "3d",
  filter: (collider) => world.getColliderHandle(collider) !== undefined,
});
if (drawn > 0) {
  const streams = debugDrawStreams(lines);
  // Use { ...streams, mode: "lines" } with BufferGeometry and an unlit
  // vertex-color material. Keep the overlay node at the scene origin.
}
```

Call once per physics world, clearing the shared buffer before the first call. Omit the filter to preview authored components before registration. Use the matching world dimension for each call. Offsets are relative to the nearest rigid body. Visual grouping nodes, pivot and scale do not change the physics shape. The collector reads the current body node's position and orientation. A solver can retain different state after edits that have not been synchronized. Hidden branches are skipped unless `includeHidden` is true. Disabled branches, disposed components and orphan colliders are skipped. Use `color` and `sensorColor` for solid and trigger wires.

All §24 shapes are supported, including compound children. Mismatched dimensions, unknown tags and invalid shapes raise errors. The collector draws analytic curves as chords, height fields as sample grids and indexed triangles with shared edges repeated. Convex hulls are rebuilt from the supplied points and require a nondegenerate volume. Filter large meshes and hulls when the cost matters. Solver-specific contact margins and generated internal shapes are outside the authored overlay. Overdraw and batch rectangles still need host samples.
