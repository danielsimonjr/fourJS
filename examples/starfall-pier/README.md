# Starfall Pier

[Visit the park](https://danielsimonjr.com/fourJS/examples/starfall-pier/) in a browser with WebGL 2.

The [Three.js roller coaster example](https://threejs.org/examples/#webxr_vr_rollercoaster) inspired the front seat view.
The park uses original geometry and fourJS for all rendering and motion.

## Run the example

Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/starfall-pier
```

Run `bun run starfall-pier:build` to build the production files in `examples/starfall-pier/dist`.

## Explore the park

- Select **Park**. Drag to orbit and scroll to zoom.
- Select **Coaster** for a front seat view. The speed display uses kilometres per hour.
- Select **Ferris wheel** to ride the first gondola. The display shows the camera height above the deck.
- Select **Pause** or **Play**, or focus the canvas and press Space.
- Drag **Ride position** to pause and move through a lap. The park view uses the coaster clock.
- Select **Night** or **Sunset** to change the sky and lighting.
- Select **Reset** to return to the park at sunset and rewind all rides. Playback keeps its current state.

The park starts paused if the browser requests reduced motion.

## How the scene works

- [The coaster](coaster.ts) follows a closed Catmull–Rom curve. A table maps time to distance along the track.
  The lead car exchanges potential and kinetic energy without friction. The other cars follow at fixed distances.
  Track curvature controls the bank of the train and the camera.
- [The midway](midway.ts) moves 20 gondolas around the hub. Each cabin stays upright with a small swing.
  A separate rotation drives the carousel. The horses rise and fall in sequence.
- [The model builder](../model.ts) combines parts that share a material within each assembly.
  The [boardwalk](boardwalk.ts) uses the same builder for its stalls, lamps and marquee.
- [The bay](bay.ts) uses seeded noise for the sky and a normal map for the water.
  A fourJS water surface captures the reflection. Each spark follows a timed arc so you can rewind the fireworks.
- [The render loop](main.ts) updates the rides and camera from one clock. Shadow maps and bloom light the pier.
