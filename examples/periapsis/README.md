# Periapsis

[Open the simulation](https://danielsimonjr.com/fourJS/examples/periapsis/) or start a local server from the repository root.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/periapsis
```

For a production build, run `bun run periapsis:build`. Serve the entire `examples/periapsis/dist` directory over HTTP.
Keep the physics binary and its integrity manifest in `assets/wasm` beside the bundled modules.

## Fly through the gate

1. Select **Fly through** to start the 18-second circuit.
2. Drag **Flight path** to pause and position the camera. Select 5.25 seconds to see the gate crossing.
3. Select **Play**, then **Pulse** to accelerate the freighters and deflect the two hinged sensors.
4. Select **Instruments** to adjust drive power, switch bloom, inspect the draw counts or export the radar as SVG.
5. Select **Orbit** or **Survey** to leave the flight path. Drag to rotate the camera. Scroll to zoom.

Select a freighter in the scene to follow it. You can also select **Follow ship** in **Instruments**.
Use keys 1 to 4 with the scene focused to switch ships. Select **Orbit** to return to the station.
The camera uses a fourJS follow rig in the selected ship’s local frame.

With focus on the scene, press Space to pause or resume. Press P to pulse the drive.
The simulation starts paused when the browser requests reduced motion.
**Sound** enables a short spatial noise effect. Sound starts off.
**Reset** restores the orbital view, drive settings, freighters, sensors and solar sails.
The flight slider controls the camera only. The simulation clock keeps its value when you scrub.

## Compare systems

WebGL 2 and PhysJS are the defaults. Use the instrument links to reload with a different renderer or solver.
Add `?gpu=1` for WebGPU, `?solver=rapier` for Rapier or `?gpu=1&solver=rapier` for both.
WebGPU requires browser support and a secure context such as HTTPS or localhost.

The example uses all 25 workspace packages across these modes. Each row lists the fourJS entry points used for a particular task.

| Source                                                     | Entry points                                       | What to look for                                                                  |
| ---------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- |
| [Flight controls](main.ts)                                 | application, input, animation, diagnostics         | Fixed updates, keyboard controls, pulse timeline and draw statistics              |
| [Transfer route](transfer.four.json) and [camera](main.ts) | assets, serialization, motion, math                | Ten scene nodes define the closed Catmull–Rom curve on the radar.                 |
| [Station](station.ts) and [planet](space.ts)               | scene, geometry, materials, render, core           | Batched asteroids, seeded stars, a procedural atmosphere and rotating gate panels |
| [Render loop](main.ts)                                     | render-webgl, render-webgpu                        | Two graphics backends with separate bloom targets                                 |
| [Flight instruments](../flight-map.ts)                     | render-canvas, render-svg                          | The HUD and the exported chart share an orthographic scene.                       |
| [Freighters](fleet.ts)                                     | physics, physics-physjs, physics-rapier, particles | Guidance applies forces at 120 Hz. Each engine emits a particle trail.            |
| [Sensor arms](booms.ts)                                    | physics-box2d                                      | Hinges constrain the two moving probes to the station plane.                      |
| [Sails and markings](systems.ts)                           | physics-soft, ui, text, scene/audio                | Pinned cloth, a label with a glyph atlas and a spatial drive effect               |

To change the route, edit the waypoint positions in the scene document.
The radar samples the same trajectory as the flight camera.
For a smaller example of each technique, see the [interactive studies](../README.md#interactive-3d-scenes).
