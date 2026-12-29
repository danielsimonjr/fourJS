# Examples

## Scene editor

[Open the editor](https://danielsimonjr.com/fourJS/editor/) to build a 3D scene in your browser.
Run `bunx vite examples/editor` to work on the [editor locally](editor/).
Run `bun run editor:build` for a production build.

## Christmas at Rockefeller Center

Run `bunx vite examples/rockefeller` to visit the [Christmas tree and rink](rockefeller/).
Run `bun run rockefeller:build` to build the example.

## Skyreef

Run `bunx vite examples/skyreef` to follow the [sky whale migration](skyreef/).
Run `bun run skyreef:build` to build the example.

## Starfall Pier

Run `bunx vite examples/starfall-pier` to ride the roller coaster and Ferris wheel at [Starfall Pier](starfall-pier/).
Run `bun run starfall-pier:build` to build the park.

## Periapsis

Launch [the orbital station](periapsis/) with `bunx vite examples/periapsis`.
Run `bun run periapsis:build` for its production build.

## Interactive 3D scenes

Drag to orbit. Scroll to zoom. Pause to compare settings.

The new studies explore [terrain](https://threejs.org/examples/#webgl_geometry_terrain),
[convex hulls](https://threejs.org/examples/#webgl_geometry_convex),
[spline extrusion](https://threejs.org/examples/#webgl_geometry_extrude_splines),
[colored lines](https://threejs.org/examples/#webgl_lines_colors),
[moving lights](https://threejs.org/examples/#webgl_lights) and
[surface sampling](https://threejs.org/examples/#webgl_instancing_scatter).
The links show the reference topics. Each local study uses fourJS for its scene and rendering.

- [Nested orbits](nested-orbits/) — `bunx vite examples/nested-orbits`
- [Trefoil knot](trefoil-knot/) — `bunx vite examples/trefoil-knot`
- [Porcelain wave](porcelain-wave/) — `bunx vite examples/porcelain-wave`
- [Orbital planes](orbital-planes/) — `bunx vite examples/orbital-planes`
- [Spring ripple](spring-ripple/) — `bunx vite examples/spring-ripple`
- [Elastic tower](elastic-tower/) — `bunx vite examples/elastic-tower`
- [Pinwheel](pinwheel/) — `bunx vite examples/pinwheel`
- [Ripple grid](ripple-grid/) — `bunx vite examples/ripple-grid`
- [Crystal shell](crystal-shell/) — `bunx vite examples/crystal-shell`
- [Terrain atlas](terrain-atlas/) — `bunx vite examples/terrain-atlas`
- [Convex lantern](convex-lantern/) — `bunx vite examples/convex-lantern`
- [Spline ribbon](spline-ribbon/) — `bunx vite examples/spline-ribbon`
- [Color loom](color-loom/) — `bunx vite examples/color-loom`
- [Prism lights](prism-lights/) — `bunx vite examples/prism-lights`
- [Scatter garden](scatter-garden/) — `bunx vite examples/scatter-garden`

The next six studies use fourJS to explore the linked Three.js topics.

| Study                           | Reference                                                                        | Run                                |
| ------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| [Enamel vase](enamel-vase/)     | [Geometries](https://threejs.org/examples/#webgl_geometries)                     | `bunx vite examples/enamel-vase`   |
| [Tide surface](tide-surface/)   | [Color mapping](https://threejs.org/examples/#webgl_geometry_colors_lookuptable) | `bunx vite examples/tide-surface`  |
| [Phase tracer](phase-tracer/)   | [Dashed lines](https://threejs.org/examples/#webgl_lines_dashed)                 | `bunx vite examples/phase-tracer`  |
| [Neon type](neon-type/)         | [3D text](https://threejs.org/examples/#webgl_geometry_text)                     | `bunx vite examples/neon-type`     |
| [Spiral galaxy](spiral-galaxy/) | [Dynamic points](https://threejs.org/examples/#webgl_points_dynamic)             | `bunx vite examples/spiral-galaxy` |
| [Golden spiral](golden-spiral/) | [Repeated meshes](https://threejs.org/examples/#webgl_instancing_dynamic)        | `bunx vite examples/golden-spiral` |

## Running one

From the repository root, install dependencies and build the workspace once.
Then start Vite and open the URL it prints.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/first-2d-scene
```

Replace `first-2d-scene` with any directory below. For example, run
`bunx vite examples/flagship/motor-digital-twin` to try the motor simulation.
The links open the source. The last column builds one site for production.

## Start with a scene

| Example                        | What to try                                                 | Build                          |
| ------------------------------ | ----------------------------------------------------------- | ------------------------------ |
| [2D shapes](first-2d-scene/)   | Drag a shape and watch the tweens and timeline.             | `bun run example:build`        |
| [3D lighting](first-3d-scene/) | Compare the sizes of two spheres at different depths.       | `bun run first-3d-scene:build` |
| [Canvas 2D](canvas-backend/)   | Draw a disc and a box with an orthographic camera.          | `bun run canvas-backend:build` |
| [glTF model](gltf-model/)      | Load a model with `AssetManager` and instantiate its nodes. | `bun run gltf-model:build`     |
| [User interface](ui-demo/)     | Move focus between controls with the keyboard.              | `bun run ui-demo:build`        |

For a glTF file with an external buffer, `createGltfLoader()` uses the global
`fetch`. If your runtime lacks one, supply `createGltfLoader({ fetch })`. See
[the loader example](gltf-model/main.ts) and [asset handling](../packages/assets/README.md).

## Explore motion and physics

| Example                                       | What to try                                                        | Build                          |
| --------------------------------------------- | ------------------------------------------------------------------ | ------------------------------ |
| [Physics playground](physics-playground/)     | Click to apply impulses in the 2D and 3D worlds.                   | `bun run playground:build`     |
| [Character controller](character-controller/) | Use WASD to move, Space to jump and the arrow keys to look around. | `bun run character:build`      |
| [Motorized linkage](mechanism/)               | Change the speed of a slider–crank or let it coast.                | `bun run mechanism:build`      |
| [Animation blending](blending/)               | Switch a chain between animation and ragdoll physics.              | `bun run blending:build`       |
| [Particle fountain](particles-demo/)          | Click to add a burst and watch particles bounce.                   | `bun run particles-demo:build` |
| [Soft bodies](soft-body/)                     | Compare a cloth pinned at two corners with a hanging rope.         | `bun run soft-body:build`      |

## Combine systems

| Example                                                             | What to try                                                                           | Build                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------ |
| [One scene, everything moves](flagship/one-scene-everything-moves/) | Pause, slow down or step through a scene with meshes, joints, particles, text and UI. | `bun run flagship:build` |
| [Motor digital twin](flagship/motor-digital-twin/)                  | Change the target speed, introduce a fault, then record and replay the result.        | `bun run twin:build`     |

## Build and preview

`bun run examples:build` builds the 39 sites above. Each writes to its own
`dist/` directory. After a build, run `bunx vite preview examples/first-2d-scene`
to serve that site or `bun run size` to check the [bundle limits](../.size-limit.json)
after building the full set.

Three additional entry points reuse existing scenes. Edit the shared scene
to change its behavior. Build these paths individually when testing their URLs.

| Entry point                                 | Shared scene                              | Build                                           |
| ------------------------------------------- | ----------------------------------------- | ----------------------------------------------- |
| [First animation](first-animated-scene/)    | [2D shapes](first-2d-scene/)              | `bunx vite build examples/first-animated-scene` |
| [First physics scene](first-physics-scene/) | [Physics playground](physics-playground/) | `bunx vite build examples/first-physics-scene`  |
| [Mixed 2D and 3D](mixed-scene/)             | [Physics playground](physics-playground/) | `bunx vite build examples/mixed-scene`          |

The [Pages workflow](../.github/workflows/docs.yml) lists the sites available
online. For implementation details, see the [guides](../docs/guides/README.md)
and [browser tests](../tests/README.md).
