# Skyreef

[Join the migration](https://danielsimonjr.com/fourJS/examples/skyreef/). A sky whale carries a city through the clouds.
Seven mantas circle the whale. Call the aurora to open an orrery above the citadel.

## Run the example

Run these commands at the repository root.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/skyreef
```

Run `bun run skyreef:build` for a production build. Serve the complete `examples/skyreef/dist` directory over HTTP.
Keep the physics binary and its integrity manifest in `assets/wasm`.

## Explore

- **Orbit** shows the migration. Drag to rotate and scroll to zoom.
- **Citadel** takes you to the observatory. Look for cloth pennants beside the central tower.
- **Flyby** follows a 36-second route. Drag the slider to pause and position the camera. Select **Play** to resume.
- **Manta** follows one animal. Select the button again to switch animals. You can also select a manta in the scene.
- **Call aurora** opens two rings, brightens the sky, lifts the flock and increases the wind.
  Select **Calm skies** to reverse the effect. Both buttons change the sky immediately during pause.
- **Flight log** shows the migration chart, active renderer, solver and draw counts.
  The arrow shows the camera heading. The dotted line shows the flyby. Select **Save SVG** to export the chart.
- **Wind sound** enables spatial wind noise. Sound starts off.

Focus the scene and press Space to pause or play. Press A to switch the aurora. Press 1–7 to select a manta.
The simulation starts paused when the browser requests reduced motion. The flyby slider changes only the camera time.

## Compare systems

The default uses WebGL 2 and PhysJS. Select the links in **Flight log** to reload with another renderer or solver.
The options are [Rapier](?solver=rapier), [WebGPU](?gpu=1) and [WebGPU with Rapier](?gpu=1&solver=rapier).
WebGPU needs a compatible browser and a secure context such as HTTPS or localhost.

The example uses all 25 fourJS packages across these modes. The table maps the features to their source.

| Source                                   | Package areas                                      | Behavior                                                                                                          |
| ---------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Whale](whale.ts) and [city](citadel.ts) | geometry, math, materials, scene                   | Lofted sections form the skin. WaveDeformer flexes the tail and flukes while the city stays level.                |
| [Sky](sky.ts) and [orrery](corona.ts)    | core, render                                       | A seeded panorama surrounds dynamic aurora curtains and 960 sparks.                                               |
| [Flight controls](main.ts)               | fourjs, input, animation, diagnostics              | The application runs fixed steps, routes keyboard events, seeks a weather timeline and records render statistics. |
| [Voyage](voyage.four.json)               | assets, serialization, motion                      | A scene document supplies the route for the Catmull–Rom camera. A follow rig tracks a manta.                      |
| [Graphics](main.ts)                      | render-webgl, render-webgpu                        | The selected renderer draws the scene and bloom passes into separate targets.                                     |
| [Mantas](flock.ts)                       | physics, physics-physjs, physics-rapier, particles | Forces guide seven rigid bodies. A raycast selects a body. Each animal leaves a trail of glowing particles.       |
| [Lanterns](pendants.ts)                  | physics-box2d                                      | Five hinges suspend lamps beneath the whale. The lamps swing in the wind.                                         |
| [Festival](festival.ts)                  | physics-soft, text, ui, scene audio                | Cloth panels flutter on the spires. A label positions the port name. A spatial emitter follows the city.          |
| [Flight map](../flight-map.ts)           | render-canvas, render-svg                          | A separate orthographic view supplies both the live chart and the downloadable vector drawing.                    |

The body wave uses the original vertex positions on every update. Repeated poses do not accumulate drift.
The city and whale share a moving parent. The body wave starts behind the main terraces.
The mantas and lanterns follow separate 3D and 2D simulations at 60 steps per second.
