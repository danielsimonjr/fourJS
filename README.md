# fourJS

Build 2D and 3D scenes in JavaScript or TypeScript. Shapes, meshes, text,
controls and physics bodies share a scene graph and a simulation clock.
You can draw a scene in a browser or step the simulation without a renderer.

[Website](https://danielsimonjr.com/fourJS/) · [API reference](https://danielsimonjr.com/fourJS/reference/) · [Buy me a coffee](https://buymeacoffee.com/danielsimonjr)

[Open editor](https://danielsimonjr.com/fourJS/editor/) · [Install the editor](examples/editor/README.md#install-the-web-app) · [Documentation](docs/README.md) · [Guides](docs/guides/README.md) · [Examples](examples/README.md) · [Three.js migration](docs/guides/three-compatibility.md) · [Contributing](CONTRIBUTING.md)

## Quick start (§93)

### Run the workspace example

From the repository root, use the Bun version in [package.json](package.json).
The examples import built packages, so build once before starting Vite.

```sh
bun install --frozen-lockfile
bun run build
bunx vite examples/first-2d-scene
```

Open the URL Vite prints and drag a shape. Read [the scene source](examples/first-2d-scene/main.ts)
or try [lighting and perspective](examples/first-3d-scene/main.ts),
[physics](examples/physics-playground/main.ts) or [loading a model](examples/gltf-model/main.ts).

### Use the published package

In an existing project, run `npm install @danielsimonjr/fourjs` or `bun add @danielsimonjr/fourjs`. This example
advances a simulation by one frame in an ES module.

```js
import { Application } from "@danielsimonjr/fourjs/application";

const app = new Application({ renderer: false });
await app.initialize();
app.start();
app.step(1 / 60);
console.log(app.scheduler.time.simulationTime);
app.dispose();
```

### Choose the right import

| Where you run the code | Application                         | Scene                         |
| ---------------------- | ----------------------------------- | ----------------------------- |
| This workspace         | `fourJS/application`                | `fourJS/scene`                |
| Installed npm package  | `@danielsimonjr/fourjs/application` | `@danielsimonjr/fourjs/scene` |

The workspace name `fourJS` is case-sensitive. The [package map](docs/Architecture/OVERVIEW.md#package-map)
also lists individual libraries. Check your version with `npm ls @danielsimonjr/fourjs`.
For example, `npm view @danielsimonjr/fourjs@0.1.0 exports --json` lists the
paths in 0.1.0. That release predates the [Three.js adapters](docs/guides/three-compatibility.md).

### Draw an animated circle

Use the workspace imports below in a browser entry point with a `<canvas>`
on the page. The camera looks down the negative Z axis. The circle moves in
the XY plane. Use seconds for time and radians for angles. See the [browser test](tests/browser/readme.spec.ts).

```ts
import { Application } from "fourJS/application";
import { circleGeometry2D } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { OrthographicCamera, createFullscreenViewport } from "fourJS/scene";
import { Renderable } from "fourJS/render";
import { WebglRenderer } from "fourJS/render-webgl";

const canvas = document.querySelector("canvas")!;
const renderer = new WebglRenderer();

// World coordinates are right-handed with Y up.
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

// Add the circle to the scene.
const circle = new Renderable(
  circleGeometry2D({ radius: 1 }),
  new UnlitMaterial({ color: [1, 0.5, 0.2, 1] }),
);
app.scene.add(circle);

// Track the circle so the renderer can interpolate between steps.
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

Visit [Rockefeller Center at Christmas](examples/rockefeller/README.md), ride the sky whale in [Skyreef](examples/skyreef/README.md), visit [Starfall Pier](examples/starfall-pier/README.md), fly through [Periapsis](examples/periapsis/README.md) or explore [21 interactive 3D scenes](examples/README.md#interactive-3d-scenes) rendered by fourJS.

Choose a scene in the [example catalog](examples/README.md) or follow a
[guide](docs/guides/README.md). The [fixed-step guide](docs/guides/fixed-step-simulation.md)
explains why the example passes elapsed seconds to `app.step`.

## The four pillars

- [Scene](packages/scene/README.md) holds nodes, components, cameras and viewports.
- [Rendering](packages/render/README.md) draws the same scene with WebGL 2, WebGPU, Canvas 2D or SVG.
- [Motion](packages/motion/README.md) and [animation](packages/animation/README.md) move nodes over time.
- [Physics](packages/physics/README.md) connects rigid bodies to Rapier, Box2D or PhysJS.

See the [architecture guides](docs/Architecture/) for package boundaries and frame order.
Explore [imports and test reachability](docs/Architecture/OVERVIEW.md#repository-reports) across the workspace.

## Development

After installing dependencies, run `bun run find-api Mesh` to see each public
import, definition and test command. This works before the first build.
After building, run `bun run test --package=scene` to test one of the 26 workspace packages.

[Contributor commands](CONTRIBUTING.md#2-commands) · [Package map](docs/Architecture/OVERVIEW.md#package-map) · [API by task](docs/Architecture/API.md)

## Compatibility

See [browser, renderer, solver and file support](docs/COMPATIBILITY.md).
For Three.js r187, check [supported imports](docs/guides/three-compatibility.md)
and [known gaps](docs/R187-PARITY-STATUS.md).

## Specification

The [working specification](docs/SPECIFICATION.md) defines the engine.
The [MVP audit](docs/AUDIT-120.md#verdict) covers **43/43** requirements and
lists the limits of each feature. The [errata](docs/ERRATA.md) explain how the
original [PDF](docs/archive/four-js-specification.pdf) differs from the current text.

## License

MIT — see [LICENSE](LICENSE).
