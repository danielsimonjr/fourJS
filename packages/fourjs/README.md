# fourJS

The [fourJS](../../README.md) umbrella exposes the engine packages and owns the integrations that use several of them. Start with `Application` for a simulation or a rendered scene. Import a package directly when you only need one part of the engine.

## Choose an import

Install `@danielsimonjr/fourjs` from npm. This ES module runs without a canvas.

```ts
import { Application } from "@danielsimonjr/fourjs/application";

const app = new Application({ renderer: false });
await app.initialize();
app.start();
app.step(1 / 60);
app.dispose();
```

In this repository, use the case-sensitive name `fourJS`. The examples below
use the [workspace export map](./package.json). For an installed release, check
its exports before changing the prefix. Version 0.1.0 predates the Three.js
adapters and the PhysJS worker. See [TypeScript settings](../../docs/COMPATIBILITY.md#0-what-a-consumers-typescript-needs).

| Goal                                   | Workspace import                                                                                                                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compose a scene with multiple packages | `import * as Four from "fourJS"` gives you `Four.Application`, `Four.scene`, `Four.renderWebgl` and the other native namespaces.                                                                                  |
| Work with a single package             | Use `fourJS/math`, `fourJS/scene`, `fourJS/render-webgpu` or another path from the [export map](./package.json).                                                                                                  |
| Use a helper that spans packages       | Import a named export such as `createPickProvider` or `instantiateCollada` from `fourJS`. Some subpaths include extra helpers. For example, `fourJS/geometry` adds city shapes to the exports of `Four.geometry`. |
| Run the PhysJS worker                  | Import `fourJS/physics-physjs` explicitly. The root leaves this worker out of its module graph.                                                                                                                   |
| Add text or spatial audio              | See `fourJS/text/node`, `fourJS/text/sdf`, `fourJS/text/opentype`, `fourJS/text/native` and `fourJS/scene/audio`.                                                                                                 |
| Migrate Three.js code                  | Use `fourJS/compat/aliases` to opt into the exact routes listed in the [r187 compatibility guide](../../docs/guides/three-compatibility.md).                                                                      |

`Application` connects the fixed-step scheduler, system registry, world transforms and frame events. Pass an existing renderer or register backends and select one by name or with `renderer: "auto"`. Dispose the renderer separately after disposing the application. The [application module](./src/application.ts) documents the lifecycle and the [specification](../../docs/SPECIFICATION.md) describes it in §45.

For picking, pair `createPickProvider` with `registerPickingPipeline()` from `fourJS/render-webgl` or `fourJS/render-webgpu`. It adapts a rendering `PickingService` to the input system's `PickProvider` and can be omitted when unused.

## Find an implementation

From the repository root, run `bun run find-api Mesh` to see where a name
is exported, defined and tested. After `bun run build`, check the public
declarations with `bun run test --package=fourjs -- tests/compat-types.test.mjs`.

[The root index](./src/index.ts) lists the native namespaces and groups the umbrella's named exports by feature. Follow a link below, then the re-export to its implementation. The groups are internal files. The [package manifest](./package.json) defines public import paths.

| Feature                              | Source                                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lifecycle, plugins and scene records | [Application and plugins](./src/exports/application.ts), [serialization](./src/exports/serialization.ts)                                                                 |
| Asset processing                     | [Importers](./src/exports/importers.ts), [exporters](./src/exports/exporters.ts), [Three.js file formats](./src/exports/three-io.ts)                                     |
| Character playback and geometry      | [Animation](./src/exports/animation.ts), [mesh tools](./src/exports/meshes.ts), [city assembly](./src/exports/city.ts), [city shapes](./src/exports/city-geometry.ts)    |
| Drawing and interaction              | [Rendering](./src/exports/rendering.ts), [controls and picking](./src/exports/interaction.ts), [visual guides](./src/exports/guides.ts), [WebXR](./src/exports/webxr.ts) |
| Text                                 | [Scene node](./src/text-node.ts), [SDF material](./src/sdf-text-material.ts)                                                                                             |

The package tests include [entry point checks](./tests/barrels.test.ts) and [a Node consumer](./tests/fixtures/umbrella.mjs).

## Canvas viewports and scissors

`WebGLRenderer` and `WebGPURenderer` accept logical pixels measured from the lower left.
Use a viewport to place the camera image. Enable a scissor to limit both the draw and the automatic clear.

```ts
renderer.setDrawingBufferSize(800, 600, 2);
renderer.setViewport(100, 80, 480, 320);
renderer.setScissor(100, 80, 240, 320);
renderer.setScissorTest(true);
renderer.render(scene, camera);
renderer.setScissorTest(false);
```

This draws the left half of the camera image at full scale. Without a scissor,
the automatic clear spans the entire canvas even for an inset viewport.
Both rectangle setters also accept a `Vector4`. Use `getViewport(out)` and
`getScissor(out)` to read logical values. `getCurrentViewport(out)` reports
physical pixels for the active target or the canvas.

Changing the size or pixel ratio resets the viewport and keeps an explicit
scissor. `setDrawingBufferSize` leaves CSS dimensions alone. Coordinates and
extents round down after scaling, and each drawing-buffer edge supports up
to 16,384 pixels. Keep WebGPU viewports inside the drawing buffer. Scissors
may extend outside it. Array cameras, XR views and offscreen targets use
their own rectangles. Array camera viewports are physical pixels. With
`autoClear = false`, only nonempty eyes receive the output transform, which
keeps the gaps between them unchanged even if exposure changes.
At the native WebGL2 and WebGPU layer, supply
`Viewport.scissor` in integer drawing-buffer pixels to clip a specific view.
For a native screen effect, `rect` scales the source to the destination
rectangle and `scissor` limits writes while preserving the source mapping.
On WebGPU, effect rectangles outside the destination write no pixels.

## Compose screen effects

The [compatibility guide](../../docs/guides/three-compatibility.md#compose-screen-effects) shows how to chain `RenderPass`, `FXAAPass` and `OutputPass` on WebGL2 and WebGPU. The exact `./compat/addons/postprocessing/Pass.js` entry exports `Pass` and `FullScreenQuad` for your own typed steps. The composer keeps offscreen targets linear and transfers to sRGB on presentation through `OutputPass`.

## Color and texture helpers

The compatibility entry points share one `ColorManagement` context. Conversions
update the supplied color. Clone it first to keep the original components.

```ts
import {
  Color,
  ColorManagement,
  DataTexture,
  SRGBColorSpace,
  TextureUtils,
} from "fourJS/compat/three";

const encoded = new Color(0.5, 0.25, 1);
const working = ColorManagement.colorSpaceToWorking(
  encoded.clone(),
  SRGBColorSpace,
);
const bytes = TextureUtils.getByteLength(64, 32); // 8192 bytes of RGBA8
const map = new DataTexture(new Uint8Array(bytes), 64, 32);
TextureUtils.cover(map, 1); // center a square crop
map.dispose();
```

The default working space is linear sRGB. Changing the working space affects
subsequent color operations. It does not retag existing values or reconfigure
shaders. Convert other working primaries to linear sRGB before supplying them
to native lights and materials. `ColorManagement.define()` accepts linear and
sRGB transfer functions.

Use `color.lerp(other, t)` to blend working RGB components or
`color.lerpHSL(other, t)` to interpolate hue, saturation and lightness.
Hue is measured in turns and interpolates along the numeric interval.
`Color.NAMES` shares the native parser’s read-only CSS name table.
`fromBufferAttribute(attribute, index)` reads decoded vertex colors, and
`color.toArray(destination, offset)` writes working RGB into an array or typed array.

`getByteLength()` measures one tightly packed mip level of one face. It includes
whole compression blocks and excludes row padding, other levels and GPU overhead.
A byte count does not establish device or decoder support. In a browser,
`createCanvasElement()` creates a block canvas using the current document.
Outside a browser, pass a document with `createElementNS`.

## Loading assets

`instantiateCollada(asset, textures)` builds native mesh nodes in metres with Y up. Geometry and material instances share resources. Supply image textures by authored URI and call `syncTransforms()` after sampling a COLLADA node animation. Each entry in `instance.morphs` accepts per-instance weights through `setWeights(weights)`. Dispose the instance when unloading the model. `createKmzSceneLoader({ images })` accepts a response or `parse(buffer)` and decodes the active scene’s image resources from its archive, and `createNativeColladaLoader({ images })` also accepts decoded DAE through `parse(xml, documentUrl)` and takes a document-relative image resolver for standalone DAE files. Both return scene instances that own their loaded textures. An image URI with a scheme, host, root or drive is refused before `readImage` is called unless `images.allowAbsoluteUris` is true.

A model file is untrusted data, so the loaders that fetch a second file named by the model resolve only references relative to it. `createNativeObjLoader` (MTL libraries named by the OBJ and texture maps named by the MTL), `createTdsSceneLoader` (3DS map filenames), `createNativeLwoLoader` (LWO image paths), `createNativeColladaLoader` and `instantiateTexturedCollada` (COLLADA image URIs) and `instantiateTexturedUsd` (USD image paths outside a USDZ archive) refuse a reference that names a scheme (`https:`, `file:`, `data:`), a `//host`, a root-relative path or a Windows drive path, and throw `FourError` `ASSET_LOAD_FAILED` before any transport or callback is called. References are read as a URL parser reads them, so `\\host\share`, a leading space or an embedded tab does not get around the rule. Set `allowAbsoluteUris: true` on the loader's options (inside `images` for `createNativeColladaLoader`) only for files you trust. A KMZ archive resolves every image inside itself and needs no option.

`instance.cameras` and `instance.lights` list optics in visual-scene traversal order. Each occurrence of a shared node has a distinct camera or emitter. Perspective lenses retain the authored aspect ratio and orthographic lenses use the parsed half extents. Clip distances and light ranges are in metres. Ambient emitters add constant lighting through native diffuse probes. The native punctual model uses inverse-square attenuation and hard spot cones. The quadratic coefficient sets the range to its reciprocal square root in document units. All source attenuation coefficients and the spot falloff exponent remain in light metadata.

Instanced glTF nodes retain their authored transform. Their child draws share primitive geometry, expose the local instance number in `metadata.gltfInstanceIndex`, and carry application-defined instance attributes under their glTF names.

Imported glTF skins use per-mesh CPU deformation with native standard shading. Animation weights blend morph targets in bind space before the joint palette deforms positions and normals. Colour, depth, picking and shadow passes read the resulting geometry. Instances share their authored bind geometry.

Use `instantiateMaterialXSurface(surface)` to convert a surface from
`createMaterialXLoader()` into a native physical material. It maps base color,
metalness, roughness, emission, coat, sheen, transmission, opacity and thin film.
For `open_pbr_surface`, the importer converts thin-film micrometers to nanometers,
normalizes coat reflectance and preserves thin-walled transmission. For
`gltf_pbr`, it applies glTF metallic defaults and opaque, masked or blended alpha.

Pass an image resolver to `instantiateMaterialXSurface(surface, resolveImage)`
to sample multiple 2D images within a `surface_unlit` graph. The importer returns
a `NodeMaterial` for sampled arithmetic, vector operations and channel routing.
Register `registerNodeMaterialPipeline()` for WebGL or
`registerWebgpuNodeMaterialPipeline()` for WebGPU before drawing these graphs.

A physical surface can read green-channel roughness and blue-channel metalness from different MaterialX images on UV0 or UV1. Each factor can also multiply a scalar constant. The resolver receives `roughnessMap` and `metalnessMap` for independent images and `metalRoughnessMap` for a shared image. The same source and transform rules apply to imported Three standard and physical material JSON. Two distinct images need compatible linear CPU-backed normalized texels and sampler settings. A 1×1 image can pair with a larger source.

Use `createGroundedSkybox(panorama, height, radius)` to surround a scene with a ground-projected photograph. Set the returned mesh's Y position to the photograph's capture height to place its ground at Y=0. The camera can move inside the mesh. Dispose its geometry and material when removing it. The supplied 2D panorama stays caller-owned.

## Interactive sculpting

Create `new Sculptor(mesh, camera)`, select a `tool`, and call `connect(element)` for
pointer capture, spaced stamps, dragging and scaling. Each tool remembers its CSS-pixel
`size`, `strength` and `negative` setting. For programmatic strokes, call
`strokeFromRay(ray, worldRadius)` and finish the series with `endStroke()`. Subscribe
to `start`, `change` and `end` using `on()`. Read `hit` for the local cursor position
and normal. The mesh requires uniform world scale without shear.

The session installs independent position-welded geometry on the mesh and rebuilds its
normals. The original geometry stays caller-owned. Native welding merges exactly
coincident positions. Adaptive detail uses native subdivision and seam-preserving
edge collapse with r187's radius-relative thresholds. Set `detail = 0` to preserve
connectivity. Ray picking tests the mesh triangles directly. When unloading, call
`dispose()` to detach input, then dispose the final mesh geometry.

## Tile crease normals

Create a `TileCreasedNormalsPlugin` for the tile set. Before displaying each tile,
await `plugin.processTileModel(root)`. The plugin computes triangle normals in a browser worker,
using r187's position quantization and strict crease threshold. Indexed meshes expand
to draw order. Meshes sharing a source within a tile share one replacement. The tile
owner disposes the replacement geometries on unload and retains ownership of the
original assets. Call `plugin.dispose()` to stop the worker and reject unfinished jobs.

Scene import, cloning and serialization retain authored background intensity and blurriness for shader graphs, including scenes with a solid or empty background.

## Scene raycasting

`new SceneRaycaster().setFromCamera(ndc, camera).intersectObject(root)` returns all surface hits nearest first, including both sides of a closed mesh when its material is double-sided. Set `layers`, `near`, `far`, `pointThreshold`, or `lineThreshold` on the query. For a world-space ray use `set(origin, direction)`. Set `camera` when querying camera-facing sprites with a world ray.

Hits own their world-space point, distance, source face indices, material slot, barycentric coordinates, and available local-space normals and UV channels. Point and line results retain their source index. Imported instance groups report the owning object and `instanceId`; native batches report the active `batchId`. CPU spatial queries sample active morphs and joints even when rendering uses GPU skinning. Point and line thresholds use world units under nonuniform scale.

## LightWave 3 materials

For textured LWO3 models, pass `readImage(url, context)` to `createNativeLwoLoader`. Return top-row-first RGBA8 texels with width and height. Image paths resolve relative to the model URL or the optional LightWave content directory `resourcePath`. Alternatively, pass a map of authored image paths to decoded texels as `instantiateLwo(asset, { images })`. Each instance owns its textures and releases them on disposal. Normal maps take precedence over bump maps. Roughness and metallic maps share a native packed texture and require matching UVs and wrapping.

## USDZ scene export

For Quick Look placement, pass `{ anchoring: { type: "plane", alignment: "vertical" } }` as the second argument to `exportMeshSceneUsdz`. Plane alignment defaults to horizontal. Omit anchoring to export the scene without AR placement metadata.

`exportMeshSceneUsdz(root)` writes a mesh, line-segment and point hierarchy to a USDZ package. Each nonempty material group becomes a separately bound USD geometry prim under the original transform. Draw ranges select complete primitives and retain overlapping group draws, vertex attributes, point IDs and curve widths. A single material applies across the selected range. It exports authored positions, indices, normals, UVs, vertex display colors and opacity, visibility, local transforms, and standard, Lambert or unlit material values. Geometry is exported in bind pose.

USDZ scene export embeds CPU-backed RGBA8 images in the package. Shared images and materials are stored once when their interpretation agrees. USD Preview Surface represents base color and opacity, emissive, metallic/roughness, normal, occlusion, clearcoat and clearcoat roughness maps. Each binding preserves its UV set, transform and independent wrap axes. Lambert surfaces use diffuse color with zero dielectric reflection. Unlit surfaces use emission. Normal images encode signed green orientation and normal scale in raw texels. Preview renderers derive the normal frame from mesh UVs and choose texture filtering. The export covers the listed Preview Surface inputs. Additional physical lobes and clearcoat-normal maps require another material model.

## Present a scene in WebXR

From a browser user gesture, request a session and pass it to the presentation controller with an initialized WebGL 2 renderer and your scene.

```js
import { startWebXRPresentation } from "fourJS";

const session = await navigator.xr.requestSession("immersive-vr");
const presentation = await startWebXRPresentation({ session, renderer, scene });
// To leave XR from application code:
await presentation.end();
```

The controller requests local reference space by default. Supply `referenceSpace` for an offset space or `referenceSpaceType` for another supported tracking space. A synchronous `onFrame(time, frame, views)` callback can advance simulation once per tracked frame before the controller draws the scene. `presentation.views` holds native viewports and cameras for that frame. The XR render loop ends when the device ends the session or the application calls `end()`.

### Environmental hit testing

Request the WebXR `"hit-test"` feature when creating the session. Call
`await presentation.requestHitTest()` to cast from viewer space, or pass an
explicit XR `space`, native `offsetRay` and supported `entityTypes`.
For screen taps, `await presentation.requestHitTest({ profile: "generic-touchscreen" })`
requests a transient-input source. Each returned hit identifies its input source.

Read the handle's `results` in `onFrame`. Each hit matrix is expressed in the
presentation reference space. Clone a matrix to keep it beyond the current
frame. Call `cancel()` to release a source early. Ending the session cancels
all active sources and clears their results. Browser API behavior is covered
by deterministic session fixtures. Physical AR surface detection is unverified.

### Compositor projection layers

Request the WebXR `"layers"` feature when creating the session. Pass
`projectionLayer: { textureType: "texture-array" }` to
`startWebXRPresentation` to render into each native view sub-image.
`"texture"` selects 2D textures and is the projection-layer default.
`scaleFactor` controls the requested resolution. The usual base-layer path
remains available when the option is omitted.

Use `projectionLayer.underlays` and `projectionLayer.overlays` to supply
existing layers in back-to-front order around the scene. The presentation
owns and destroys its projection layer. The caller owns the other layers and
their content. `presentation.projectionLayer` exposes the native layer while
presenting. Both packed 2D views and separate texture-array slices are covered
by Chromium WebGL 2 readbacks with a simulated XR runtime. Physical headset
composition, reprojection and display quality remain unverified.

XR viewports retain their zero-based `cameraIndex` across per-eye projection-layer submissions. Node-material shader bindings can use this index in both shared-framebuffer and separate-eye renders.

### Quad, cylinder, equirectangular and cube layers

Request `"layers"` as an optional session feature for devices that also need a
base-layer fallback. Give `startWebXRPresentation` a `compositionLayers` array.
Each entry supplies shape geometry, per-eye pixel dimensions and a synchronous
texture writer. For example, a two-meter-wide quad can use a native scene node
when the runtime cannot create that layer.

```ts
const quad = {
  init: {
    kind: "quad" as const,
    width: 2,
    height: 1,
    viewPixelWidth: 1024,
    viewPixelHeight: 512,
    transform: panelPose,
  },
  fallback: panelMesh,
  draw: (image: WebXRProjectionSubImage) => paintPanel(gl, image),
};
const presentation = await startWebXRPresentation({
  session,
  scene,
  renderer,
  compositionLayers: [quad],
});
```

`panelPose` is an `XRRigidTransform`; `paintPanel` writes to the supplied
color texture and viewport during the current frame. A cube writer addresses
the six cube-map faces. Stereo writers receive left and right sub-images.
Static surfaces draw when the compositor requests a redraw. The native layer
handle is available in `presentation.compositionLayers.get(quad)`.

Set `placement` to `"underlay"` to draw behind the projection layer. Overlays
are the default. Layers in each group follow declaration order. Optional
`init.space` overrides the presentation reference space. A missing shape API
or unsupported layout activates that entry's fallback. A device without the
layers feature uses a regular base layer for all fallbacks. Author fallback
placement and materials in scene coordinates. The presentation attaches an
unparented fallback to the scene and removes it at session end.

Chromium readbacks verify all four texture writers, including six cube faces.
Physical headset composition and image quality remain unverified.

### Video composition layers

Pass an HTML video element in a `compositionLayers` entry to present video
directly through the session's native `XRMediaBinding`. A quad can infer its
height from the video's aspect ratio. Cylinder and equirectangular media
layers accept the same angular and spatial parameters as their texture
counterparts. The layer shares the ordering and scene fallback behavior
described above.

```ts
await video.play();
const presentation = await startWebXRPresentation({
  session,
  scene,
  renderer,
  compositionLayers: [
    {
      video,
      init: {
        kind: "quad",
        width: 2,
        layout: "stereo-left-right",
        invertStereo: true,
      },
      fallback: videoPanelMesh,
    },
  ],
});
```

Use `"mono"` for one shared view. For packed video, choose
`"stereo-left-right"` or `"stereo-top-bottom"`. `invertStereo` swaps the
eye assignment. Playback, audio, seeking, controls and disposal of the video
element remain the application's responsibility. The compositor supplies
the decoded frames throughout the layer lifetime.

Chromium tests use a live HTML video element and a simulated XR media
compositor to verify the source and stereo assignment. Hardware video decode,
headset composition, cadence and optical quality remain unverified.

### Per-eye depth sensing

When requesting the session, include the `"depth-sensing"` feature and the
`depthSensing` usage and data-format preferences. During `onFrame`,
`view.depth` describes depth for that eye. CPU depth's `sampleMeters(x, y)`
accepts normalized **view** coordinates in [0, 1], applies the runtime's depth
UV transform, and returns depth in meters. Zero represents an unavailable
depth sample. Packed luminance-alpha, unsigned-short and float32 are supported.

GPU depth exposes a borrowed WebGL texture, texture type, array image index,
UV transform and raw-value-to-meters scale. Use `XRWebGLBinding` from the
presentation's context, or supply an existing binding as `depthBinding`.
Depth reads are enabled for a granted feature; pass `depthSensing: true`
on older hosts that omit `enabledFeatures`, or `false` to skip them.
Missing or paused depth yields `null`. Sample or bind depth within the current
frame. The presentation releases its references when the callback and draw end.

Deterministic XR fixtures cover all three CPU formats. A Chromium fixture
samples synthetic per-eye R16UI layers in a real WebGL 2 shader. Physical
sensor accuracy, latency and device-specific depth alignment remain unverified.

### Environmental anchors

Request the WebXR `"anchors"` feature with your session. During `onFrame`,
call `await presentation.createAnchor({ hit: hitTest.results[0] })` for a
current surface hit, or `await presentation.createAnchor({ frame, pose, space })`
for a rigid pose. Pose data uses a position in meters and a unit quaternion.
Omitting `space` uses the presentation reference space.

Attach `anchor.node` to the scene and parent content to it. Its transform
updates in reference space. Tracking loss and reference-space resets hide
the node until a fresh pose is available; its children and last transform
are retained. Use `anchor.delete()` to detach it and release the runtime
anchor. Session end releases outstanding anchors, including late creations.
Anchor tracking and cleanup are covered by deterministic simulated sessions.
Physical anchor stability and drift remain unverified.

### XR controllers and picking

`presentation.controllers` maps each current XR input source to a stable
`WebXRController`. In `onInput`, attach a controller's `targetRay` and `grip`
groups to your scene on `"connected"`. The groups receive poses relative to
the presentation's reference space. An unparented group is in world space.
A missing pose hides only its corresponding group. Removed sources release
their groups from the scene and emit `"disconnected"`, including at session end.

Selection and squeeze events use the event frame's poses. For example,
`if (event.type === "select") { const hit = event.controller.pick(pickables)[0]; }`
returns the closest native CPU hit along the controller's forward axis.
Simulated sessions verify tracking, input lifecycle and picking. Physical
headsets and controllers have not been tested.

Request the optional WebXR `"hand-tracking"` feature when starting a session.
A hand source exposes `controller.hand`, a native scene group. Its `joints`
map holds stable named nodes with reference-space positions, orientations
and radii in meters. On tracking loss, affected joints become invisible and
their radii become null. The whole hand becomes invisible if no joint has a
pose. Thumb and index fingertip centers 15 mm apart or closer start a pinch.
A separation over 25 mm, loss of a fingertip or disconnection ends it.
Listen for `"pinchstart"` and `"pinchend"` through `onInput`. The 25-joint
hand and pinch lifecycle have been verified with a deterministic simulated
runtime. Physical hand-tracking hardware remains unverified.

## Spatial audio

The optional spatial audio plugin tracks a listener and any number of panners
using scene world transforms. Pass the plugin to the application and route
Web Audio sources through their panners. The application owns the audio context
and can resume it on a user gesture. Call `collectAudioConeGuide(buffer, speakerNode, panner)` from `fourJS/scene/audio` to draw the current inner cone and outer transition in a debug line buffer.

```ts
import { Application } from "fourJS";
import { AudioBufferPlayer, SpatialAudioPlugin } from "fourJS/scene/audio";

const audio = new AudioContext();
const spatial = new SpatialAudioPlugin(camera, audio.listener);
const panner = audio.createPanner();
spatial.attach(speakerNode, panner);
panner.connect(audio.destination);
const app = new Application({ plugins: [spatial] });
await app.initialize();

const player = new AudioBufferPlayer(audio, decodedAudioBuffer, panner);
player.play();
```

`pause()` preserves the playhead for the next `play()`. Its `position` reports
buffer seconds and follows `playbackRate` changes. Call `rampPlaybackRate(rate, timeConstant?)` for a smooth change while playing. The exponential transition defaults to a 10 ms time constant. `setLoop(true, start, end)`
plays the intro and repeats the specified interval. An explicit offset passed
to `play(offset)` starts a stopped or paused player at that position. `stop()`
disconnects the player's source and returns the playhead to the authored offset, which defaults to zero.
Pass `{ offset, duration }` as the fourth constructor argument to define a reusable clip in buffer seconds. Call `player.clone(destination?)` for another idle voice sharing the decoded buffer, clip, pitch and loop settings. Clones may play simultaneously and stop independently. Call `player.setBuffer(buffer, true)` to stop the current voice and immediately play a replacement. Omit the second argument to leave the player idle.
Assign `player.onEnded` to run a callback after natural completion or a scheduled stop. The callback can start the next playback immediately.

Route the player through an `AnalyserNode` and pass that node to
`new AudioFrequencyAnalyser(node, fftSize)` to inspect its FFT magnitudes.
`getFrequencyData()` fills a reusable byte array, and `getAverageFrequency()`
returns the mean magnitude across its bins.

Pass `{ animations: [{ clip, nodes: instance.nodes }] }` to `exportMeshSceneGlb` for imported transform clips. For a clip authored against one node, pass `{ clip, target: node }`. Position, rotation and scale support step, linear and authored Hermite keys. Scalar morph tracks targeting the same mesh share a glTF weights channel. Step and linear tracks may have different key times. Hermite tracks use aligned keys and explicit tangents. Event markers and pivot animations require separate representations.

For USDZ intended for Apple Quick Look, pass `quickLookCompatible: true` to `exportMeshSceneUsdz` to compensate transformed texture coordinates. The default writes ordinary USD transforms. Collapsed UV axes keep their finite offset.

Use `exportMeshSceneUsdzAsync(root, { decompressTexture, maxTextureSize })` for live 2D block-compressed material maps. The converter receives the original texture and the maximum output edge (default `Infinity`). Return tightly packed bottom-up RGBA8 in the original color space, synchronously or in a promise. The writer converts each emitted source once, keeps its wrapping and UV transform, and packages a PNG with the configured aspect-preserving size limit. The application owns the source and any decoding resources. Converter errors reject the export.

The glTF exporters accept `maxTextureSize` to cap embedded PNG width and height independently. Oversized images use nearest texel sampling across the full source. The default retains their original dimensions.

Use `exportMeshSceneGltfAsync` or `exportMeshSceneGlbAsync` when texture or material extension writers need to await resource conversion. The async exporters also await lifecycle callbacks and propagate rejected conversions.

To export a live 2D block-compressed texture, pass `decompressTexture(source, maxTextureSize)` to an async exporter with `materials: true`. Return `{ width, height, data }` or a promise for it. The bytes must be tightly packed RGBA8 in the source texture’s color space, with row zero at the bottom. The callback may resize the image. The writer applies its configured size limit, retains the source sampler and material transform, and converts the source once across all emitted bindings in that export.

Use `exportMeshSceneGltf(root, options)` for a standalone JSON file. Its embedded buffer URI carries mesh, animation and image bytes. Both exporters accept `includeCustomExtensions: true` to write application-defined node extensions from `node.metadata.gltfExtensions`. For example, `{ VENDOR_sensor: { unit: "Pa" } }` adds a sensor extension and declares it in `extensionsUsed`. Imported optional node extensions are available in the same metadata field, with an independent copy for each scene instance. Applications must update any extension-specific resource indices when changing the exported scene.

When exporting a GLB with `exportMeshSceneGlb(root, { materials: true })`, each primitive includes `COLOR_0` only if its standard material uses vertex colours. Shared geometry streams are encoded once. Geometry-only GLB export preserves all authored colour streams.

With material export enabled, the GLB embeds PNG images for base colour, emission, metallic-roughness, normals and occlusion. Export requires CPU-readable 2D RGBA8 textures, a mesh UV stream and isotropic sampling. Rows and UV transforms are converted to glTF's top-origin convention. Base colour and emission use sRGB, other maps use linear RGB, and alpha stays linear. Conversion between encodings rounds each channel to eight bits. Repeated uses of a texture in compatible slots share its image and sampler. PNGs use stored DEFLATE blocks, so encoded size is close to the raw RGBA8 size. The GLB records native minification and magnification filters separately. On reimport, decoded RGBA8 images using a mip-selecting filter generate their mip chain on upload.

Mixed-coordinate material bindings export with `TEXCOORD_0`, `TEXCOORD_1` and the corresponding textureInfo selectors. Embedded images and samplers still share resources independently of UV selection.

glTF node `extras` are available at `node.metadata["gltfExtras"]` on each
instantiated node. Edit this value or set it on a native node to include
application-defined JSON in a GLB export. Each instance owns its metadata.

`instantiateVox(asset)` reconstructs the selected MagicaVoxel scene with named
groups, local transforms and shared, palette-colored native meshes. The
returned instance owns its geometry and materials. Call `dispose()` to detach
the scene and release its resources.

Use `instantiateThreeMf(asset, resolveTexture?)` to draw a printable 3MF build. Beam lattices add a smooth native draw shared across instances of the same object. Beam lengths, taper radii and joint balls use model-local metres.
The result contains `scene`, individual `meshes`, and `dispose()`. Component instances
share geometry and material groups. Base-material metallic display records supply
metalness and roughness to the rendered surface. A resolver can supply existing, caller-owned textures.
Use `await instantiateTexturedThreeMf(asset, { decode })` to decode embedded PNG and JPEG parts
with a platform image decoder. The build owns those textures, shares one decode per referenced part,
and applies the authored U/V wrapping and nearest, linear or automatic mipmapped sampling.

`instantiateAmf(asset)` creates a named group for each print object and a
shaded mesh for each volume. It computes missing vertex normals and preserves
per-corner color and opacity. Call the returned instance's `dispose()` to detach
its scene and release its meshes, geometry and materials.

`new CurveFlow(path, segments, closed)` bakes a mesh along a native distance-parameterized path. Call `flow.deform(geometry, { distance, originX, bend })` to create a new renderable or exportable pose. Distances use scene units. Local X follows the curve, and the transported frame carries local Y and Z. Closed paths wrap, and open ends continue along their endpoint tangents. Set `bend: false` to place a rigid object along the path.

## Drawing meshlets

For static triangle meshes, construct a `MeshletDraw` with the result of `buildMeshletLODs` and a material, add its `mesh` to the scene, and call `update(camera, viewportHeight)` before drawing that view. Pass the height in pixels. The draw selects detail by projected error and submits frustum-visible clusters through the regular indexed renderer. Set `cullBackfaces` for single-sided meshes with consistent winding. Each simultaneous view needs its own draw and can share the same source data. Selection runs on the CPU and uses the undeformed base pose. Dispose each draw and then the shared LOD geometry.

On WebGPU, `new WebgpuMeshletDraw(renderer, data, material)` uploads static indices and cluster bounds once. Call `update(camera, viewportHeight)` before rendering each camera-specific mesh. A compute pass selects LOD and tests each cluster's sphere and optional backface cone, then writes packed indexed indirect commands. Geometry and visibility stay on the device between frames. The mesh uses the same selection for color, picking and shadow passes. Use a separate draw for another viewpoint when it requires a different visibility set.

For occlusion, render opaque occluders into a full `depthTexture: true` target, then call `pyramid.capture(camera)` on a `WebgpuDepthPyramid(renderer, target)`. Pass `{ occlusion: pyramid }` when updating meshlets for the same view. The GPU reduces maximum depth over every pixel in the target and rejects a cluster only when its entire projected bound lies behind the occluders. Refresh the capture whenever the opaque scene changes. A changed camera or invalidated capture keeps candidates visible. Recreate the pyramid after a target dimension change and dispose it when finished.

### Primitive visibility and material resolve

`WebgpuVisibilityPass` rasterizes object and triangle IDs into an integer attachment and writes the nearest surface depth to the supplied render target. A second pass reconstructs perspective-correct attributes for each winning primitive. It supports native opaque `UnlitMaterial`, Lambert `LitMaterial`, and direct-lit metallic-roughness `StandardMaterial`. Lit surfaces use the scene's ambient, hemisphere, light-probe, directional, point, and spot lighting. Supply `{ lights }` to override the light collection when composing independent scenes.

```ts
const visibility = new WebgpuVisibilityPass(renderer);
visibility.render(target, camera, [
  { source: opaqueMesh },
  { source: meshletDraw, meshletOptions: { occlusion: pyramid } },
]);
```

A draw can supply a WGSL `shade(s: Surface) -> vec4f` function to evaluate its material from world position, world normal, UV, textured color, barycentric weights, and integer object and triangle IDs. Object IDs start at one in draw-list order. Triangle IDs refer to the submitted index stream, including each meshlet level's offset. The target must have depth and no stencil. This path handles static opaque triangles in a full-target viewport. Use the forward renderer for blending, shadow reception, image-based lighting, transmission, iridescence, anisotropy, and animation deformation. Standard surfaces use the native GGX lighting functions, IOR, emissive color, specular tint, clearcoat, and sheen. Base-color, metal/roughness, emissive, normal, ambient-occlusion, specular, clearcoat and sheen maps retain their UV set, transform and sampler. Alpha cutoffs are evaluated while writing IDs so underlying primitives remain visible through cutouts. Dispose the pass to release its cached streams, uniforms and ID attachment.

`collectLightGuide(buffer, light, options)` appends the emitter shape to a world-space debug line buffer. Point and spot guides use the light’s range or an explicit display distance. Area-light guides use the transformed emitter corners. Call again after moving the light or changing its shape.

## Direction arrows

Use `new DirectionalLightHelper(light, size, target?, color?)` to display the emitter and a line reaching a target node. Without a target the helper follows the light’s native forward axis. Call `update()` when the emitter or target moves.

Use `new HemisphereLightHelper(light, radius, color?)` to display sky and ground colors on the two halves of an octahedral wireframe. Call `update()` after moving or recoloring the light.

Add an `ArrowGuide` to a scene or parent node to mark a direction in its local coordinates. The line and cone share an unlit material. Use `setDirection` and `setLength` to animate the guide, and `guide.material.setColor(r, g, b)` to recolor it. The length is measured from the origin to the cone tip. When removing a guide permanently, call `dispose()` to release its geometry and material. The default direction is +Z, with a five-sided head whose diameter is one fifth of its length.

Use `new PlaneGuide(plane, size, color)` to visualize a mutable plane with an outlined square and translucent face. The plane equation uses the parent’s coordinates. Call `update()` after editing the plane or side length, and `dispose()` to release the guide.

`collectVertexDirections(buffer, draw, "normal" | "tangent", length, color)` appends vertex direction lines to a `DebugDrawBuffer`. Use a world-space debug overlay and collect again after changing the mesh or its ancestors. The segment length is measured in scene units.

## Inspecting joint poses

Use `new BoxGuide(target)` to draw the twelve edges of a world-space `Box3` or a scene subtree’s world bounds. Place it outside the target subtree. Call `update()` after edits and `dispose()` when removing the guide.

Add a `SkeletonGuide` for a native skeleton to the scene, then call `guide.updatePose()` after sampling animation. Lines connect each joint to its nearest ancestor in the same rig, including across intermediate transform nodes. The guide can have its own transformed parent. Call `guide.dispose()` when removing it permanently. Call `guide.setColors(child, parent)` to color the ends of each link independently. The defaults are blue at the child and green at the parent.

Use `new PointLightHelper(light, radius, color?)` to mark a point emitter with twelve wireframe edges. Set a fixed linear RGB color or use the emitter color. Call `update()` after pose and color changes.

`new SceneCollisionIndex(root, include)` captures selected triangle renderables and their current world transforms into a shared spatial index. Query with rays, boxes, spheres or capsules. For custom intersection tests, `forEachCandidate(query, (triangle, source) => …)` supplies world-space triangle vertices, the source mesh and its local face index. For an axis-aligned box, `intersectBox(box, contact)` writes the deepest oriented triangle contact, its projected plane witness and source ordinal into a `StaticBoxContact`. `resolveBox(box, translation)` returns whether any contact occurred and writes the cumulative r187 Octree correction. The original box stays in place, including on touching and zero-depth contacts. Use `resolveSphere(sphere, translation)` to separate a sphere from all penetrating surfaces, including corners. `sourceOf(triangleIndex)` identifies the original renderable and local face. `resolveCapsule(capsule, translation)` computes a correction across multiple surfaces and leaves the supplied capsule in place.

`createUsdSceneLoader({ images, variantSelections, readExternalLayer })` loads, composes and instantiates a USDA, USDC or USDZ scene through AssetManager. Image decoding uses the optional native image pipeline settings.

`instantiateUsd(asset)` builds a static native scene from authored mesh prims,
ordered affine transforms and scalar UsdPreviewSurface inputs. It converts
stage units to metres, preserves face-varying seams, and exposes prims by path. Mesh faces use their bound GeomSubset materials and retain stronger ancestral bindings.

`instantiateTexturedUsd(asset, { decode, readExternalImage })` also follows
UsdUVTexture, UsdPrimvarReader_float2 and UsdTransform2d connections. Pass
the image decoder used by the asset pipeline. Packaged images resolve inside
the USDZ archive. Standalone layers can resolve images via the optional callback. An image
path with a scheme, host, root or drive is refused before the callback is called
unless `allowAbsoluteUris` is true.

Use `instance.timeline.setTime(seconds)` to sample animated affine transforms and visibility at the stage frame rate. Quaternion operations use spherical interpolation. Reset stacks continue to hold world placement when an ancestor animates.

USD skeletons preserve local rest poses, inverse bind transforms and mesh-specific joint orders. The stage clock also plays SkelAnimation joint translations, rotations and scales. For vertices with more than four positive influences the importer retains and normalizes the four largest weights.

Cubes, spheres, cylinders, cones and capsules use native geometry builders with USD axis and dimension defaults.

Arnold and MaterialX OpenPBR shaders map their base, coat, transmission, specular, sheen and thin-film inputs to native physical materials. Material outputs may point through a NodeGraph to the shader or image.

USD camera prims retain perspective or orthographic projection, both aperture
offsets, and clipping planes. Distant and sphere lights become directional,
point or shaped spot emitters. RectLight uses the native XY rectangular emitter. DiskLight uses an equal-area rectangle and retains the authored radius in metadata. The instance exposes its cameras and lights.

Use `instantiateTds(asset, resolveTexture?)` to draw a 3D Studio scene. Imported meshes use a native Phong node material, with authored shininess, specular color, sidedness and additive or transparent blending. The resolver receives diffuse, specular, bump and opacity map slots with independent UV transforms and retains ownership of its textures. Wire materials draw triangle edges. A named object group preserves its authored local mesh frame and its material ranges share the same pivot. Enable the node-material pipeline when constructing a low-level WebGL or WebGPU renderer. The root applies the file’s unit scale. Disposing the instance releases its meshes, geometry and materials.

Use `createTdsSceneLoader({ images: { decode } })` to fetch and decode external map files automatically. Relative names resolve against the model URL or an optional `resourcePath`. Supply an `imageManager` to share URL rewriting, credentials, resource limits or pending requests with other loads. The build owns the resulting textures. It decodes each unique image once, tags diffuse color as sRGB by default and samples specular strength, bump height and opacity as linear data.

`exportMeshScenePly(root, format?, options?)` writes a world-space PLY for a scene subtree. Triangle-only subtrees retain faces. Subtrees with points export as point clouds, preserving indexed point draw order. Lines are skipped.

USDZ preserves up to four blend shapes, with position and normal offsets, default weights and animated native weight tracks. USD import maps sparse point indices and animation tokens to each material draw. Authored USD in-betweens use one additional native target per corrective pose. Playback interpolates between adjacent authored poses and extrapolates along the first or last segment. The combined primary and corrective target count must fit the four native slots. Re-export writes these slots as independent USD shapes and preserves the selected deformed pose. USD shape targets cannot encode native tangent morphs.

USDZ export writes native skeletons as UsdSkel rigs. Each material draw retains its vertex influences and joint order. The selected transform clip drives skeletal motion, including pivots and intermediate scene nodes. The exporter samples composed joint poses at `animationSampleRate` (60 Hz by default). Animated joint poses must decompose into translation, rotation and scale.

USDZ export preserves perspective and orthographic cameras, including aperture shifts and asymmetric framing from the current projection matrix. Refresh the projection after editing lens properties, as for rendering.

Pass a single native clip through `animation: { clip, target, nodes }` to write translation, quaternion rotation and scale into the USD stage timeline. Linear and stepped tracks retain their interpolation. Curved tracks retain each authored key and use intermediate samples at the requested animationSampleRate (default 60 samples per second). Key times are in seconds and pivot operations retain their native order. The exporter rejects unsupported tracks.

`exportMeshSceneObj(root, materialName?)` writes authored triangle meshes, line segments and points in world coordinates, including transforms inherited from outside the subtree. Material references use native IDs unless a resolver supplies names from your MTL library.

`exportMeshSceneStl(root, "binary")` captures world-space triangles from the current bone and morph pose. Omit the format for ASCII STL. Line and point draws are skipped.

`await exportRenderTargetKtx2(renderer, target)` captures a readable color attachment as KTX2. RGBA8 targets retain their authored transfer function. Linear RGBA16F and RGBA32F targets retain their component precision and HDR range.

`await exportRenderTargetExr(renderer, target, options)` captures a color attachment as a linear RGBA OpenEXR image. RGB from sRGB targets is linearized. Alpha stays linear. The default storage uses full floats for RGBA32F targets and half floats otherwise.

For compact instanced GLB exports, pass an `instances` map to `exportMeshSceneGlb`. Each mesh entry specifies the instance count and a map of local attribute streams. The writer preserves unsigned 32-bit application IDs and declares `EXT_mesh_gpu_instancing` as required.

The optional `fourJS/scene/audio` entry point also exports `AudioBus`. Connect
sources to its `input`, set ordered effects with `setFilters(nodes)`, and adjust
`output.gain` for listener or per-source volume. Its output accepts parallel FFT
taps. `spatial.createPanner(emitter, bus.input, configure)` connects a scene-bound
panner facing local −Z. Pass `"positive-z"` as the fourth argument for the
Three.js positional source convention. Set the same `forwardAxis` on
`collectAudioConeGuide` to visualize that cone. Standard Web Audio panner options control attenuation,
cone angles and stereo rendering. Call the returned `dispose()` to release it.
Pass an audio context as the third argument to `SpatialAudioPlugin` to ramp listener
and emitter poses over each fixed step. In a custom loop use
`spatial.update(audio.currentTime + deltaSeconds)` to schedule the same ramps.
All bound panners should share the listener's audio clock. Omitting the deadline
writes the parameter values directly.

Buffer players support `detune` in cents and `play(offset, delay)` in seconds.
Media-element, media-stream and procedural Web Audio sources can connect directly
to a bus or positional panner and retain their native transport.

Use a shared `createAudioBufferLoader(audioContext)` with `assets.load(url, loader)`
to fetch, decode and cache an AudioBuffer. The context's decoder selects supported
formats and resamples to its sample rate. Call `player.stop(delay)` to schedule a
stop on the context clock, or `player.stop()` for an immediate reset.

Native glTF scene import and GLB material export preserve `doubleSided` for lit and unlit surfaces. Exporting a back-only material requires reversing its source winding or authoring a glTF front- or double-sided material.

FBX instances expose shared native materials keyed by source material ID. Model
connections select their diffuse, emissive and specular colors, opacity and
shininess. Lambert surfaces suppress specular reflection. Phong exponents map
to native roughness.

`instantiateVrml(asset, textures?, cameraAspect?)` builds a native scene using shared VRML indexed geometry, independent transforms for each USE occurrence and material appearance bindings. Optional textures are keyed by authored ImageTexture URL. The instance exposes perspective and orthographic cameras in traversal order. Its root metadata retains WorldInfo, and sky and ground meshes draw behind foreground geometry. The material bridge maps VRML shininess to native roughness. The decoded asset preserves face sidedness and image repeat flags for callers that need those rendering policies. This loader covers static indexed geometry. Scripts and routes are outside its supported input.

VRML point sets draw as unlit points. Elevation grids produce regular XZ terrain meshes. Boxes, spheres, cones and cylinders reuse native primitive builders. The side, top and bottom fields independently select rendered surfaces for cones and cylinders.

Skinned COLLADA draws use each controller instance’s bound skeleton, material and UV channel. `syncTransforms()` resamples joint-deformed positions and authored normals after joint animation. A skin targeting a morph controller also exposes an independent `setWeights()` handle in `morphs`. Posed vertices are expressed in document world coordinates, so the scene’s axis and unit conversion applies once.

For a DAE with an active kinematics scene, `instantiateCollada(asset).joints` maps each `model/joint/axis` SID path to a native joint control. Read `position` or call `setPosition(value)` in degrees for revolute joints and authored document units for prismatic joints. The control enforces the authored limits and updates the bound transform in its original position in the node's transform stack. Each instantiated scene owns its joint positions.

`instantiateObj(obj, materials, resolveTexture)` builds native triangle, line and point draws from a parsed OBJ. Each draw exposes its original object, group and material range. The optional MTL library supplies color, opacity, illumination and shininess. The optional resolver binds diffuse, specular, emissive and normal textures using each map’s UV transform. The instance owns its geometry and materials. The caller owns the resolved textures.

For asset-manager loading, `createNativeObjLoader({ readLibrary, resolveTexture })` reads the OBJ and resolves its declared MTL files against the OBJ URL. The texture resolver receives each map URI resolved against its declaring library. Repeated library paths share one read, and later definitions take precedence.

`createVertexDirectionGuide(mesh, "normal" | "tangent", size)` draws a world-space line per vertex. Add its `mesh` to the scene and call `update()` after changing the source geometry or transform. Call `dispose()` to release the guide.

`createAnimationPathGuide(clip, trackPath, options)` samples the selected vector position track over the clip’s duration. Add the returned `scene` to the animated node’s parent. The `line` and optional `markers` expose their materials for editing. Set `markerSize` in physical pixels (default 5) to keep keyframes legible at any camera distance. Call `dispose()` to release the guide.

FBX polygons with different material slots become ordered native draws. Shared
models reuse the range geometries while resolving their own material connections.
The optional texture resolver on `instantiateFbx` receives each map’s role,
source filename, embedded content where present, and sampler settings. It can
supply caller-owned diffuse, emissive, specular, normal and occlusion textures.

Play an FBX take with `new AnimationMixer(instance.animationTarget).play(instance.clips[0])`. Native tracks animate each model's local translation, rotation and scale, and update progressive blend shapes across material ranges. Each instance owns its animation bindings.

Use `instantiateRhino(asset)` to build the Rhino layer hierarchy with shaded surfaces, unlit curves, point draws and world lights. The returned `lights` array includes point, directional, spot and rectangular emitters, including lights inside block placements. Nested block placements retain their model-space affine transforms and share their geometry and materials. Supply `{ maximumBlockObjects }` as an optional second argument to cap the number of objects expanded from block definitions. The default is one million. Call `dispose()` to detach the scene and release its draw resources.

Use a `FrameTimer` to drive `Application.step(timer.delta)` from a browser animation frame. Call `timer.update(timestampMs)` once per frame. Its `delta` and `elapsed` values are in seconds. Calling `timer.connect(document)` excludes hidden-tab time and `timer.dispose()` releases the listener.

Add `new TextureHelper(texture, width, height, depth)` to a scene to inspect a live GPU texture. It draws a 2D image on a plane, a cube map on a box, and array or volume layers on translucent planes. Register the node material pipeline once using `registerNodeMaterialPipeline()` for WebGL 2 or `registerWebgpuNodeMaterialPipeline()` for WebGPU. Writes through `TextureSliceTarget` appear on the next draw. Recreate the helper if the source changes dimension or layer count. Dispose it after removing it from the scene. The caller retains the source texture.

GLB scene export intersects each mesh's draw range with its material groups. It writes one primitive per submitted group, including overlaps, and shares vertex and morph attributes between primitives. Missing material slots and incomplete trailing primitives contribute no geometry. Single-material meshes use the draw range directly.

Use `await renderTargetToAscii(renderer, target)` after drawing a frame into a readable render target. It returns top-down monospace text. Set `color: true` for preformatted HTML, `alpha: true` to retain opacity, or `block: true` to color cell backgrounds. Use `sampling: "scanline"` to sample alternating rows of the scaled image. The default averages the full character area. Set `format: "html"` for monochrome HTML with the same layout. The HTML clips to the target dimensions and accepts a font `scale` and a `stringResolution` spacing preset (`"low"`, `"medium"` or `"high"`). The character ramp, sampling resolution and inversion are configurable.

### Arcball focus and orbit

Create `new ArcballControls(camera, () => pickables, target, viewport)` to orbit around a pivot. Double-click or double-tap a surface to ease into focus. A quick rotation continues with angular deceleration on release. Set `enableAnimations = false` for immediate focus and a stationary release. Supply triangle candidates for exact surface intersections. Drag to orbit, use the wheel to zoom, or Shift-wheel on a perspective camera to change the lens while keeping the pivot plane's apparent size. Use `setMouseAction(operation, button, modifier?)` and `unsetMouseAction(button, modifier?)` to change those bindings. Two fingers pan, twist and pinch together. Three fingers move the perspective lens. `saveState()` and `reset()` preserve a view in memory. `copyState()` and `pasteState()` share its JSON through the system clipboard or an injected text clipboard. The rig retains camera roll across drags. To display the three axis rings, attach `new ArcballGizmo(controls)` beside the camera and call its `update()` before rendering. Hide it through `visible` and call its `dispose()` to release the line geometry and materials. Call `dispose()` to remove input listeners.

### Camera and object gestures through compatibility imports

The exact add-on aliases accept compatibility cameras, scene objects and a DOM
element. Connect one control to a viewport at a time. `disconnect()` restores
the previous touch behavior and releases active pointers. Call `dispose()`
when finished to free any helper geometry and materials.

```ts
import { TrackballControls } from "fourJS/compat/addons/controls/TrackballControls.js";
import { ArcballControls } from "fourJS/compat/addons/controls/ArcballControls.js";
import { DragControls } from "fourJS/compat/addons/controls/DragControls.js";

const orbit = new TrackballControls(camera, canvas);
orbit.target.set(0, 1, 0);
orbit.addEventListener("change", redraw);
orbit.update(); // Repeat in the animation loop for damping.
orbit.dispose();

const ball = new ArcballControls(camera, canvas, scene);
ball.cursorZoom = true;
ball.setMouseAction("PAN", 0, "CTRL");
ball.saveState();
ball.dispose();

const drag = new DragControls([model], camera, canvas);
drag.transformGroup = true;
drag.addEventListener("drag", ({ object }) => {
  object.updateMatrixWorld();
  redraw();
});
```

- `TrackballControls` uses a free up axis, left drag to rotate, middle drag or wheel to zoom, and right drag to pan. Hold A, S or D to override the mouse action. Set `noRotate`, `noZoom` or `noPan` to lock an action. Touch supports pinch and pan, with optional two-finger roll through `multiTouchRoll`.
- `ArcballControls` applies input immediately. Supply a scene for visible rings and double-click or double-tap focus. `getRaycaster()` controls the focus distance and layers. `enableGrid` shows the pan plane. `setCamera()` switches lenses, `setFov()` uses degrees and `setTbRadius()` uses a fraction of the shorter half extent. Use `update()` after editing the camera or target. Clipboard exchange and `setStateFromJSON()` use the native fourJS view format. Gesture callbacks are internal. Clipping planes remain application-controlled.
- `DragControls` raycasts through the selected camera and preserves the grab point in the camera plane. Right drag rotates around camera axes. `recursive` includes descendants by default. Set `transformGroup` with a single root to move the whole hierarchy. Hover and drag events identify the affected `object`. Dragging edits object transforms, including parented meshes. Individual instances of a batched mesh cannot be moved separately.

### Map navigation

Use `new MapControls(camera, target, viewport)` to navigate a Y-up map. Drag with the left mouse button to keep a ground point beneath the cursor, drag with the right button to orbit, and use the wheel or middle button to zoom. A single finger pans on the ground, and two fingers pinch and rotate. Set `screenSpacePanning` for camera-plane panning. Set `zoomToCursor` on map or orbit controls to dolly toward an off-center wheel pointer, the start of a middle-button drag, or the midpoint of a pinch. Orthographic cameras retain the world point under the cursor as the lens zooms within `minZoom` and `maxZoom`. The controller exposes its `OrbitRig` and world-space target, and `dispose()` removes its viewport listeners.

### Pointer-lock controls

Connect `new PointerLockControls(camera, element)` to enable relative mouse look. Call `lock()` from a click or other user gesture. The controls report browser lock changes, accept pitch limits and pointer speed, and expose `moveForward` and `moveRight` for ground navigation. Call `dispose()` to release the lock and remove listeners.

### Transform gizmo

Create a `TransformControls` from `@fourjs/input` and attach the object to edit. Construct `new TransformGizmo(controls, pointerInput)`, add it to the scene, and include its `pickables` in the pointer input’s candidate callback. Call `gizmo.update()` before picking or rendering when the camera, selection or edit mode changes. The helper follows the edited pivot and keeps a constant apparent size in perspective and orthographic views. Dispose it to release its meshes and pointer bindings.

### Camera orientation widget

Create `new ViewHelper(camera, canvas)`, set its world-space `center` to the camera's orbit pivot, and forward click events to `handleClick(event)`. In each frame call `update(deltaSeconds)`, render the scene, then call `helper.render(renderer, target)` to overlay the axes on the same destination. The default 128-CSS-pixel widget occupies the bottom-right corner. Set `location.left` or `location.top` to anchor the other edges. Positive endpoints can display custom text with `setLabels("X", "Y", "Z")` and `setLabelStyle(font, color, radius)`. Use `orientTo("negZ")` to select a view programmatically and `dispose()` to release the widget.

### Environment lighting

`createCubeTextureLoader({ format: "rgba8", decode })` creates a reusable loader accepting an AssetManager, six image URLs in +X, −X, +Y, −Y, +Z, −Z order, and optional per-request cancellation or progress settings. The RGBA8 decoder returns top-first rows. Use `{ format: "rgbe" }` for Radiance files. Setting `sampleType: "half"` decodes each source face directly into binary16 storage. The promise resolves with one caller-owned cube after all faces decode. RGBA8 defaults to sRGB with generated mips. Radiance defaults to linear half-float with one level. The loader releases every successful face request even if a sibling fails. `maximumCubeBytes` bounds the output alongside per-face decode limits.

For uniform image-based lighting, create a texture with `createColorEnvironment([0.25, 1, 2])` and apply it with `setEnvironmentLight(scene, texture)`. The RGB components are linear and can exceed 1. The returned HDR cube is ready to sample at every roughness and belongs to the caller.

To light a model with an indoor studio, capture a `RoomEnvironment` from the
world origin and filter its HDR cube for the scene's material roughnesses. For a calibration scene, capture a `DebugEnvironment` in the same way. Its red, green and blue panels emit white radiance of 10 on the negative-X, positive-Y and positive-Z walls.

```ts
const room = new RoomEnvironment();
const camera = new CubeCamera({ hdr: true });
try {
  const cube = await camera.update(renderer, room);
  const environment = createPrefilteredEnvironment(cube);
  setEnvironmentLight(scene, environment);
  // Dispose environment when the scene no longer uses it.
} finally {
  camera.dispose();
  room.dispose();
}
```

### Instanced curve flow

`new InstancedCurveFlow(instanceCount, curveCount, geometry, options)` bends a rigid mesh along multiple curves in one draw. Call `updateCurve(slot, path)` to fill a 1024-sample curve atlas slot, `setCurve(instance, slot)` to assign it, and add `flow.object3D` to the scene. `moveIndividualAlongCurve(instance, fraction)` and `moveAlongCurve(fraction)` wrap signed fractional offsets. Replacing a path refreshes the length for every instance that uses it and marks only its four atlas rows for upload.

Set `spineOffset: 0` to put local X zero at the initial phase. The default is r187’s 161-unit offset. Set `bend: false` for rigid placement in each sampled frame. Supply `color` or a `shade(builder, deformedNormal)` function for appearance. Register the renderer’s node-material pipeline before initialization. The source geometry stays caller-owned. `dispose()` detaches the flow and releases the material, geometry snapshot and half-float atlas.

### Tinted planar reflections and refractions

Create a `PlanarSurface` from local XY geometry. Its local +Z normal faces the viewer. Set `mode` to `"reflection"` to capture objects on the eye’s side or `"refraction"` to capture the opposite side. The `color` option is a linear RGB overlay tint. A channel value of 0.5 preserves the captured intensity. For animated water refraction, supply a repeating linear RG displacement texture as `dudvMap` and set `surface.time` in seconds before each capture. Two offset samples perturb the projected coordinate before perspective division. The caller owns the map.

Register the backend’s node-material pipeline, add the surface to the scene, and call `surface.capture(renderer, scene, camera)` immediately before rendering each viewport. Pass a fourth argument containing any additional nodes to exclude. The method returns false when the capture cannot be refreshed. Supply an existing `target` to retain ownership, or set `width` and `height` for an owned HDR target. `surface.dispose()` releases the material and owned target. The source geometry stays caller-owned.

Call `surface.resizeCapture(width, height, resolutionScale)` when the drawing buffer changes. Supply physical pixel dimensions. The capture rounds scaled dimensions to the nearest texel and keeps its texture identity. An owned capture accepts `depthTexture: true` for subsequent depth effects or `samples: 4` for multisampled color. To sample the mirror in another pass, use `surface.target.colorTexture` as the source and enable `sourceDepth` when reading depth.

### Animated planar water

`WaterSurface` uses the registered WebGL2 or WebGPU node-material pipeline. Create the mesh with
an XY plane, then rotate its local +Z normal toward the air (rotate −π/2 around X for a horizontal
lake). The sunlit mode samples one repeating normal map at four scrolling frequencies and computes
sun highlights, scattering and Fresnel reflection. The flow mode samples two repeating normal maps
in overlapping phases, optionally driven by an RG direction map, and refracts the scene below the
surface. Supply linear data textures for these maps.

Call `water.capture(renderer, scene, camera, elapsedSeconds)` before rendering each view.
The capture clips scene geometry to the appropriate side and excludes the water mesh itself.
`water.dispose()` releases the generated material and capture targets. The caller owns the
geometry and input textures. The sunlit shader uses a single directional sun and assumes a
horizontal water surface for its wave coordinates and lighting.

### DOM scene overlays

`InteractionManager` aligns an `HTMLTexture` element with the front bounds of its native mesh. Register meshes with `add(mesh)`, connect the canvas and camera with `connect(canvas, camera)`, and call `update()` after camera or layout changes. The DOM element receives browser events at its projected location.

`HTMLMesh` paints a laid-out DOM subtree onto an unlit plane at one millimeter per CSS pixel. It observes text, attribute and form-state changes. Clicks on the mesh drive the source controls through `InteractiveGroup`. Text, simple borders and backgrounds, overflow clips, canvases, images and common form controls are supported. The painter handles these elements directly and does not evaluate arbitrary CSS compositing. Call `update()` after programmatic value changes that emit no event, and `dispose()` to release the plane, texture and observers.

`InteractiveGroup` supports texture-coordinate input on its direct triangle-mesh children. Connect the canvas with `listenToPointerEvents(canvas, camera)` and listen on a child with `mesh.on("surfaceinteraction", ({ type, data }) => …)`. Coordinates run from the upper-left texture corner. Register tracked controllers with `listenToXRControllerEvents(controller)` from the presentation’s connected-input callback, or forward actions manually with `onXRControllerEvent(type, targetRay)`. Call `disconnect()` when the surface changes or input ends.

Use `CSS2DObject` for an HTML label with a fractional anchor and a fixed CSS pixel size.
`CSS3DObject` places a DOM panel in world units, and `CSS3DSprite` turns a panel toward the camera.
Mount the corresponding renderer’s `domElement` over the scene canvas, call `setSize` with the
viewport’s CSS dimensions, and call `render(scene, camera)` after updating the scene. CSS labels
respect camera layers, ancestor visibility, and near and far clipping. GPU scene geometry does
not occlude DOM content. Call `dispose()` when removing an overlay.
Set `onBeforeRender` and `onAfterRender` on a CSS object to customize it before placement or inspect it after mounting. Both hooks receive the renderer, scene and camera for each visible frame.

Sunlit water receives directional shadows on its diffuse and scattered light. Set
`water.receiveShadow = false` to disable this. On WebGL2, register the shadow pipeline
alongside the node-material pipeline.

VRML appearances can embed `PixelTexture` data directly. Native meshes share its sRGB texture
and honor independent S/T wrapping and authored UV transforms. Intensity textures modulate the
material tint, RGB textures supply their own color, and alpha-bearing textures supply opacity.
The VRML instance disposes embedded textures along with its generated materials and geometry.

`parseThreeMaterial(document, { resolveTexture })` imports Three r187 Basic, Standard and Physical mesh material JSON. The result contains the native `material` and the source `uuid`, `name` and `userData`. Use `createThreeMaterialLoader(options)` with AssetManager for JSON files. The resolver receives each referenced texture UUID and its serialized definition, when available, and supplies caller-owned native storage with matching orientation, sampler and color space. For an Object JSON hierarchy, pass its texture records as `textureDefinitions`.

The importer decodes sRGB hex colors into linear RGB, applies emission and sheen intensities, maps depth, side and stencil state, and preserves centered per-slot UV rotations with nonuniform or mirrored repeat. Native metallic and roughness sampling shares one texture’s B and G channels. Unsupported authored settings, including independent active metallic/roughness maps, light-map UV transforms, wireframe and shader materials, produce a field-specific error.

Custom blend records can specify separate RGB and alpha factors and equations. A missing alpha field inherits its RGB counterpart. With `NoBlending`, transparent draws retain their sort order and replace all four destination channels. The multiply and subtractive presets require `premultipliedAlpha: true` and a supported `MeshBasicMaterial` or `MeshBasicNodeMaterial` surface. The resulting graphs keep material opacity live and preserve destination alpha. Other premultiplied input is rejected.

The importer accepts constant surface inputs on `MeshStandardNodeMaterial`, `MeshPhysicalNodeMaterial`, `PointsNodeMaterial`, `SpriteNodeMaterial`, `LineBasicNodeMaterial` and `LineDashedNodeMaterial`. These become native materials with fixed values. Dynamic overrides on these six types are unsupported. Basic node materials can also sample color, alpha and baked light maps.

When writing Three Object JSON, untextured physical surfaces retain their physical factors, sheen and HDR emission. The writer includes current blend factors, equations and constants. Supply external material records for mapped physical surfaces, edited graph textures or changes that would require rewriting a premultiplied graph.

### Reuse a typed shader expression

Import `Fn` and `overloadingFn` from `fourJS/compat/tsl` or use the exact `three/tsl` alias. A function takes positional arguments or a leading record. When the first argument is a record, it supplies all parameter values. Trailing arguments count toward the call length and remain unevaluated. It returns a typed expression that you can reuse in several materials. The body runs when each graph first builds the call, so use a uniform for values that change between frames.

```js
import { MeshBasicNodeMaterial } from "fourJS/compat/webgpu";
import { Fn, overloadingFn, uniform, vec3 } from "fourJS/compat/tsl";

const gain = uniform(0.75);
const brighten = Fn(({ value, amount = gain }) => value.mul(amount));
const red = Fn(([x]) => vec3(x, 0, 0), { x: "float", return: "vec3" });
const tint = Fn(({ rgb }) => rgb, { rgb: "vec3", return: "vec3" });
const swatch = overloadingFn([red, tint]);
const material = new MeshBasicNodeMaterial({
  colorNode: brighten({ value: swatch(vec3(0.8, 0.5, 0.15)) }),
});

gain.value = 0.5;
```

Use a JavaScript `return` or an arrow expression to return a scalar, vector or matrix. The optional layout declares a return type such as `"float"`, a record as above, or an ordered signature such as `{ inputs: [{ name: "x", type: "float" }], return: "vec3" }`. You can also call `setLayout` on the function. Missing arguments use the body's destructuring defaults. Overloads require layouts and positional arguments. Exact matches take priority and the first matching declaration wins ties. Floating-point inputs support vector-width conversion.

Use numeric or Boolean literals and typed nodes as arguments. Read a texture in a closure or pass its sampled value. Calls inline into the closed graph. Function bodies are trusted application code and stay out of serialized graphs. Statement blocks with output parameters, shader source strings and runtime expression text are unsupported. Recursive builds fail at the native depth limit.

### Conditional shader values

Inside an `Fn` body, `If` and `Switch` can update several `toVar()` locals or return a value. This material assigns a base color by stripe, then highlights one stripe. Changing the uniform moves the highlight without rebuilding the graph.

```js
import { MeshBasicNodeMaterial } from "fourJS/compat/webgpu";
import { Fn, If, Stack, Switch, uniform, uv, vec3 } from "fourJS/compat/tsl";

const highlight = uniform(2);
const stripe = Fn(([index]) => {
  const tint = vec3(0.1, 0.3, 0.8).toVar();
  If(index.lessThan(1), () => {
    tint.assign(vec3(0.9, 0.2, 0.1));
  }).ElseIf(index.lessThan(2), () => {
    tint.assign(vec3(0.8, 0.6, 0.1));
  });
  const base = Stack(tint);
  return Switch(index)
    .Case(highlight, () => base.add(0.2))
    .Case(0, 3, () => base.mul(0.8))
    .Default(() => base);
});
const material = new MeshBasicNodeMaterial({
  colorNode: stripe(uv().x.mul(4).floor()),
});
```

The first matching condition or case wins. A missing `Else` or `Default` preserves unmatched locals. `Stack(local)` captures a read before later writes. To use the chain as an expression, return matching scalar or vector types from every arm, including the fallback. A switch accepts fractional and live scalar labels. Signed and unsigned integer selectors compare all 32 bits and require matching integer labels or in-range integer literals.

All callbacks run synchronously during graph construction. The graph selects between their results per shader invocation, so both alternatives must be safe to evaluate. Assign to a `toVar()` binding only in its declaring scope. Nested functions can read outer variables. To edit a value inside an `Fn`, create a fresh local with `toVar()` in that call. Keep JavaScript side effects, uniform edits and asynchronous work outside the callbacks. Branches can nest up to 64 levels within the native 1,024-node graph budget.

### Typed surface helpers

Use the functions from `fourJS/compat/tsl` with a `MeshBasicNodeMaterial` from `fourJS/compat/webgpu`. This example projects a texture onto a mesh and blends it toward a haze color with increasing view depth.

```js
import { MeshBasicNodeMaterial } from "fourJS/compat/webgpu";
import { mix, rangeFogFactor, triplanarTexture, vec3 } from "fourJS/compat/tsl";

const surface = new MeshBasicNodeMaterial({
  colorNode: mix(
    triplanarTexture(stone, 2).rgb,
    vec3(0.8, 0.85, 0.9),
    rangeFogFactor(4, 30),
  ),
});
```

- `densityFogFactor(density)` and `exponentialHeightFogFactor(density, height)` provide exponential falloffs. Height fog uses the world Y axis. `linearDepth()` reads normalized fragment depth. Pass a projected depth value to linearize a sample from the active camera. `projectionDepth(value, true)` converts logarithmic storage back to perspective depth.
- `lightPosition(light)` and `lightViewPosition(light)` track emitters. For a directional or spot light, `lightTargetPosition(light)` reads the current target in world space and `lightTargetDirection(light)` points from the target toward the light in view space. `directPointLight({ color, lightVector, cutoffDistance, decayExponent })` returns `lightDirection` and attenuated `lightColor`. Use `getDistanceAttenuation({ lightDistance, cutoffDistance, decayExponent })` to obtain only the multiplier.
- `textureBicubic(texture(image, uv()), strength)` uses normalized blur strength. `textureBicubicLevel` takes a fractional mip instead. Both expect a linearly filtered 2D image. `triplanarTextures(x, y, z, scale, position, normal)` uses one image per axis and defaults to local coordinates. Omit Y or Z to reuse X.
- `normalMap(sample, scale)` decodes a tangent-space RGB normal. `bumpMap(texture(image), scale)` perturbs the view normal using neighboring red-channel heights. `getNormalFromDepth(uv, depthImage, inverseProjection, range)` takes top-left UVs. Use `"zero-to-one"` for WebGPU projections and `"negative-one-to-one"` for WebGL projections.
- MaterialX math includes `mx_add`, `mx_subtract`, `mx_multiply`, `mx_divide`, `mx_power`, `mx_modulo`, `mx_invert`, `mx_atan2`, `mx_safepower` and `mx_smoothstep`. The signed power uses the first component. `mx_ifgreater`, `mx_ifgreatereq` and `mx_ifequal` compare scalars or individual lanes. `mx_separate` accepts numeric indices and named channels such as `"outA"`. `mx_frame()` reads the render frame index. The `mixElement`, `stepElement` and `smoothstepElement` functions take the method receiver first.

### Typed mesh node materials

Import mesh node materials from `fourJS/compat/webgpu` for either the WebGL 2 or WebGPU renderer. This example builds a typed fourJS shader graph. Changing a uniform value affects the next draw without recompiling the surface.

```js
import { MeshStandardNodeMaterial } from "fourJS/compat/webgpu";
import { uniform, vec3 } from "fourJS/compat/tsl";

const finish = uniform(0.65);
const paint = new MeshStandardNodeMaterial({
  colorNode: vec3(0.7, 0.18, 0.05),
  roughnessNode: finish,
  metalness: 0.3,
});
mesh.material = paint;
finish.value = 0.25;
```

- `NodeMaterial` and `MeshBasicNodeMaterial` are unlit. Use `colorNode` for a float, RGB or RGBA color. It replaces the ordinary color and map. `opacityNode` accepts a float and `positionNode` accepts the final object-space position. A `fragmentNode` replaces the complete fragment result, including lighting and opacity.
- `MeshNormalNodeMaterial` visualizes the packed view normal. `MeshMatcapNodeMaterial` uses a borrowed `matcap` texture or a procedural gradient. These and the lit classes accept a view-space `normalNode` and support flat shading.
- `MeshLambertNodeMaterial`, `MeshPhongNodeMaterial` and `MeshToonNodeMaterial` support emission, ambient and hemisphere lighting, four directional lights and up to eight point or spot lights. Phong adds `specularNode` and `shininessNode`. Toon accepts a `gradientMap` ramp.
- `MeshStandardNodeMaterial` uses the native GGX distribution, correlated Smith visibility and Schlick Fresnel terms with `metalnessNode` and `roughnessNode`. `MeshPhysicalNodeMaterial` adds IOR, specular tint and intensity, clearcoat and clearcoat roughness. `MeshSSSNodeMaterial` adds a thin-surface backlighting approximation when `thicknessColorNode` is set.

The GGX graphs keep all four directional lights, ambient and hemisphere lighting. They evaluate the first four positional slots, or two with clearcoat. Active thickness scattering uses one fewer positional slot. The 1,024-node graph limit applies to the combined lighting model and custom expressions. Environment lighting, area lights, transmission and other advanced physical lobes are outside these node models.

Assign new expression objects to change the graph. Clones share expressions and their uniforms but compile independent native materials. Call `dispose()` on each material after use and release caller-owned textures separately. Live graphs cannot be written as material JSON. The JSON importer has its own fixed-input limits.

### Node materials for lines, points, sprites and shadows

The same typed graph works on native primitives in both renderers. Import the materials from `fourJS/compat/webgpu` and build expressions with `fourJS/compat/tsl`.

```js
import { Line, LineDashedNodeMaterial } from "fourJS/compat/webgpu";
import { time } from "fourJS/compat/tsl";

const stroke = new LineDashedNodeMaterial({
  color: 0xffaa33,
  dashSize: 0.2,
  gapSize: 0.1,
  dashOffsetNode: time.mul(0.5),
});
const line = new Line(path, stroke).computeLineDistances();
scene.add(line);
```

- `LineBasicNodeMaterial` and `LineDashedNodeMaterial` draw native single-pixel lines. The dash mask reads `lineDistance`. Use a non-indexed path with `computeLineDistances()` or supply that scalar attribute. `scaleNode`, `dashSizeNode`, `gapSizeNode` and `dashOffsetNode` override the numeric controls.
- `SpriteNodeMaterial` projects a camera-facing quad. `positionNode` sets a local center, `scaleNode` multiplies its size, and `rotationNode` rotates in radians about the sprite anchor. `PointsNodeMaterial` adds a scalar or two-component `sizeNode`. Orthographic and non-attenuated point sizes are physical pixels. Perspective attenuation multiplies by half the viewport height divided by camera-space depth.
- `Points` expands each shader-driven point into four copies of its center with corner UVs, color and named vertex attributes. Camera views share these buffers. Projected quad storage, including temporary remapping, has a 64 MiB budget per cloud. Picking uses authored positions and does not execute vertex expressions or test dash gaps.
- `ShadowNodeMaterial` multiplies the receiver's opacity by the combined shadow coverage and supports live color and opacity nodes. Enable `renderer.shadowMap.enabled`, the light's and occluder's `castShadow`, and the receiver mesh's `receiveShadow`.

After removal, dispose each line, point cloud or sprite to release its generated buffers. Dispose the materials, source geometry and textures separately when their last user is done.

### Wide paths, segments and wireframes

Use the `lines` add-ons for strokes wider than one pixel. WebGL 2 and WebGPU use the same typed graph to expand each endpoint pair into a camera-facing ribbon. The renderer updates `resolution` before drawing, including render targets and `ArrayCamera` subviews.

```js
import { Line2 } from "fourJS/compat/addons/lines/Line2.js";
import { LineGeometry } from "fourJS/compat/addons/lines/LineGeometry.js";
import { LineMaterial } from "fourJS/compat/addons/lines/LineMaterial.js";

const path = new LineGeometry()
  .setPositions([-1, 0, 0, 0, 1, 0, 1, 0, 0])
  .setColors([1, 0.1, 0, 1, 1, 0, 0, 0.5, 1]);
const stroke = new LineMaterial({
  linewidth: 6,
  vertexColors: true,
  dashed: true,
  dashSize: 0.2,
  gapSize: 0.1,
});
const route = new Line2(path, stroke);
scene.add(route);
```

- `LineGeometry` joins consecutive points. `LineSegmentsGeometry` takes independent XYZ pairs for `LineSegments2`. `new WireframeGeometry2(mesh.geometry)` collects unique triangle edges for `Wireframe`. Each geometry supports up to 1,048,576 segments and requires readable CPU attributes.
- Width is measured in logical canvas pixels or render-target texels. Set `worldUnits` for a projected world-space diameter. Solid segments have round caps. Dashed segments have flat ends and share cumulative local-space lengths. Set `dashScale` and `dashOffset` to adjust the pattern. After editing an interleaved endpoint, set its `needsUpdate` flag and call `route.computeLineDistances()`, `path.computeBoundingBox()` and `path.computeBoundingSphere()`.
- The `lines/webgpu` variants of `Line2`, `LineSegments2` and `Wireframe` default to `Line2NodeMaterial` from `fourJS/compat/webgpu`. Both material classes support `colorNode`, `lineWidthNode`, `dashSizeNode`, `gapSizeNode`, `dashScaleNode` and `dashOffsetNode`. The line template reserves the vertex position. World widths use billboards and do not provide volumetric tube depth.
- For picking in pixels, call `raycaster.setFromCamera()` and render first or supply a positive `resolution`. Picking tests the numeric width and `raycaster.params.Line2.threshold`, including dash gaps. Hits include `pointOnLine` and the segment index in `faceIndex`. Shader overrides do not run on the CPU.
- Dispose the geometry and material once their last user is removed. Live graphs cannot be serialized to material JSON. For interchange, export the centerline as ordinary `LineSegments` in a format supporting lines. The mesh exporters reject the shared ribbon template.

### Layered render targets and texture reads

Use `RenderTarget3D` or `WebGL3DRenderTarget` for a volume. Use `WebGLArrayRenderTarget` for independent images of the same size. The compatibility WebGL and WebGPU renderers support all three. After initialization, a regular `render()` draws into a reusable surface and commits its color to the selected slice on the GPU. Reading pixels back is optional.

```js
import { RenderTarget3D, MeshBasicNodeMaterial } from "fourJS/compat/webgpu";
import { texture3D, uv, vec3 } from "fourJS/compat/tsl";

await renderer.init();
const volume = new RenderTarget3D(128, 128, 4);
const previous = renderer.getRenderTarget();
const layer = renderer.getActiveCubeFace();
const mip = renderer.getActiveMipmapLevel();
try {
  renderer.setRenderTarget(volume, 2);
  renderer.render(scene, camera);
} finally {
  renderer.setRenderTarget(previous, layer, mip);
}
const slice = new MeshBasicNodeMaterial({
  colorNode: texture3D(volume.texture, vec3(uv(), 2.5 / volume.depth)),
});
// After the last draw, release both resources.
slice.dispose();
volume.dispose();
```

`setRenderTarget(target, slice, mip = 0)` uses a zero-based layer or volume slice. `setSize(width, height, depth)` keeps the texture identity and discards old pixels. Pass `{ generateMipmaps: true }` to allocate a full chain. Draw each required mip explicitly. Array levels keep the same layer count. Volume depth halves at each level, down to one. Use a full clear or a full draw when changing slices. Only color is copied into the texture. Depth and stencil contents do not follow slices.

Linear unsigned-byte R, RG and RGBA attachments and linear half-float RGBA attachments are supported, subject to device limits. The complete texture, draw surface, padded readback buffer and expanded pixel result each have a 64 MiB limit. `await renderer.readRenderTargetPixelsAsync(target, x, y, width, height, buffer, slice, mip)` reads a bottom-left region as RGBA bytes or binary16 words. WebGL also supports synchronous `readRenderTargetPixels` with a supplied buffer. Storage belongs to the rendering device and has no serializable CPU image.

For mesh node materials, import these graph helpers from `fourJS/compat/tsl`.

- `texture(image, uv)`, `textureLevel(image, uv, mip)` and `textureLoad(image, xy, mip)` sample 2D images and color targets. On an array append `.depth(layer)` or supply the layer as the third coordinate.
- `texture3D(image, uvw)`, `texture3DLevel(image, uvw, mip)` and `texture3DLoad(image, xyz, mip)` read a volume. The load helpers take texel coordinates. Filtered samples take normalized coordinates. `texture3D(image).normal(uvw)` estimates the volume normal from the red channel.
- `cubeTexture(image, direction)` samples a cube with a direction vector. Texel loads require 2D, array or volume textures.
- Chain `.sample(coordinates)`, `.load(coordinates)` or `.level(mip)` to create another read. `textureSize(image, mip)` and `.size(mip)` return width and height. `maxMipLevel(image)` computes the base-two logarithm of the larger dimension. Materials borrow their texture bindings.

### Motion trails and frame captures

Use `AfterimagePass` to retain motion trails or `SavePass` to capture an image for later use with `TexturePass`. A `ClearPass` can supply a solid background for a translucent overlay. The [frame capture example](../../docs/guides/three-compatibility.md#hold-a-frame-and-blend-it-with-later-frames) runs on WebGL2 and WebGPU. Trails and default snapshots require half-float rendering. Each surface is limited to 64 MiB. The application owns supplied capture targets and overlay textures.

### Bloom, grain and halftone passes

With the [exact aliases](../../docs/guides/three-compatibility.md) in place, insert these effects after the scene render and before the output transform. Both WebGL2 and WebGPU run the same native screen graphs. Await `renderer.init()` before setting up the composer.

```js
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { FilmPass } from "three/addons/postprocessing/FilmPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const composer = new EffectComposer(renderer);
const glow = new UnrealBloomPass(undefined, 0.8, 0.25, 0.75);
glow.bloomTintColors[2].set(1, 0.9, 0.75);
const passes = [
  new RenderPass(scene, camera),
  glow,
  new FilmPass(0.12, false),
  new OutputPass(),
];
for (const pass of passes) composer.addPass(pass);
composer.render(1 / 60);

// At shutdown
for (const pass of passes) pass.dispose();
composer.dispose();
```

`UnrealBloomPass(resolution, strength, radius, threshold)` extracts highlights and mixes five progressively blurred levels. `BloomPass(strength, kernelSize, sigma)` applies an alpha-weighted Gaussian glow across the full image. The kernel size caps the normalized kernel at an odd number of taps from 1 to 25. Set `pass.combineUniforms.strength.value` to animate it. Both passes use the current input dimensions and require half-float rendering. Each intermediate surface is limited to 64 MiB. Both publish back to the read buffer by default, with a separate composition surface to avoid sampling the active attachment.

`FilmPass(intensity, grayscale)` advances its grain clock by the frame delta in seconds. `DotScreenPass(center, angle, scale)` measures the pattern center in source pixels and the angle in radians. Edit their `uniforms` values between frames. Both preserve alpha and swap buffers. The passes draw full frames, so an extra clear is unnecessary. Stencil masks and shader source edits are unsupported.

### Compatibility cube cameras

Use a compatibility `CubeCamera` to capture reflections at a point in a scene. The six cameras follow the parent transform and share the probe's layer mask. A single update renders a 3 by 2 atlas, restores the renderer's previous target, face and mip level, and updates the existing texture. Assign that texture to a scene background, scene environment or standard material environment map.

```js
import { CubeCamera, WebGLCubeRenderTarget } from "fourJS/compat/three";

const target = new WebGLCubeRenderTarget(128);
const probe = new CubeCamera(0.1, 100, target);
probe.position.set(0, 2, 0);
await renderer.init();
await probe.update(renderer, scene);
preview.background = target.texture;

// When the preview closes, detach the borrowed texture and release the target.
preview.background = null;
target.dispose();
```

WebGL publishes the result synchronously using a blocking readback. With `fourJS/compat/webgpu`, `CubeRenderTarget` is also available. Await `renderer.init()` before the first update and await each WebGPU capture before sampling, recapturing or resizing. The capture uses CPU staging. Keep probe resolution and update frequency modest. Each full readback must fit in 64 MiB, including expansion of half-float components to 32 bits. The atlas must fit the device's texture limits.

For a single face, bind `renderer.setRenderTarget(target, face, mipLevel)`, call `await renderer.renderAsync(scene, camera)`, then restore the previous binding. WebGL also accepts synchronous `render()`. Faces run in +X, −X, +Y, −Y, +Z, −Z order. Use `probe.activeMipmapLevel` for six-face captures of a specific level. Explicit levels preserve other authored levels and start empty. A base capture can use `{ generateMipmaps: true }` for automatic filtering before explicit levels are authored.

The target stores linear RGBA8 by default. Use `{ type: HalfFloatType }` for HDR on supported devices. To read a region, pass a `Uint8Array` or a half-word `Uint16Array` and the face index to `renderer.readRenderTargetPixelsAsync(target, x, y, width, height, buffer, face)`. Reads use the published base level. `target.clear(renderer)` fills the six base color faces with the current clear color. To sample depth, attach a CubeDepthTexture before drawing. Stencil stays private to the draw surfaces. `target.fromEquirectangularTexture(renderer, panorama)` converts a readable local panorama. Captured cubes are runtime resources and cannot be serialized as static image assets.

### WebXR controllers and WebGL presentation

`fourJS/compat/three` and `fourJS/compat/webgpu` expose `WebXRController`. For a live session, use `WebGLRenderer.xr` in a secure browser context. Attach the camera and input spaces to a common group. Moving or turning that group moves the eyes, hands and pointing rays together. The runtime continues to supply local poses in meters.

```js
import { Group, Raycaster } from "fourJS/compat/three";

// Start with a WebGLRenderer, a scene, a camera and an Enter VR button.
const rig = new Group();
const xr = renderer.xr;
xr.enabled = true;
xr.setReferenceSpaceType("local-floor");
const ray = xr.getController(0);
const grip = xr.getControllerGrip(0);
const hand = xr.getHand(0);
rig.add(camera, ray, grip, hand);
scene.add(rig);

const picker = new Raycaster();
ray.addEventListener("select", () => {
  if (!ray.visible) return;
  picker.setFromXRController(ray);
  const [hit] = picker.intersectObjects(scene.children);
  if (hit) hit.object.dispatchEvent({ type: "picked", point: hit.point });
});
renderer.setAnimationLoop(() => renderer.render(scene, camera));

enterVR.onclick = async () => {
  const session = await navigator.xr.requestSession("immersive-vr", {
    requiredFeatures: ["local-floor"],
    optionalFeatures: ["hand-tracking"],
  });
  await xr.setSession(session);
};
```

The controller groups survive disconnection. Attach a model to the grip and a pointer to the target ray. Connection, selection and squeeze events expose the source in `event.data`. Read `hasLinearVelocity` and `hasAngularVelocity` before using a velocity. When the device grants hand tracking, `hand.joints["index-finger-tip"]` exposes a tracked group with a `jointRadius` in meters. Check the joint's visibility before using its pose. A pinch starts at 15 mm and ends above 25 mm between the thumb and index tips. Listen for `pinchstart` and `pinchend` or read `hand.inputState.pinching`.

To teleport, pass an offset reference space to `xr.setReferenceSpace()`. Pass `null` to return to the original space. The animation callback receives the XR frame as its second argument during tracked frames. The desktop loop resumes when the session ends. Calling `await xr.setSession(null)` ends the active session. Renderer disposal also ends it.

The compatibility renderer draws directly to the WebGL base layer with each eye's projection and viewport. It skips the desktop output-conversion pass. The aggregate camera uses the viewer pose and the first eye's projection. For asymmetric projection work use `xr.getCamera().cameras`. For layers, depth sensing, anchors and environmental hit tests, use the native `startWebXRPresentation` API instead. WebGPU headset presentation is unavailable.

### Buffer geometry utilities

`BufferGeometry` supports in-place `applyMatrix4`, `applyQuaternion`, `translate`,
`scale`, `rotateX`, `rotateY`, `rotateZ`, `lookAt` and `center`. These methods
edit base positions, normals and tangent directions and refresh any computed
bounds. They preserve interleaved storage, tangent handedness and authored
morph streams. A transformed primitive exports its actual vertex streams
in Object JSON. Use a model format with morph targets to save a morph palette.

`computeBoundingBox()` includes absolute poses or accumulates the negative and
positive extents of each relative offset. `computeBoundingSphere()` measures
the furthest base or individual pose vertex from that box's center. Recompute
these bounds after editing attributes directly. `computeTangents()` uses triangle
groups, positions, normals and UVs. It also accepts unindexed triangles.

Use `fourJS/compat/addons/utils/BufferGeometryUtils.js` directly or map
`three/addons/utils/BufferGeometryUtils.js` with the exact aliases. The add-on
accepts compatibility geometries and attributes.

```ts
import {
  estimateBytesUsed,
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from "fourJS/compat/addons/utils/BufferGeometryUtils.js";

const combined = mergeGeometries([wall, trim], true);
if (combined) {
  const welded = mergeVertices(combined);
  const shaded = toCreasedNormals(welded, Math.PI / 4);
  console.log(estimateBytesUsed(shaded));
  combined.dispose();
  welded.dispose();
  // Use shaded on the mesh and dispose it when finished.
}
```

- `mergeGeometries` joins local-space meshes. Pass `true` for a material group per input. Indexed and nonindexed meshes must be merged separately. `mergeVertices` retains distinct UV, normal, skin and native morph values when welding within a tolerance. `mergeGroups` sorts and coalesces complete visible primitives in place. `toTrianglesDrawMode` expands triangle strips and fans into independent indexed triangles.
- `deepCloneAttribute`, `deinterleaveAttribute` and `remapAttribute(field, indices)` produce independent packed fields. Each index selects the source tuple for one output slot. `deinterleaveGeometry` updates the geometry in place. `interleaveAttributes` requires matching scalar storage, count and instance rate. Binary16 fields require packed storage. Incompatible layouts return `null` from `interleaveAttributes`, `mergeAttributes` and `mergeGeometries`.
- `toCreasedNormals` returns expanded geometry for indexed input and updates nonindexed geometry in place. `computeMikkTSpaceTangents(geometry, generator, negateSign)` updates the geometry in place, expands indexed corners and flips handedness by default. Supply an initialized MikkTSpace implementation with `generateTangents(positions, normals, uvs)` returning a `Float32Array`.
- `computeMorphedAttributes(mesh)` returns bind fields and independent local-space position and normal snapshots of the current native pose. Morphing precedes skinning. Vertices outside complete draws stay zero and missing normals stay undefined.
- CPU operations reject borrowed `GLBufferAttribute` streams. `estimateBytesUsed` uses field metadata to sum logical attribute and index bytes, excluding padding. Attribute concatenation, interleaving and remapping allow up to 64 MiB per output stream. Geometry merging accepts up to 256 MiB of native input streams in total.

### Molecular, grid and animation loaders

Import each loader from its own module under `fourJS/compat/addons/loaders/`.
The exact `three/addons/loaders/*.js` aliases work with the same classes.
They accept a loading manager, support progress and cancellation, and expose
`parse` for input already in memory.

```js
import { AnimationMixer } from "fourJS/compat/three";
import { BVHLoader } from "fourJS/compat/addons/loaders/BVHLoader.js";

const { skeleton, clip } = await new BVHLoader().loadAsync("walk.bvh");
const mixer = new AnimationMixer(skeleton.bones[0]);
mixer.clipAction(clip).play();
// Advance once per frame with elapsed time in seconds.
mixer.update(1 / 60);
```

- `BVHLoader.parse(text)` preserves hierarchy, rest offsets and rotation order.
  Set `animateBonePositions` or `animateBoneRotations` to false before loading to
  omit that channel. Duplicate or unsafe bone names bind by UUID. Limits are
  8 MiB per file, 2,048 joints and 262,144 joint poses. Static channels need
  only one key when the whole capture is still.
- `MDDLoader.parse(buffer)` returns absolute XYZ `morphTargets` and one
  `.morphTargetInfluences` track. The identity matrix of weights is limited to
  2,048 frames. For direct playback use `sample(seconds, xyz)` on the result
  with a Float32Array holding three values per point. Use native
  `parseMdd(buffer)` for larger frame counts without building a weight matrix.
- `PDBLoader.parse(text)` returns linear RGB `geometryAtoms` for points,
  `geometryBonds` for line segments and `json.atoms` containing coordinates,
  sRGB byte triples and element symbols. The first model is selected by default.
  Set `loader.model` to select another MODEL serial. Decoded source streams
  are capped at 16 MiB before expansion of bond endpoints.
- `VTKLoader.parse(buffer)` reads legacy files and single-piece XML, including
  compressed VTP and single-topology unstructured grids. Use
  `await loader.parseAsync(buffer)` for streamed decompression. For mixed
  triangles, lines and points, use `createVtkLoader()` from `fourJS/assets`
  and draw each returned primitive separately.

Dispose the two PDB geometries, VTK geometry or BVH skeleton when finished.
The native asset readers enforce a 64 MiB file limit by default.

### Geometry add-ons

Each constructor has its own module under `fourJS/compat/addons/geometries/`.
The opt-in aliases also accept the matching `three/addons/geometries/*.js`
imports. All generators use fourJS geometry and text primitives.

```js
import { Mesh, MeshStandardMaterial, Scene } from "fourJS/compat/three";
import { ParametricGeometry } from "fourJS/compat/addons/geometries/ParametricGeometry.js";
import { ParametricFunctions } from "fourJS/compat/addons/geometries/ParametricFunctions.js";
import { FontLoader } from "fourJS/compat/addons/loaders/FontLoader.js";
import { TextGeometry } from "fourJS/compat/addons/geometries/TextGeometry.js";

const scene = new Scene();
const ribbon = new ParametricGeometry(ParametricFunctions.mobius, 16, 80);
const font = await new FontLoader().loadAsync("fonts/example.typeface.json");
const label = new TextGeometry("fourJS", { font, size: 1, depth: 0.12 });
const material = new MeshStandardMaterial();
const caption = new Mesh(label, material);
caption.position.set(-2, -4, 0);
scene.add(new Mesh(ribbon, material), caption);
```

- `ParametricGeometry(func, slices, stacks)` calls `func(u, v, target)` to write
  each sample into a reusable vector. `ParametricFunctions.js` supplies `plane`,
  `klein`, `mobius` and `mobius3d`.
- `BoxLineGeometry` emits shared edges once for `LineSegments`. `RoundedBoxGeometry`
  uses six material slots, arc-length UVs and a radius capped at half the shortest
  dimension. Zero radius or zero subdivisions produces an ordinary indexed box.
- `ConvexGeometry` takes up to 16,384 positions defining a solid hull.
  `LoftGeometry` connects equal-sized profiles and accepts `closed`, `capStart`
  and `capEnd`. Cap triangulation accepts up to 4,096 points per profile.
  `TeapotGeometry` lets you select the bottom, lid and body.
- `DecalGeometry(mesh, position, orientation, size)` clips the mesh's base
  triangles in world space. Recreate the decal after moving the mesh.
  Projection uses the base pose and excludes per-instance transforms.
  The same module exports `DecalVertex(position, normal)`. Its `clone()` copies
  the position and the optional normal independently.
- `FontLoader` reads typeface JSON. Use `font.generateShapes(text, size)` for
  editable contours. `TextGeometry` uses the native extruder and returns a
  buffer geometry with separate cap and wall groups. The default size is 100
  and depth is 50. Supply a font for nonempty text. Text is limited to 16,384
  UTF-16 code units, 16,384 sampled points per glyph and 100,000 per string.

The constructors bound generated surfaces to a million vertices. Decals reserve
space for up to seven output triangles per input triangle. JSON export writes
editable buffer data, so reopening a scene needs no original sampling function,
font file or decal source. Constructor parameters remain available on the live
objects.

### Compatibility controls and glTF

The [migration guide](../../docs/guides/three-compatibility.md#edit-and-exchange-a-model) covers the optional map and transform controls, loading managers and glTF adapters. The native glTF exporters also accept a `nodeExtras` callback to map a scene or node's metadata into JSON. Its optional indices identify the exported node and the content node that holds its mesh. Scene containers omit both. Use `meshResources` to export authored geometry and material while the viewport displays alternatives.

### Morph and joint playback

The [procedural clip and IK example](../../docs/guides/three-compatibility.md#generate-motion-and-aim-a-chain) combines the optional `AnimationClipCreator` and `CCDIKSolver` animation modules. Run the mixer before solving for the final bone pose. Add the optional `CCDIKHelper` to visualize the target, effector and links.

`GLTFLoader` exposes animated triangle morphs as packed `NumberKeyframeTrack` values. Play the returned clips on their scene, or animate individual target names from the mesh's `morphTargetDictionary`.

```js
import { AnimationMixer } from "fourJS/compat/three";
import { GLTFLoader } from "fourJS/compat/addons/loaders/GLTFLoader.js";

const model = await new GLTFLoader().loadAsync("face.glb");
const mixer = new AnimationMixer(model.scene);
const action = mixer.clipAction(model.animations[0]).play();
mixer.update(0.25); // elapsed seconds
action.stop(); // restore the original pose
```

- A `.morphTargetInfluences` number track has one value per target per key. A scalar channel can use a zero-based slot such as `.morphTargetInfluences[2]` or a name such as `.morphTargetInfluences[Smile]`. These bindings share the underlying weights, including when a scene action targets the same mesh by UUID. Use individual channels on `AnimationObjectGroup`.
- For manually authored geometry, assign an array of packed XYZ attributes to `geometry.morphAttributes.position` before creating the mesh. The optional `normal` array must have the same layout and a base normal attribute. Assign the attribute names to address poses by name. Set `geometry.morphTargetsRelative` for deltas. Absolute frame caches such as MDD use the default of `false`.
- `mesh.morphTargetInfluences` exposes live float32 weights. After replacing a palette, uncache its actions and call `mesh.updateMorphTargets()` to rebuild the dictionary and reset weights. Changing attribute data in place requires `needsUpdate = true`. Dispose each mesh to release its pose cache, then release any shared materials and geometries when their last user is done.
- Skeletal selectors such as `.bones[Hand].quaternion` and `.bones[0].position` resolve only to a skinned mesh's registered joints. Position, scale, quaternion and individual XYZ transform components are supported. Morphing precedes skinning.
- Native glTF interchange supports up to four targets and linear or stepped weights. Larger position palettes use per-mesh CPU evaluation up to 2,048 targets and 64 MiB of expanded XYZ data. A clip can bind up to 100,000 channels with 4,194,304 morph samples. Bake the pose before using wireframe materials or geometry JSON.

### Compatibility constants

`fourJS/compat/three` and `fourJS/compat/webgpu` expose all 211 r187 constant names, including the legacy `MipMap` filter spellings and the mouse and touch action tables. `REVISION` is the targeted Three.js compatibility revision (`"187"`). Use the fourJS package version to identify the installed release.

The aliases provide the original identifiers so imports and serialized values remain stable. Each API still validates the settings it supports. For example, `DataTexture` accepts unsigned bytes and transform tracks support linear and discrete interpolation. See the [native mappings and renderer limits](../../docs/R187-CONSTANTS.md).

### Compatibility spotlights

Import `IESSpotLight` and `ProjectorLight` from `fourJS/compat/webgpu`. Assign an angular intensity profile to `iesMap` or a slide to `map`. Copies share those textures, so keep them alive while any light uses them. Set a positive `ProjectorLight.aspect` to fix the lens ratio, or use `null` to follow the slide dimensions on world matrix updates.

`Light.registerNode(Constructor)` makes a light node constructor available to host node builders for instances of that light class. Native rendering reads the light settings directly and does not invoke custom constructors.

### Three.js texture resources

Packed RGBA 4/4/4/4 and 5/5/5/1 data imports expand to normalized RGBA bytes. Unsigned-byte alpha imports use zero RGB. Packed finite R11G11B10 and shared-exponent RGB9E5 values expand exactly to opaque RGBA16F.

`parseThreeTextureResources(document, { resolveImage, resolveTexture })` reads the `textures` and `images` arrays in an Object3D or material export. To import a standalone texture, pass `{ textures: [texture.toJSON()], images: [texture.source.toJSON()] }`. For external or data URLs, supply a synchronous `resolveImage(url, sourceUuid)` returning already-decoded, top-row-first RGBA8 pixels. `createThreeTextureLoader(options)` reads the same document through an AssetManager.

Look up a native map with `resources.resolveTexture(textureUuid)`. The binding in `resources.bindings` retains the UV channel, centered matrix and serialized definition. Textures sharing an image UUID decode it once. Linear R8/RG8, RGB8, RGBA8 and linear RGBA half-float data are supported. RGBA Float32 data is rounded to the native binary16 storage precision and values outside its finite range are rejected. Color maps can request sRGB decoding. Call `resources.dispose()` to release imported textures. Native maps supplied by `resolveTexture` remain caller-owned.

### Three.js animation assets

`assets.load(url, createThreeAnimationLoader())` loads a Three.js AnimationLoader array or a single serialized clip and returns an array of playable native clips. Pass `{ mapPath: (name) => nativeBindingPath }` when the target scene uses different property names. The asset manager applies its configured response byte limit before decoding.

### Three.js Object JSON scenes

`parseThreeObject(json)` or `createThreeObjectLoader(options)` reads an `Object3D.toJSON()` document into a native root, node/resource UUID maps and node-to-animation attachments. Scene, Group, Object3D and Mesh nodes retain hierarchy, local transforms, visibility, layers and user data. Meshes reuse geometry and materials by UUID, honor material group assignments, and carry authored morph weights. Bone and SkinnedMesh nodes resolve shared skeleton UUIDs after the full hierarchy is available. Attached and detached skinning preserve the authored bind matrix. Shared rigs and oversized palettes use independently posed CPU geometry. The returned `skeletons` map exposes each rig by UUID.

InstancedMesh imports as a group containing one native mesh per active source instance, in array order, ahead of any authored child nodes. Instances share the imported geometry and material slots. Linear RGB instance colors multiply the material color, with equal tints sharing one owned material variant. Each instance retains its exact local matrix, including shear. The importer accepts up to 100,000 active instances per object and one million expanded tinted material slots. Three.js Object3D JSON omits per-instance morph textures.

Explicit matrix ownership preserves static shear. Embedded image and texture tables populate materials automatically. The scene exposes shared maps and UV metadata through `textureResources`. Supply `resolveImage` for URL image sources or `resolveTexture` to borrow a caller-owned native map.

Three Object JSON batches restore registered geometry and active instance IDs, per-instance affine matrices, linear RGBA multipliers, visibility, material, sorting and camera-frustum selection. Reserved vertices and indices are omitted from native submissions. The importer reads instance transforms from the original Float32 image table, preserving values finer than a half-float texture can represent. Subsequent native allocations use monotonically increasing IDs.

Sprite nodes use camera-facing unit quads with the authored center, material rotation, tint and perspective size attenuation. Sprite maps retain their UV transforms and texture ownership. A sprite without a map owns a white texel for tinting.

Scene fog retains its linear distance interval or exponential-squared density. Packed fog colors are converted to linear RGB.

Scene fog retains its linear distance interval or exponential-squared density. Packed fog colors are converted to linear RGB.

Object JSON also imports PointsMaterial sprites and one-pixel LineBasicMaterial or LineDashedMaterial draws. Connected and closed lines expand into independent native line pairs per material group. Draws with matching topology share a geometry view. Dashed lines bake the imported lineDistance pattern and interpolate vertex colors and UVs at each dash boundary.

Imported LOD groups resolve level UUIDs to their existing children. Distances and hysteresis control per-camera selection. A frozen group starts at the visible level saved by the producer and can switch through an explicit update.

The legacy `PointCloud` node spelling resolves to the same native point cloud as `Points`. Custom object types carrying only standard Object3D fields become native transform groups, preserving children, UUID, transforms, layers, visibility, metadata and animation attachments. A custom record with geometry, material, rig or other extension-specific fields raises an import error.

Use `asset.animationTarget(node)` to play a clip from `asset.nodeAnimations.get(node)` relative to that subtree. It also resolves named morph targets. Set `transformAuthority = "animation"` on nodes whose transforms are animated. `asset.dispose()` detaches the imported root and releases owned GPU-facing resources.

This interchange path accepts the geometry, material and clip types documented by their respective readers. It supports explicit BufferGeometry mesh data and parameter records for segmented boxes and planes, circles, rings, spheres, cones, cylinders, capsules, lathes, tori, torus knots and polyhedra. Generated geometry retains the reference UV layout and material groups. Tube geometry reads serialized 3D lines, quadratic and cubic Béziers, and open or closed Catmull–Rom curves with their authored tension and knot spacing. Shape and extrusion geometries resolve scene-local shape UUIDs and their hole contours, sampling line, Bézier, ellipse and spline segments. Extrusion supports beveled walls, material groups and sweeps along serialized 3D paths. Each generated primitive is limited to one million vertices.

Perspective and orthographic cameras preserve zoom, film shift, clipping distances and view tiles. Ambient, hemisphere, spherical harmonic, rectangular, point, directional and spot lights map to native emitters. Directional and spot lights track target nodes as they move and use the world origin for absent targets. Native shadow maps are square, so rectangular shadow requests use the larger dimension. Spot projector maps and non-inverse-square punctual falloff are unsupported.

Object JSON scene texture UUIDs can specify a screen-aligned UV map, six cube faces, or an equirectangular panorama. Screen backgrounds use their authored UV matrix. Directional backgrounds and standard-material lighting keep separate rotations and intensity. Cube backgrounds also honor blurriness. The importer converts readable RGBA8 and RGBA16F panoramas to linear radiance once per source, and releases converted cubes with the scene.

Three material JSON preserves independent signed X and Y strengths on standard and physical tangent-space normal maps, including clearcoat. USDZ preserves the signed base normal scales in its Preview Surface texture. glTF normal textures store a single scale, so exporting a mapped layer with unequal axis magnitudes raises a `RangeError`.

Three Object and material JSON import `MeshLambertMaterial` and `MeshPhongMaterial` as native surface shader graphs. Register the node-material pipeline on the chosen GPU backend. Diffuse and emissive colors and intensities, vertex colors, opacity and diffuse/emissive maps are supported. Both materials add baked light-map irradiance and apply red-channel ambient occlusion to indirect diffuse lighting. Phong also restores specular color, shininess and the red channel of its specular map. Ambient, directional, point and spot lights use linear-light diffuse and normalized Blinn–Phong reflection. The importer currently accepts front, back and double-sided materials, independent UV0/UV1 channels and centered offset/repeat/rotation per map, and smooth normals. Object-space and tangent-space normals, independent normal scales and red-channel bump maps restore surface detail. Tangent space is reconstructed from world-position and UV derivatives. Color draws restore alpha cutoff, object-space hashed alpha and the green channel of a separately transformed alpha map. Thresholds use texture alpha, vertex alpha and opacity together. Authored cube and equirectangular environment textures support reflection, refraction, Euler rotation, and multiply/mix/add blending weighted by reflectivity and the red specular mask. Classic environment blending follows r187’s reflectivity convention. The standalone reader borrows its native texture from the supplied resolver. These graphs do not sample irradiance probes or hemisphere lighting.

### ObjectLoader compatibility limits

The mixed-scene browser fixture loads the same r187 JSON through `THREE.ObjectLoader` and `createThreeObjectLoader()`. It compares WebGL2 and WebGPU pixels for textured and instanced meshes, a colored batch, a camera-facing sprite, lines, points, LOD and a moving skinned mesh under both solid and textured backgrounds.

| Serialized feature            | Native import behavior                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Material types                | Basic, Lambert, Phong, Standard, Physical, Points, LineBasic, LineDashed and Sprite materials instantiate native draws. Toon, Normal, Depth, Shader and RawShader material records require another conversion before import.                                                                                                                                                                                                                                   |
| Lights and shadows            | Point and spot lights require inverse-square falloff. Projected spot maps raise an error. Shadow bias, normal bias, clipping and map size are imported. Rectangular shadow maps use the larger dimension for both axes. Shadow filter radius, blur samples and map type round-trip in Object JSON; rendering still uses the native PCF/VSM paths until shadow-map type is honoured in the backends. Spot shadow focus and aspect have no imported equivalents. |
| Image loading                 | Embedded typed pixels decode directly. URL and data-URL images require a synchronous host image resolver or caller-owned texture. The scene loader takes a decoded JSON document or a fetch response and delegates network policy to the application’s asset manager.                                                                                                                                                                                          |
| Extensions and scene metadata | The native reader has no custom geometry-constructor registration API. Three’s `Object3D.up` and `static` flags are not restored. Supply a native look-at up vector when subsequent edits depend on the authored orientation.                                                                                                                                                                                                                                  |

`createCity(options, materialFor?)` returns a native `root` group, the seeded layout and a `dispose()` method. Each tower uses a detailed facade. Repeated street meshes share geometry. Street furniture shares materials by role, while pedestrian materials carry the individual outfit. Pass `materialFor(role, packedSrgb)` for custom street shaders. The default slab and curb use six-metre repeating physical paving maps with scored concrete joints, speckled granite, roughness and surface relief. Pavement and prop texture generation reuse the eight MaterialX gradient directions in nearby texture samples. Streetlights and traffic signals preserve their emissive lenses. Benches, hydrants, baskets and street trees have triangle-mapped native physical finishes. Their baked maps use the neutral local pose and are shared by repeat placements. Walking and standing pedestrians share their pose geometry. Each crowd index receives a compact physical color and roughness atlas for facial features, skin, hair, clothes, shoes and accessories. Seeded palette selection uses deterministic float32 arithmetic calibrated against the Chromium r187 renderer. Disposal releases generated geometry, tower textures and generated materials. The caller owns materials supplied through the callback. Detailed scenes accept up to 64 towers.

The `fourJS/geometry` entry point includes `streetlightGeometry`, `trafficlightGeometry`, `trashcanGeometry`, `benchGeometry` and `hydrantGeometry` for the matching `generateCity` placement streams. Each indexed mesh carries a per-vertex `partId` region for caller-defined shading and owns its geometry buffers.

`streetTreeGeometry` includes the tree grate, root flare, branches and six lobed canopy clusters with crown-blended normals. `sidewalkGeometry` returns separate rounded concrete slab and raised stone curb meshes sized to the city block.

`pedestrianGeometry("walk" | "stand", height)` returns a posed pedestrian with face, clothing, accessory and shoe regions. `pedestrianInstances(city.furniture.people)` separates walking and standing placements, applies individual body proportions and preserves each person's appearance seed.

`carGeometry("sedan" | "suv" | "taxi")` supplies the corresponding shell, windows, wheels and trim, including SUV rails and taxi signage. `carInstances(city.furniture.cars)` groups placements by body and converts their paint to linear RGB. `createCityCarSurface(type)` supplies a shaded geometry and caches each `material(packedSrgbPaint)` for that body. Its 512-texel-square UV atlas encodes rounded glass and rubber seals, door seams, mirrors, spokes, painted fascia, and HDR headlights, taillights and taxi signs. The roughness and metallic maps respond to native scene lights. Call `dispose()` on the surface to release its geometry, materials and textures. `createCity()` uses these surfaces for vehicles without a caller-supplied material.

writeThreeCamera exports a native perspective or orthographic camera hierarchy to Three.js ObjectLoader JSON. It preserves local transforms, view tiles, physical lens settings, metadata and layer masks. Plain Group and camera descendants are supported, and the optional identifier resolver can reuse imported asset UUIDs.

For a standalone 2D TextureNode, pass the result of `parseThreeTextureResources(input)` as the third argument to `parseThreeShaderNode`. Pass its returned `textures` and `uniforms` to the builder, and dispose the resources when the material is released. MeshBasicNodeMaterial imports resolve samplers by UUID using the same texture resolver as ordinary materials.

Three shader node JSON can be imported with `parseThreeShaderNode(input, builder)`. The result exposes the native expression, its initial uniform values and the mapping from authored uniform UUIDs to update names. `parseThreeMaterial` and `parseThreeObject` accept supported MeshBasicNodeMaterial color and opacity graphs. A shared uniform remains linked across materials within the same imported scene. [Loader module inventory and supported nodes](../../docs/guides/three-loader-modules.md)

### Detailed skyscrapers

`createSkyscraper({seed: 12, totalHeight: 60})` builds a native mesh with nine physical material zones. Its chamfered footprint, whole-floor tiers, setbacks and projecting piers determine the window runs. The base can have individual storefronts and awnings or a two-storey arcade with open arches. Air conditioners, cornices and crown finials are geometry. Call `building.dispose()` to release the generated mesh, geometry, textures and materials.

Pass one of the city generator's shape records as the building options and position the result at the corresponding lot center. `skyscraperGeometry(options)` from `@fourjs/geometry` exposes the triangles, draw groups and native `partId`, `roomCenter`, and `roomSize` attributes for custom shaders.

The standard façade uses a seed-selected stone palette, tiled masonry and native normal maps. Glazing defaults to averaged room colors. Pass `{ interiors: true }` as the second argument to see furnished flats and shops. Each pixel follows the camera ray through its pane to cupboards, curtains, sofas, stocked shelves, counters and shop displays. Register the node material pipeline for the active renderer (`registerNodeMaterialPipeline()` on WebGL2 or `registerWebgpuNodeMaterialPipeline()` on WebGPU). The close-up glass shader combines room emission, ambient and directional light, and a live scene reflection cube. It follows environment intensity and rotation, with roughness-selected reflection levels when the cube supplies GGX-prefiltered mips. World-space dirt follows the MaterialX streak and height falloff on the stone, plus broader grime on ledges. The stone samples its field at mesh vertices. Furnished panes use a 12 × 3 film chart per room, refreshed when the resolved tower transform changes. Set `weathering: false` to disable world-space grime. The `interiors: false` option keeps rooms dark, and `relief: false` removes the masonry normal map.

### Procedural trees

`createTree({seed: 87, levels: 4})` grows a native mesh with a flared trunk and tapered branches. It follows the r187 TreeGenerator's seeded growth, transport of the branch frame and indexed ring topology. Set per-level `children`, `branchAngle` and `gnarl` arrays to control density, branching angle and curvature. Branch tips are open. Foliage can be authored separately.

`treeGeometry(options)` from `@fourjs/geometry` returns positions, normals, indices and non-overlapping bark UV charts. `createTree(options, material)` uses a supplied material directly. Its default native StandardMaterial has roughness 0.95 and metalness zero. The generator bakes the three-octave MaterialX bark grain into a linear texture using interpolated local positions. Scale or tint the bark at creation with `createTree(options, undefined, {barkColor: 0xa07055, barkScale: [3, 0.7, 1.5], textureSize: 2048})`. A larger atlas retains more grain in close views. The atlas is fixed at build time and the physical surface responds to scene lighting.

Each build returns independent geometry. Dispose the mesh and geometry when finished. Disposing a generated bark material releases its texture. A supplied material can remain shared across trees.

`writeThreeObject(root)` exports static scene, group, bone, camera and mesh hierarchies for Three.js ObjectLoader. Authored pivots survive export, including on nodes with manually managed matrices. A reloaded scene can rotate and scale an object around its original pivot. Meshes retain their local matrices, layers, grouped material slots and shared geometry and material identities. The default material conversion covers basic color and standard metallic/roughness surfaces. For authored shader or texture state, pass a `material` writer with Three texture and image tables. Native components and render-only root settings are outside the Three document format. Skinned meshes retain skeleton resources, bone references and bind frames. Imported instance sets retain their live matrices, linear colors and shared material slots.

The Three scene writer emits light probes, ambient, hemisphere, point, spot, directional and rectangular area lighting. Native directional and spot emitters acquire a child target along local −Z. Imported Three targets retain their shared node identity. A native hemisphere light uses a grouping node and a positioned child emitter to preserve its world up direction and its descendants' transforms.

`writeThreeObject` exports LOD level thresholds and hysteresis with stable child references. The document captures the last view’s selected level. Pass `{ lodView: camera }` to preserve a particular camera’s selection. Frozen LODs also retain an authored initial level before their first update.

### MD2 characters

`loadMd2CharacterParts(manager, config, textureOptions)` loads a body, weapon models and sRGB skin maps. The config takes a base URL, body filename, skin filenames under `skins/`, and weapon pairs of model and skin filenames. Construct `Md2Character` or `Md2CharacterComplex` from these parts and add its `root` to the scene. Direct construction also accepts an existing decoded `Md2Asset` and native skin textures.

Choose a named sequence with `setAnimation`, select a weapon or skin by index, then call `update(deltaSeconds)`. Simple playback loops the named poses at 10 fps, including the return to the first pose. The complex controller reads movement, crouch, jump and attack controls, chooses named actions from its `animations` mapping, and blends them over `transitionFrames` simulation updates. Its `shareParts()` creates an independent pose using the same decoded models and textures. Dispose each instance first, then dispose the collection returned by the loader.

`MorphClipPlayback` plays one native animation clip at a time on a mesh's `MorphWeights` component. `MorphBlendPlayback` plays multiple frame ranges on the same component. Set an action's `weight`, `time`, `direction`, `duration` and `mirrored` properties to control its contribution before calling `update(deltaSeconds)`. Overlapping ranges write their common keys in declaration order.

`SsrGroundReflector` projects a reflected scene onto a horizontal ground mesh. Orient the plane's local +Z axis upward, call `capture(renderer, root, camera)` before drawing the main view, and control the reflected contribution with `maxDistance` (world Y), `opacity`, `distanceAttenuation` and `fresnel`. Its depth and color targets are owned by the receiver. The supplied mesh geometry stays caller-owned.

`bakeSvgFillTexture(document, entry, resolution = 256)` bakes an imported SVG gradient fill using a browser or worker 2D canvas. It returns an owned sRGB texture and a matrix mapping document-space XY into texture UVs. Linear fills use one row, radial fills use a square image, and sampler wrapping follows the authored spread method. Dispose the texture after use.

### Editable instance meshes

`createMeshesFromInstances(geometry, materials, matrices, count)` expands a packed column-major matrix array into individual mesh children. Supply the shared base geometry and either one material or an array of slots. The optional count selects the active prefix of a larger instance buffer. The new group starts at identity, so attach it beneath the original transform when replacing a placed batch. Each standard instance exposes editable position, quaternion and scale. Sheared poses retain their local matrix. Child meshes share geometry and materials with the caller.

### Flattening LDraw parts

`instantiateLdraw(mergeLdrawParts(asset))` creates a single-step model with separate batches for faces, ordinary lines and camera-dependent conditional edges. It combines matching resolved colors and finishes across submodels, bakes their world transforms and preserves the source assembly for editing. Dispose the instantiated scene when finished.

### Material mesh groups

Use `createMeshesFromMaterialGroups(geometry, materials)` to turn material slots into independently editable mesh children, ordered by slot. Each child owns its extracted geometry and shares the supplied material. The source geometry keeps its original groups and indices. Attach the returned group under the desired scene transform and dispose the extracted geometries when finished.

Use `createMultiMaterialObject(geometry, materials)` to layer the entire geometry once per material. Its children share the original geometry, so subsequent vertex edits affect every layer.

`createSvgSolidPaintMaterial(entry, "fill" | "stroke")` builds an owned, double-sided unlit material from SVG paint. It uses inherited fill or stroke opacity and the overall opacity with r187's material semantics. Missing fill defaults to black. An absent stroke, `none`, or a paint-server URL returns `undefined`. Gradient fills use `bakeSvgFillTexture()`. Dispose the returned material after use.

WebXR projection layers accept `multiview: true` to share opaque unlit geometry submissions across compatible eye layers on WebGL2. [Driver requirements and fallback behavior](../../docs/guides/three-camera-functions.md#webxr-projection-layer-multiview)

### Baking voxel surface lighting

Pass `shadowMaps` from `captureVoxelShadowMaps(renderer, draw)` in `@fourjs/render` to use the renderer’s last shadow draw for directional, point and spot lights. Unmapped lights use cone tracing.

Set `bounces` to cache additional diffuse reflections from nearby surfaces. The default zero retains direct lighting. Each bounce traces eight cones per diffuse surface voxel and builds a radiance mip chain. Set `directionalRadiance: true` to store six signed-axis radiance blocks at each coarse level. Where multiple surfaces share a voxel, the native bake consistently uses scene traversal order.

`createSceneVoxelVolume(scene, {resolution, bounds, layers, exclude, minOpacity, maxLights})` creates a CPU snapshot suitable for voxel cone tracing. It projects triangles onto their dominant axis at twice the voxel resolution and records directional surface coverage in RGB, with occupied volume fraction in alpha. The radiance chain stores premultiplied unlit color or standard-material emission, averaged at coarser levels. Base color and emissive maps sample CPU-readable RGBA8 texels at triangle centroids with the material's UV transforms and color space. The bake handles visible static unlit, lit and standard meshes. Closed outward-facing opaque meshes fill their enclosed subvoxels for occlusion. Emitted radiance comes from their surfaces. Transparent, cutout, double-sided and open meshes retain surface occupancy only. The first eight visible directional, point and spot lights inject diffuse radiance using voxel-cone visibility. Set `maxLights` to change the limit or zero for emission only. By default coarser radiance levels are isotropic.

`instantiateBvh(asset, { animateBonePositions, animateBoneRotations })` selects the local translation and quaternion tracks to build. Both default to true. Passing false for both creates the rig with an empty clip of the recorded duration.

COLLADA common-profile materials convert authored diffuse, emissive and specular colors to linear light. Technique extras can select double-sided surfaces, and texture extras carry per-axis repeat, offset and wrapping into the base map.
