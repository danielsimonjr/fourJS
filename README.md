# fourJS

**One scene. Every dimension. Everything moves.**

fourJS is a unified JavaScript/TypeScript framework for building interactive
applications that combine 2D, 2.5D, and 3D graphics with animation, motion systems, and
physics in a single shared scene model. 2D shapes, 3D meshes, sprites, text, UI widgets,
rigid bodies, joints, and particle emitters are all nodes and components in one scene
graph, over one fixed-step simulation loop with interpolated rendering.

[Documentation](docs/README.md) · [Guides](docs/guides/README.md) · [Examples](examples/README.md) · [Package map](docs/Architecture/OVERVIEW.md#package-map-25-packages) · [Three.js migration](docs/guides/three-compatibility.md) · [Contributing](CONTRIBUTING.md)

CI builds and tests 25 workspace packages. The [§120 audit](docs/AUDIT-120.md#verdict)
covers **43/43** MVP requirements. It records narrower support for named layers,
physics debug drawing, 2D paths and strokes, and typography.
The [first public release](https://github.com/danielsimonjr/fourJS/releases/tag/v0.1.0)
shipped 24 packages. Check the exports of your installed version before adopting
a feature from this checkout.

## Quick start (§93)

### Use the published package

In an existing browser project, run `npm install @danielsimonjr/fourjs`.
Use the published scope when importing the application.

```js
import { Application } from "@danielsimonjr/fourjs/application";
```

Use `npm ls @danielsimonjr/fourjs` to find your version. To check which subpaths
it exposes, substitute that version in `npm view @danielsimonjr/fourjs@0.1.0 exports --json`.

### Run the workspace example

From the repository root, use the Bun version pinned in [package.json](package.json).
Build the packages before starting Vite so it can resolve their exports.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/first-2d-scene
```

Open the local URL Vite prints and drag a shape. The [first 2D scene](examples/first-2d-scene/main.ts)
uses the case-sensitive workspace name `fourJS`. Individual workspace packages use
`@fourjs/*`. The following shorter version needs a page with a `<canvas>` and a
TypeScript entry point. For a browser test of this program, see the
[quick start test](tests/browser/readme.spec.ts).

```ts
import { Application } from "fourJS/application";
import { circleGeometry2D } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { OrthographicCamera, createFullscreenViewport } from "fourJS/scene";
import { Renderable } from "fourJS/render";
import { WebglRenderer } from "fourJS/render-webgl";

const canvas = document.querySelector("canvas")!;
const renderer = new WebglRenderer();

// A world-unit view: right-handed, Y-up (§7a), radians and seconds everywhere.
const camera = new OrthographicCamera({
  left: -4,
  right: 4,
  bottom: -3,
  top: 3,
  near: 0.1,
  far: 10,
});
camera.position.set(0, 0, 5);

const app = new Application({
  renderer,
  canvas,
  views: [createFullscreenViewport(camera)],
});
renderer.resize(800, 600, window.devicePixelRatio);
app.scene.add(camera);

// One node: a flat 2D circle in the same graph a 3D mesh would join.
const circle = new Renderable(
  circleGeometry2D({ radius: 1 }),
  new UnlitMaterial({ color: [1, 0.5, 0.2, 1] }),
);
app.scene.add(circle);

// Simulation advances in fixed 1/60 s steps; rendering interpolates (§10).
app.poses.track(circle);
app.on("update", (time) => {
  circle.position.set(
    Math.cos(time.simulationTime),
    Math.sin(time.simulationTime),
    0,
  );
});

await app.initialize();
app.start();
let last = performance.now();
requestAnimationFrame(function frame(now) {
  app.step(Math.max(0, now - last) / 1000);
  last = now;
  requestAnimationFrame(frame);
});
```

**Give each transform one owner.** The example writes `circle.position` directly,
so the default `"manual"` owner works. To drive the circle with a tween, set
`circle.transformAuthority = "animation"` first. A conflicting write leaves the
circle in place and triggers a development warning. See [transform authority](docs/guides/transform-authority.md).

## Examples

Try the [3D scene](examples/first-3d-scene/main.ts) for perspective and lighting,
or use the [example catalog](examples/README.md) to choose a runnable app and
its build command.

## The four pillars

- **Scene** — one graph (`@fourjs/scene`) with nodes, typed events (§6b), components (§6a),
  transform authority (§42), cameras and viewports.
- **Render** — a shared [renderer interface](packages/render/src/index.ts)
  with WebGL 2, WebGPU, Canvas 2D and SVG backends. Explore the [WebGL implementation](packages/render-webgl/src/index.ts)
  and [its tests](packages/render-webgl/tests/).
- **Motion** — integrators, trajectories, kinematic control, steering, PID, springs,
  seeded randomness (`@fourjs/motion`), and authored animation (`@fourjs/animation`).
- **Physics** — the `@fourjs/physics` API with Rapier, Box2D and PhysJS
  adapters. Check [solver capabilities](docs/COMPATIBILITY.md) before choosing one.

The world is right-handed and Y-up in 2D and 3D. Angles use radians and time
uses seconds. The [fixed-step guide](docs/guides/fixed-step-simulation.md)
explains how rendering interpolates between simulation steps.

## Development

After installing dependencies, use `bun run find-api Application` to locate a
public symbol directly in source, even before building. Once built, run
`bun run test --package=scene` for one package’s tests. The
[contributor guide](CONTRIBUTING.md#2-commands) lists verification commands,
and the [package map](docs/Architecture/OVERVIEW.md#package-map-25-packages)
links each package to its source and tests.

## Specification

See [docs/SPECIFICATION.md](docs/SPECIFICATION.md) — the working reference for this
repository (parts I–XIII, sections 1–120 plus lettered insertions and appendices, no
duplicates). Its amendments table records each revision. The original
[docs/archive/four-js-specification.pdf](docs/archive/four-js-specification.pdf) is
preserved unchanged and **frozen at the pre-1.0 text**; [docs/ERRATA.md](docs/ERRATA.md)
documents its known defects and the old-to-new numbering map.

## Compatibility

The [compatibility tables](docs/COMPATIBILITY.md) list browser and runtime
support, renderer tiers, physics solvers, file formats and the plugin API.
Run `bun run check-compat` to compare generated entries with package declarations.

For Three.js r187, see the [import and migration guide](docs/guides/three-compatibility.md)
and the [parity tracker](docs/R187-PARITY-STATUS.md) for evidence and remaining gaps.

## License

MIT — see [LICENSE](LICENSE).
