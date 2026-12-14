# Workers and cross-origin isolation

§88 defines three operating modes for fourJS applications. This guide states
what each mode is, **what actually ships today**, and the deployment
requirement (COOP/COEP headers) that §88 obliges the documentation to cover.

## Choose a mode

- **Main thread** runs input, simulation and rendering on the page.
- **Worker rendering** keeps the DOM on the page. Transfer an
  `OffscreenCanvas` to a dedicated worker and pair `forwardCanvasInput`
  with `WorkerCanvasInput` over a message port. The [browser fixture](../../tests/browser/fixtures/offscreen-worker.ts)
  draws directly on WebGL2 and presents WebGPU through readback. The
  [tests](../../tests/browser/offscreen.spec.ts) exercise resizing and input.
- **Split simulation** keeps rendering on the page. `SplitSimulation`
  sends one request at a time to a dedicated worker and returns a state snapshot.
  The worker owns the scene and advances its clock.

## Design a simulation that runs in either context

- **The engine never touches the DOM.** `Application` takes a canvas and a
  constructed renderer; `PointerInput` reads only three structural members of
  its surface (`addEventListener`, `removeEventListener`,
  `getBoundingClientRect`) — a postMessage-fed stand-in satisfies it.
- **Simulation is headless by construction.** An `Application` without a
  renderer runs the identical event trace (§33); the determinism suites
  already run whole simulations in plain Node processes.
- **Fixed-step state is snapshottable** (§34) and pose data flows through
  `PoseBuffer` — a compact, copyable structure — rather than through live
  scene reads.

A worker-ready structure you can adopt now: keep everything below the frame
loop free of `window`/`document`, and feed elapsed time in from outside.
The same simulation can run on the page or in a worker.

```ts
// simulation.ts — no DOM access anywhere below this line.
import { Application } from "fourJS/application";
import { Vector3 } from "fourJS/math";
import { MotionComponent, MotionSystem } from "fourJS/motion";
import { Group } from "fourJS/scene";

export function createSimulation() {
  const app = new Application({ fixedTimeStep: 1 / 60 });
  const rotor = new Group();
  rotor.name = "rotor";
  rotor.transformAuthority = "kinematic";
  rotor.addComponent(
    new MotionComponent({ angularVelocity: new Vector3(0, 0, 8) }),
  );
  app.scene.add(rotor);

  const motion = new MotionSystem();
  app.systems.register(motion);
  motion.track(rotor);

  return {
    ready: app.initialize().then(() => {
      app.start();
    }),
    // The host — rAF loop or worker message pump — feeds elapsed seconds:
    step: (elapsedSeconds: number) => {
      app.step(elapsedSeconds);
    },
    // The host reads poses out; in a worker this becomes a posted buffer:
    rotorAngle: () =>
      2 * Math.atan2(rotor.transform.rotation.z, rotor.transform.rotation.w),
  };
}
```

## Run the simulation in a worker

Create the worker once. The host controls the frame cadence. Its input here
is elapsed seconds, and the state contains one angle. Await the reply before
submitting another step. An overlapping call rejects instead of growing a queue.

```ts
// host.ts
import { SplitSimulation } from "fourJS/core";

const simulation = new SplitSimulation<number>(
  () =>
    new Worker(new URL("./rotor.worker.ts", import.meta.url), {
      type: "module",
    }),
  1,
);
const [angle] = await simulation.step(1 / 60);
// Draw with angle on the main thread. Dispose when leaving this scene.
simulation.dispose();
```

```ts
// rotor.worker.ts
import type { SimulationStep } from "fourJS/core";
import { createSimulation } from "./simulation.js";

const rotor = createSimulation();
await rotor.ready;
self.onmessage = ({ data }: MessageEvent<SimulationStep<number>>) => {
  const { input, state } = data;
  rotor.step(input);
  state[0] = rotor.rotorAngle();
  self.postMessage(
    state,
    state.buffer instanceof ArrayBuffer ? [state.buffer] : [],
  );
};
```

Each request carries a reusable `Float64Array`. Write its complete contents
before posting it back and stop writing until the next request. The host
copies out each completed frame so the renderer can retain it. A worker
failure ends the stream. See the [worker tests](../../packages/core/tests/split-simulation.test.ts)
for both buffer modes, concurrent calls and shutdown.

## Cross-origin isolation (the deployment requirement)

Split-simulation mode's shared state buffers require `SharedArrayBuffer`,
which browsers gate behind **cross-origin isolation**. Serve these response headers to enable sharing:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Check these dependencies before enabling isolation.

- Every embedded cross-origin resource (fonts, images, wasm — including
  solver wasm if you move it off the bundled base64 images) must itself send
  `Cross-Origin-Resource-Policy` or be loaded with `crossorigin` + CORS.
- Third-party iframes that are not COEP-compatible will stop loading.
- If isolation is unavailable or the host lacks `SharedArrayBuffer`,
  `SplitSimulation` transfers an `ArrayBuffer` in both directions. Check
  `simulation.shared` to see which path is active. Pass `false` as the
  third constructor argument to force transfers.
- Allow the worker script in your deployment’s `worker-src` policy.

## Cross-references

- §88 (threading and workers), §33/§34 (headless simulation and snapshots),
  §45 (application model), §37 (async solver initialization).
- `tests/determinism/` — whole simulations running headless in child Node
  processes, the existence proof for the simulation half.
