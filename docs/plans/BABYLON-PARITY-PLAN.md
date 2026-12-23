# Babylon.js parity implementation plan

[Tracker #1756](https://github.com/danielsimonjr/fourJS/issues/1756) · [Current evidence and boundaries](../BABYLON-PARITY-STATUS.md)

No Babylon package is installed any more. The differential tests use results recorded from 9.40.0, and the live inventory check from #1757 was removed. The queue below keeps the original tickets.

The first delivery established the P0 inventory and initial fixtures. A ticket can extend beyond that delivery. Check GitHub for current state. Keep changes independently reviewable, with a native API, negative tests and a documented conversion for each upstream operation.

## Order and dependencies

1. Freeze the baseline before changes to naming or engine behavior. Land math before world transforms and vertex comparisons. Geometry and animation can proceed independently against that baseline.
2. Use one asymmetric scene for camera, input and GLB work. Include a parented mesh, two differently named animation targets, two materials and a nonuniform transform. Resolve orientation, time and channel packing before pixel comparisons. Exercise KHR_materials_variants with required and optional declarations before attempting whole-scene conversion.
3. Reuse the scene for fixed-step collision and picking. Compare after each step, record adapter capabilities and ensure only one system owns each transform. Unblock render graph work with deterministic camera and material inputs. Use lifecycle tests from the scene work for audio and XR.
4. Port a small application across those paths. Inventory missing methods and registration side effects at the call sites. Decide separately whether import aliases warrant an RFC. Treat new solvers, editor infrastructure and general graph interpreters as design decisions.

## Queue and exit tests

### [#1757](https://github.com/danielsimonjr/fourJS/issues/1757) P0 · Pin the core surface and run differential tests in CI

Work in `tools, docs`. Snapshot every runtime name by upstream module and list native spelling candidates. Fail on drift and report missing evidence separately.

Reproduce after a frozen install. Demonstrate a negative check and run the existing r187 guard unchanged.

### [#1758](https://github.com/danielsimonjr/fourJS/issues/1758) P0 · Compare geodesy, Halton sampling and coordinate conventions

Work in `math`. Map angles, ellipsoid radii, axis order and sequence wrap. Extend to ECEF local frames and handedness conversion.

Compare equator, poles, nonzero elevation and reset behavior. Check inverse transforms and precision near singularities.

### [#1759](https://github.com/danielsimonjr/fourJS/issues/1759) P0 · Implement tiled ground and review mesh builder topology

Work in `geometry`. Compare CreateTiledGroundVertexData with a native builder. Preserve tile seams, precision, UVs and front faces. Audit ribbon and extrusion closure.

Compare asymmetric subdivisions and extents, normals and triangles. Bound allocations and reject invalid dimensions before allocation.

### [#1760](https://github.com/danielsimonjr/fourJS/issues/1760) P0 · Support target masks and verify animation group playback

Work in `animation`. Compare include, exclude, disabled and edited masks. Map names to native target ownership and document resynchronization.

Test shared targets, removal during playback, pause and restart, event ordering and final transform release. Distinguish frames from seconds.

### [#1761](https://github.com/danielsimonjr/fourJS/issues/1761) P1 · Compare scene lifecycle, actions, picking and GUI input

Work in `scene, input, ui`. Trace Scene and Observable callbacks through add, reparent, dispose and reentrant listeners. Replay device events through picking and GUI focus.

Assert closest hit, pointer capture and cancellation, keyboard traversal and gamepad disconnect. Verify disposal removes listeners.

### [#1762](https://github.com/danielsimonjr/fourJS/issues/1762) P1 · Map cameras, lighting and PBR texture conventions

Work in `scene, materials, render`. Reproduce ArcRotateCamera poses and projection. Map light falloff, exposure, color spaces, normal Y and occlusion/roughness/metallic channels.

Use asymmetric geometry and labeled texels. Compare matrices and linear pixels on WebGL2 and WebGPU with explicit tolerances.

### [#1763](https://github.com/danielsimonjr/fourJS/issues/1763) P1 · Verify glTF import, export and scene round trips

Work in `assets, serialization, fourjs`. Compare @babylonjs/loaders and serializers on one pinned GLB with hierarchy, skin, morph, PBR and animation. Separate .babylon schema feasibility.

Check transformed vertices, channels, time and resource release. Exercise malformed offsets, oversized buffers and forbidden external URIs.

### [#1764](https://github.com/danielsimonjr/fourJS/issues/1764) P1 · Compare physics queries, controllers and navigation

Work in `physics, motion`. Map Physics V2 ray, shape cast, collision filters and trigger semantics through stable adapters. Separate waypoint routing from navmesh requirements.

Replay fixed steps for slopes, obstacles, misses and contact changes. Compare hit order, normals and path validity. Record unsupported solver features.

### [#1765](https://github.com/danielsimonjr/fourJS/issues/1765) P2 · Test frame graph, shadows, post-processing and compute

Work in `render, render-webgl, render-webgpu`. Trace FrameGraph dependencies, transient lifetimes and resize. Map shadow filtering, bloom and output transforms. Assess node graph translation separately.

Test read/write hazards, MSAA resolve, device loss and unsupported compute paths. Capture reference frames and resource counts across disposal.

### [#1766](https://github.com/danielsimonjr/fourJS/issues/1766) P2 · Compare particle emitters, sprites and GPU simulation

Work in `particles, render`. Map emitter sampling, gradients, lifetime and sprite sheet progression. Distinguish CPU and GPU feature sets.

Use fixed input samples and timestep. Compare distributions, bounds and expired counts. Verify fallback and buffer cleanup on restart.

### [#1767](https://github.com/danielsimonjr/fourJS/issues/1767) P2 · Verify spatial audio, XR and physical device lifecycle

Work in `fourjs, input`. Trace listener orientation, attenuation and suspended contexts. Compare WebXR session entry, reference spaces, controllers and exit.

Automate mock failures and teardown. Attach owner-run headset, multitouch and audio evidence with device and browser versions before hardware credit.

The maintainer [deferred all three physical checks](../BABYLON-HOSTS.md) for this sprint. Each remains unverified until the corresponding device evidence is available.

### [#1768](https://github.com/danielsimonjr/fourJS/issues/1768) P2 · Audit inspector, extension packages and application migration

Work in `diagnostics, fourjs, docs`. Inventory separate GUI, inspector, material library and tooling routes. Port a minimal application with explicit native imports and list unresolved symbols.

Run the port from built packages. Verify debug overlay teardown and report bundle cost. Document unsupported deep imports, global registrations and editor formats.

## Review and release

For each change, run affected package tests and coverage, then the build, `check-reference` and `check-parity-score`, lint, documentation checks and applicable browser and size gates. Keep the repository's 95% thresholds. Record platform, backend, feature flags, precise input, tolerance and reference version for each result. A skipped device test stays unverified. To compare with a newer Babylon release, install the package temporarily, [record every comparison again](../../tools/reference/README.md) and review each changed value. Retain regression fixtures for intentionally different behavior.
