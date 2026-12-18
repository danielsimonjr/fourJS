# @fourjs/input

Input, pointer events, and picking. Part of [fourJS](../../README.md).

Implements §71 and the MVP subset of §72 in [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped in Phase 3a (§106a), with the keyboard source added 2026-08-07 (gap A-10).

## What's here

- **Picking (§71)** — `pick` / `createPickRay` over the `Pickable` contract (ray vs. AABB and oriented-box tests, Y-up NDC), returning `PickHit` records. `node.hitTestMode` selects `"bounds"` / `"geometry"` / `"pixel"` / `"gpu"` (the last is skipped here — RFC 0005's id-buffer pass answers through `PickProvider`).
- **Custom raycasting** — set `node.hitTestMode = "custom"` and supply `customRaycast(localOrigin, localDirection, boundsDistance)` on its candidate. Return a world-space distance or `null`. The callback runs after the bounds test and works with both camera and node rays.
- **Named layers (§46)** — use `pickables: pickablesOnLayers(() => candidates, layerMask("editor"))` in `PointerInput`. The helper checks live node masks on each pick, including GPU results and ray fallback. Pointer capture continues until release.
- **`PickProvider`** — render-free GPU/pixel seam (`pick(ndcX, ndcY): Promise<string | undefined>`). A `Map` satisfies it with no GPU; `fourJS`'s `createPickProvider` adapts a `@fourjs/render` `PickingService`. Pass it as `PointerInputOptions.pickProvider`. Omit it and every handler stays fully synchronous.
- **Propagation (§72, §6b)** — `SceneInputEvent` (target + `stopPropagation`), `buildPropagationPath`, and `dispatchThreePhase`: the DOM-mirroring capture → target → bubble walk every input event shares, with capture-phase listener keys under `CAPTURE_KEY_PREFIX`. Node event types are added to `@fourjs/scene`'s `NodeEventMap` via declaration merging.
- **Pointer events (§72 subset)** — `ScenePointerEvent` and `dispatchPointerEvent`, plus pointer capture. Every event carries `pointerType` (`PointerDeviceType`: `"mouse" | "pen" | "touch"`, absent when the source did not say or said something the union does not name), and the engine reads it for one rule: a mouse keeps its hover across its own release, where a finger or a stylus does not.
- **Key events (§72)** — `SceneKeyEvent` (`key`, `code`, grouped `modifiers`, `repeat`, `preventDefault`) and `dispatchKeyEvent`, over the same three phases.
- **`PointerInput`** — the DOM pointer source over a `PointerSurface`, with click-vs-drag disambiguation (`DEFAULT_CLICK_MOVE_THRESHOLD`).
- **`KeyboardInput`** — the DOM key source over a `KeySurface` (`window`, `document`, or any duck-typed pair of listener methods), routing `keydown`/`keyup` to the node an injected `focusTarget()` resolver names. Focus itself belongs to `@fourjs/ui` (§75); this package never imports it.
- **`DragManager`** — world-delta drag handoff to application callbacks. This package never writes transforms; the application performs the §42 authority handover itself.

## Host events and gestures

Call `routeWheel(target, event)` for wheel or trackpad input and `routeDoubleClick(target, event)` for a native double click. The host picks the target. Pass a polled gamepad sample to `routeGamepad(focusedNode, pad)`. Call `const detach = bindGamepadConnections(window, () => root)` for browser hotplug events. Listen for `gamepadconnection` on the root and clear held state by `event.sample.index` when `event.sample.connected` is false. Call `detach()` during teardown. These events follow capture, target and bubble.

Attach `bindGestures(node, width / height)` to a common ancestor to receive two-pointer `pinch` and `rotate` events. Call the returned cleanup function before changing the aspect ratio or removing the node. Focus and blur belong to the UI widgets. XR sources use the umbrella package's WebXR input adapter.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/input`; publishes as `@danielsimonjr/fourjs-input`.

## Picking static triangle meshes

Build a `StaticTriangleIndex` once for a mesh and attach it to a picking candidate. The index copies the local vertices and indices at construction. Instances with different transforms can share it. Rebuild it after editing the source mesh. Candidates that supply live `triangles` arrays continue to read those arrays on each pick.

```ts
import { pick, StaticTriangleIndex } from "@fourjs/input";

const index = new StaticTriangleIndex({
  positions: geometry.positions,
  indices: geometry.indices ?? undefined,
});
const bounds = geometry.computeBounds();
const candidate = {
  node,
  boundsMin: bounds.min,
  boundsMax: bounds.max,
  triangleIndex: index,
};
const hits = pick(camera, ndcX, ndcY, [candidate]);
```

Use `pickFromNode(pointer, candidates, hits)` to cast along a native scene
node’s forward (local −Z) axis. Hit distances are measured from its resolved
world position. The function shares the camera picker’s bounds, geometry,
alpha-mask and level-of-detail tests.

An oriented mesh bound can refine picking without a triangle index. Set `candidate.orientedBounds` to a local-space `OBB` and use its `getBoundingBox(out)` result for `boundsMin` and `boundsMax`. Node transforms apply to both bounds.

## Static mesh capsule contacts

`index.intersectCapsule(capsule, contact, resolveWorldTransform(mesh))` tests a world-space capsule against a static triangle mesh. Allocate a `StaticMeshContact` once and reuse it. A hit returns the deepest individual triangle contact, including its original triangle index, closest points on the central segment and triangle, and a normal oriented toward the capsule. The depth measures radius minus closest distance. For an axis crossing a face, the depth equals the radius. The query tests the current pose and does not integrate motion.

Pass a reusable `TrianglePickPool` as the final argument to `pick` or `pickFromNode` to expose a pooled `hit.surface` containing the original face ordinal, its three vertex indices, and barycentric weights. Use `samplePickAttribute(hit.surface, geometry.uvs, 2, out)` to read a UV at the hit. The same helper interpolates a secondary UV stream, local-space normals, or per-vertex colors. Both live triangle arrays and static BVH picks follow the original draw order when two faces tie.

`selectRectangle(camera, rectangle, candidates)` returns candidates whose local bounding-box centers project inside an NDC drag rectangle. Set `mode: "enclosed"` to require the whole transformed box and pass `depthRange: "zero-to-one"` for a WebGPU projection. Include an `instanceMatrix` on each candidate to select individual instances sharing one scene node.

Use `createPrimitivePickable(renderable, { threshold: 0.1 })` for native point or line geometry, then pass the candidate to `pick` or `pickFromNode`. The picker returns every matching primitive, sorted by world distance. Each hit exposes both closest positions and the source indices in `hit.primitive`. Set `kind` to `"line-strip"` or `"line-loop"` for connected vertex streams. The optional `start` and `count` restrict the current geometry draw range on every query, while `near` and `far` measure world distance from the ray origin.

Exact triangle picks use the node material’s `side` for both live geometry and static triangle indices. An explicit `Pickable.side` overrides it. A candidate without a material or override accepts either face. Mirroring a parent or mesh preserves the authored front.

`StaticTriangleIndex.forEachBounds(visit)` visits nonempty local bounding boxes in depth-first order. The callback receives a reusable box, the depth (root is zero), and a leaf flag. Clone the box before retaining it. `nodeCount` gives the number of visited boxes.

`index.forEachCandidate(query, (triangle, faceIndex) => …)` visits faces from overlapping hierarchy leaves. Pass a ray, sphere, capsule, axis-aligned box or OBB. Apply your exact triangle test in the callback and clone the triangle before retaining it. Face indices refer to the original source draw order.

The `StaticTriangleIndexHelper` export from `fourJS` draws twelve line segments per box, including the root. Attach it under the same local-to-world transform as the indexed collision mesh. Call `helper.update(rebuiltIndex)` after replacing the mesh’s collision index and `helper.dispose()` when removing the visualization.

### Unlocked first-person navigation

Use `new FirstPersonControls(camera)`, call `connect(canvas, window)`, and call `update(deltaSeconds)` each frame. Hold the pointer at an offset from its press position to continue turning. The left and right buttons move along the viewing direction. One touch moves forward and two reverse. WASD or the arrow keys move relative to yaw on the ground, with R/F for vertical travel. Set `constrainVertical`, `verticalMin` and `verticalMax` for polar-angle limits in radians. Use `dampingFactor = 1` for immediate changes in velocity. Call `dispose()` to release input listeners.

### Free-flight controls

Create `new FlyControls(camera)`, call `connect(canvas, window)`, then `update(elapsedSeconds)` under manual transform authority. W/S, A/D and R/F translate along the camera’s forward, right and up axes. Arrows pitch and yaw, and Q/E roll. Pointer position relative to the viewport center controls pitch and yaw. In the default mode, the left and right buttons move forward and backward. Set `dragToLook` to steer only while dragging. Configure `movementSpeed`, `rollSpeed` and `autoForward` on the controller. Call `dispose()` to release input listeners.

### Axis-constrained transform editing

Attach a manually controlled node to `new TransformControls(camera, options)`. Bind a pickable scene node with `controls.bindHandle(pointerInput, handleNode, "X")`, or feed normalized device coordinates to `begin(axis, x, y)`, `move(x, y)` and `end()`. A pointer cancellation, explicit `cancel()`, detach or disposal restores the transform captured at press.

Set `options.mode` to `translate`, `rotate` or `scale` and `options.space` to `world` or `local`. Translation and scaling support axis, plane and `XYZ` handles. Rotation supports individual axes, the screen ring `E` and the free trackball `XYZE`. Scaling follows local axes. Translation snap is measured in scene units, rotation snap in radians and scale snap in scale-factor units. Settings take effect at the start of each gesture. Set `options.hiddenAxes` to a set of axes, planes or rings to hide their render and picking handles. `axis-changed`, `dragging-changed`, `mouseDown`, `objectChange`, `mouseUp` and `change` report hover and edit transitions.

Pass `createMeshPickable(mesh, optionalStaticIndex)` to `pick` or `PointerInput` to follow its current draw range and material groups. Each hit surface reports the submitted material slot, source vertex IDs and the source face ordinal (the first corner offset divided by three, rounded down). The picker returns the nearest hit per candidate and drops incomplete trailing triangles. Static triangle indices keep a snapshot of vertex and index data. Rebuild after topology or pose changes. Recreate the candidate when replacing its geometry or bounds. Draw intervals and material sides remain live. An interval starting between original faces scans its shifted triples in the snapshot.

`createWideLinePickable(node, centerline, options)` pairs a rendered wide line with its original line geometry. Set `units: "pixels"` and supply the active viewport's pixel width and height, or set `units: "world"` for physical diameters. The optional threshold adds to the full width. Use `pick(camera, x, y, candidates)` for either mode, or `pickFromNode` for world widths. The centerline has round pick caps and continuous hit coverage across visual dash gaps, matching r187 Line2. Hits retain the source draw-stream offset, both vertex indices, and the nearest points on the ray and centerline.

Use `new SelectionHelper(canvas, "selection-box", rect => updateSelection(selectRectangle(camera, rect, candidates)))` to show a pointer-transparent drag rectangle over a canvas. Style its border and background through the supplied CSS class. Cancelled gestures, disabled helpers, and disposal release the active selection without calling the callback.

The `fourJS` facade also provides `SelectionBox(camera, root, deep?)` to traverse native scene meshes, lines, points, and individual instances. Its `instances` and `batches` maps retain authored indices and sparse handles. The `deep` limit measures forward camera-space depth for perspective views. All projection modes respect the near and far clip planes; r187 can include geometry beyond its far plane.

To rotate a draggable node with the secondary mouse button, provide
`onRotate: (node, delta) => node.rotation.premultiply(delta)` alongside
`onDrag`. Each incremental rotation uses the camera's up and right axes
at the start of the gesture. Set `rotateSpeed` to adjust sensitivity or
`rotateWhen(event)` to select a different button or pointing device.

## Input on a transferred canvas

Use `forwardCanvasInput` on the page and `WorkerCanvasInput` in the rendering worker. A dedicated `MessageChannel` keeps input for each canvas separate from frame commands.

```ts
// Page
const channel = new MessageChannel();
const drawingSurface = canvas.transferControlToOffscreen();
worker.postMessage({ drawingSurface, inputPort: channel.port2 }, [
  drawingSurface,
  channel.port2,
]);
const bridge = forwardCanvasInput(canvas, channel.port1, {
  keyboardTarget: window,
  capturePointers: true,
  preventDefault: ["wheel"],
});

// Worker, after receiving inputPort
const surface = new WorkerCanvasInput(inputPort);
const pointer = new PointerInput(surface, { camera, pickables });
const keyboard = new KeyboardInput(surface, { focusTarget });
```

Pointer, wheel and keyboard events carry the CSS bounds sampled when the browser dispatched them. Scene picking therefore uses the current layout after scrolling, moving or scaling the canvas. Call `bridge.syncBounds()` to publish a layout change between input events. Keyboard events and blur default to the canvas when `keyboardTarget` is omitted. Enable pointer capture to retain a drag outside the canvas. Choose browser default suppression on the page because worker delivery is asynchronous. Dispose the input adapters, worker surface and host bridge when their scene closes. The application owns and closes both ports.

Worker-side `MapControls`, `OrbitControls` and `TrackballControls` can connect to the same surface. Its CSS dimensions and document-level input reflect the connected canvas. Using a bidirectional `MessagePort` also lets controls set the canvas’s actual `touch-action` while connected. Disconnecting restores the previous setting and preserves any subsequent application override.
