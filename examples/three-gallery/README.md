# fourJS × Three.js

Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/three-gallery
```

Open the URL that Vite prints. Select a study to update the URL.
Drag to orbit. Scroll or pinch to zoom. Pause the animation to compare slider settings.
Reset restores the camera, time and slider. The gallery starts paused if you prefer reduced motion.

| URL fragment | Study          | Technique                       |
| ------------ | -------------- | ------------------------------- |
| #gimbal      | Nested orbits  | Tilt concentric tori            |
| #trefoil     | Trefoil knot   | Sweep a tube along a curve      |
| #lathe       | Porcelain wave | Revolve a profile               |
| #orbits      | Orbital planes | Sample elliptical trajectories  |
| #ripple      | Spring ripple  | Adjust spring damping           |
| #twist       | Elastic tower  | Blend easing functions          |
| #pinwheel    | Pinwheel       | Generate a seeded spiral        |
| #grid        | Ripple grid    | Animate instances               |
| #shell       | Crystal shell  | Blend sphere and cube positions |

The [Three.js examples](https://github.com/mrdoob/three.js/tree/dev/examples) inspired this collection.
The studies generate all shapes and points locally. Three.js and its types are development dependencies.

- [Geometry](forms.ts) shares fourJS vertex and index arrays with Three.js.
- [Motion](motion.ts) uses fourJS trajectories and easing functions.
- [Fields](fields.ts) uses fourJS seeded randomness and vector math.
- [The viewer](main.ts) manages the WebGL renderer, OrbitControls, time and resource disposal.

To add a study, implement [Study](types.ts) in a category module. Use a unique URL fragment.
Add objects to the supplied scene. Return a function that takes elapsed seconds and a slider value from zero to one.
The function must support repeated calls at the same time and a reset to zero.
Update the study count in the [browser test](../../tests/browser/three-gallery.spec.ts).

Run `bun run gallery:build` to build only this site.
Run `bun run examples:build` before `bunx playwright test three-gallery --project=chromium`.
The shared test configuration starts all example servers.
