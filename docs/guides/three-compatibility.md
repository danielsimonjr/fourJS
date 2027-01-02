# Moving a Three.js r187 application to fourJS

The opt-in adapters run supported scene code on fourJS. Start with one scene and its dependencies. The [JavaScript fixture](../../packages/fourjs/tests/fixtures/migrating-scene.mjs) and [TypeScript fixture](../../tests/fixtures/compat-client.mts) show unchanged application source running and compiling on fourJS through the aliases.

## Route imports

Check for `./compat/aliases` in your version’s export map first. The published
`@danielsimonjr/fourjs@0.1.0` lacks this entry point. To try the adapters now,
[build the workspace](../../README.md#run-the-workspace-example) and use the
workspace spelling below.

For a package that exports `./compat/aliases`, configure Vite with the published name.

```js
import { defineConfig } from "vite";
import { threeViteAliases } from "@danielsimonjr/fourjs/compat/aliases";

export default defineConfig({
  resolve: { alias: threeViteAliases() },
});
```

Inside the monorepo use `fourJS/compat/aliases` and call `threeViteAliases("fourJS")` after a workspace build. The helper uses exact matches. Unsupported imports keep their normal resolution. fourJS does not install Three.js, so they fail unless your application depends on it. Remove that dependency to catch accidental fallbacks. Avoid passing instances between the two engines.

Other resolvers can use `threeAliases()`. It returns package specifiers, which must be resolved to URLs before use in a browser import map. For TypeScript, point each exact `paths` key at the corresponding declaration in the package export map. The [consumer test](../../packages/fourjs/tests/compat-types.test.mjs) builds that mapping and checks for unintended Three.js declarations.

| Application import                                    | Umbrella package subpath                                 |
| ----------------------------------------------------- | -------------------------------------------------------- |
| `three`                                               | `./compat/three`                                         |
| `three/webgpu`                                        | `./compat/webgpu`                                        |
| `three/tsl`                                           | `./compat/tsl`                                           |
| `three/addons/controls/OrbitControls.js`              | `./compat/addons/controls/OrbitControls.js`              |
| `three/addons/controls/MapControls.js`                | `./compat/addons/controls/MapControls.js`                |
| `three/addons/controls/TransformControls.js`          | `./compat/addons/controls/TransformControls.js`          |
| `three/addons/loaders/GLTFLoader.js`                  | `./compat/addons/loaders/GLTFLoader.js`                  |
| `three/addons/exporters/GLTFExporter.js`              | `./compat/addons/exporters/GLTFExporter.js`              |
| `three/addons/loaders/PLYLoader.js`                   | `./compat/addons/loaders/PLYLoader.js`                   |
| `three/addons/loaders/STLLoader.js`                   | `./compat/addons/loaders/STLLoader.js`                   |
| `three/addons/loaders/XYZLoader.js`                   | `./compat/addons/loaders/XYZLoader.js`                   |
| `three/addons/math/ImprovedNoise.js`                  | `./compat/addons/math/ImprovedNoise.js`                  |
| `three/addons/math/SimplexNoise.js`                   | `./compat/addons/math/SimplexNoise.js`                   |
| `three/addons/textures/FlakesTexture.js`              | `./compat/addons/textures/FlakesTexture.js`              |
| `three/addons/lights/LightProbeGenerator.js`          | `./compat/addons/lights/LightProbeGenerator.js`          |
| `three/addons/csm/CSMFrustum.js`                      | `./compat/addons/csm/CSMFrustum.js`                      |
| `three/addons/csm/CSM.js`                             | `./compat/addons/csm/CSM.js`                             |
| `three/addons/csm/CSMHelper.js`                       | `./compat/addons/csm/CSMHelper.js`                       |
| `three/addons/misc/ConvexObjectBreaker.js`            | `./compat/addons/misc/ConvexObjectBreaker.js`            |
| `three/addons/utils/GeometryCompressionUtils.js`      | `./compat/addons/utils/GeometryCompressionUtils.js`      |
| `three/addons/utils/MeshletGeometryUtils.js`          | `./compat/addons/utils/MeshletGeometryUtils.js`          |
| `three/addons/utils/UVsDebug.js`                      | `./compat/addons/utils/UVsDebug.js`                      |
| `three/addons/transpiler/AST.js`                      | `./compat/addons/transpiler/AST.js`                      |
| `three/addons/transpiler/GLSLDecoder.js`              | `./compat/addons/transpiler/GLSLDecoder.js`              |
| `three/addons/transpiler/Linker.js`                   | `./compat/addons/transpiler/Linker.js`                   |
| `three/addons/transpiler/ShaderToyDecoder.js`         | `./compat/addons/transpiler/ShaderToyDecoder.js`         |
| `three/addons/transpiler/TSLEncoder.js`               | `./compat/addons/transpiler/TSLEncoder.js`               |
| `three/addons/transpiler/Transpiler.js`               | `./compat/addons/transpiler/Transpiler.js`               |
| `three/addons/transpiler/TranspilerUtils.js`          | `./compat/addons/transpiler/TranspilerUtils.js`          |
| `three/addons/transpiler/WGSLEncoder.js`              | `./compat/addons/transpiler/WGSLEncoder.js`              |
| `three/addons/loaders/TTFLoader.js`                   | `./compat/addons/loaders/TTFLoader.js`                   |
| `three/addons/objects/GaussianSplat.js`               | `./compat/addons/objects/GaussianSplat.js`               |
| `three/addons/utils/GaussianSplatUtils.js`            | `./compat/addons/utils/GaussianSplatUtils.js`            |
| `three/addons/renderers/Projector.js`                 | `./compat/addons/renderers/Projector.js`                 |
| `three/addons/renderers/SVGRenderer.js`               | `./compat/addons/renderers/SVGRenderer.js`               |
| `three/addons/webxr/VRButton.js`                      | `./compat/addons/webxr/VRButton.js`                      |
| `three/addons/webxr/ARButton.js`                      | `./compat/addons/webxr/ARButton.js`                      |
| `three/addons/webxr/XRButton.js`                      | `./compat/addons/webxr/XRButton.js`                      |
| `three/addons/webxr/Text2D.js`                        | `./compat/addons/webxr/Text2D.js`                        |
| `three/addons/csm/CSMShader.js`                       | `./compat/addons/csm/CSMShader.js`                       |
| `three/addons/shaders/ToonShader.js`                  | `./compat/addons/shaders/ToonShader.js`                  |
| `three/addons/shaders/SubsurfaceScatteringShader.js`  | `./compat/addons/shaders/SubsurfaceScatteringShader.js`  |
| `three/addons/shaders/VolumeShader.js`                | `./compat/addons/shaders/VolumeShader.js`                |
| `three/addons/shaders/WaterRefractionShader.js`       | `./compat/addons/shaders/WaterRefractionShader.js`       |
| `three/addons/shaders/BokehShader2.js`                | `./compat/addons/shaders/BokehShader2.js`                |
| `three/addons/shaders/DepthLimitedBlurShader.js`      | `./compat/addons/shaders/DepthLimitedBlurShader.js`      |
| `three/addons/shaders/GTAOShader.js`                  | `./compat/addons/shaders/GTAOShader.js`                  |
| `three/addons/shaders/PoissonDenoiseShader.js`        | `./compat/addons/shaders/PoissonDenoiseShader.js`        |
| `three/addons/shaders/SMAAShader.js`                  | `./compat/addons/shaders/SMAAShader.js`                  |
| `three/addons/shaders/SSAOShader.js`                  | `./compat/addons/shaders/SSAOShader.js`                  |
| `three/addons/shaders/SSRShader.js`                   | `./compat/addons/shaders/SSRShader.js`                   |
| `three/addons/postprocessing/ShaderPass.js`           | `./compat/addons/postprocessing/ShaderPass.js`           |
| `three/addons/shaders/ACESFilmicToneMappingShader.js` | `./compat/addons/shaders/ACESFilmicToneMappingShader.js` |
| `three/addons/shaders/BasicShader.js`                 | `./compat/addons/shaders/BasicShader.js`                 |
| `three/addons/shaders/BleachBypassShader.js`          | `./compat/addons/shaders/BleachBypassShader.js`          |
| `three/addons/shaders/BlendShader.js`                 | `./compat/addons/shaders/BlendShader.js`                 |
| `three/addons/shaders/BrightnessContrastShader.js`    | `./compat/addons/shaders/BrightnessContrastShader.js`    |
| `three/addons/shaders/ColorCorrectionShader.js`       | `./compat/addons/shaders/ColorCorrectionShader.js`       |
| `three/addons/shaders/ColorifyShader.js`              | `./compat/addons/shaders/ColorifyShader.js`              |
| `three/addons/shaders/ConvolutionShader.js`           | `./compat/addons/shaders/ConvolutionShader.js`           |
| `three/addons/shaders/CopyShader.js`                  | `./compat/addons/shaders/CopyShader.js`                  |
| `three/addons/shaders/DOFMipMapShader.js`             | `./compat/addons/shaders/DOFMipMapShader.js`             |
| `three/addons/shaders/ExposureShader.js`              | `./compat/addons/shaders/ExposureShader.js`              |
| `three/addons/shaders/FXAAShader.js`                  | `./compat/addons/shaders/FXAAShader.js`                  |
| `three/addons/shaders/FocusShader.js`                 | `./compat/addons/shaders/FocusShader.js`                 |
| `three/addons/shaders/FreiChenShader.js`              | `./compat/addons/shaders/FreiChenShader.js`              |
| `three/addons/shaders/GammaCorrectionShader.js`       | `./compat/addons/shaders/GammaCorrectionShader.js`       |
| `three/addons/shaders/HorizontalBlurShader.js`        | `./compat/addons/shaders/HorizontalBlurShader.js`        |
| `three/addons/shaders/HorizontalTiltShiftShader.js`   | `./compat/addons/shaders/HorizontalTiltShiftShader.js`   |
| `three/addons/shaders/HueSaturationShader.js`         | `./compat/addons/shaders/HueSaturationShader.js`         |
| `three/addons/shaders/KaleidoShader.js`               | `./compat/addons/shaders/KaleidoShader.js`               |
| `three/addons/shaders/LuminosityHighPassShader.js`    | `./compat/addons/shaders/LuminosityHighPassShader.js`    |
| `three/addons/shaders/LuminosityShader.js`            | `./compat/addons/shaders/LuminosityShader.js`            |
| `three/addons/shaders/MirrorShader.js`                | `./compat/addons/shaders/MirrorShader.js`                |
| `three/addons/shaders/NormalMapShader.js`             | `./compat/addons/shaders/NormalMapShader.js`             |
| `three/addons/shaders/OutputShader.js`                | `./compat/addons/shaders/OutputShader.js`                |
| `three/addons/shaders/RGBShiftShader.js`              | `./compat/addons/shaders/RGBShiftShader.js`              |
| `three/addons/shaders/SepiaShader.js`                 | `./compat/addons/shaders/SepiaShader.js`                 |
| `three/addons/shaders/SobelOperatorShader.js`         | `./compat/addons/shaders/SobelOperatorShader.js`         |
| `three/addons/shaders/TechnicolorShader.js`           | `./compat/addons/shaders/TechnicolorShader.js`           |
| `three/addons/shaders/TriangleBlurShader.js`          | `./compat/addons/shaders/TriangleBlurShader.js`          |
| `three/addons/shaders/UnpackDepthRGBAShader.js`       | `./compat/addons/shaders/UnpackDepthRGBAShader.js`       |
| `three/addons/shaders/VerticalBlurShader.js`          | `./compat/addons/shaders/VerticalBlurShader.js`          |
| `three/addons/shaders/VerticalTiltShiftShader.js`     | `./compat/addons/shaders/VerticalTiltShiftShader.js`     |
| `three/addons/shaders/VignetteShader.js`              | `./compat/addons/shaders/VignetteShader.js`              |

On 2026-12-31 the runtime name inventory found 352 of 443 exports on `three`, 355 of 637 on `three/webgpu` and 100 of 819 on `three/tsl`. The 82 listed add-on modules expose their recorded named exports with zero missing names or type differences. The 211 shared constants and constant groups describe the targeted revision. For example, `REVISION` identifies the compatibility target, independent of the fourJS package version. The [inventory command](../R187-METHOD-REVIEW.md#import-coverage) lists the missing names.

## Draw a scene

```js
import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";

const renderer = new WebGLRenderer();
renderer.setSize(640, 480);
document.body.append(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(60, 640 / 480, 0.1, 30);
camera.position.z = 3;
const geometry = new BoxGeometry();
const material = new MeshBasicMaterial({ color: 0x4080c0 });
const cube = new Mesh(geometry, material);
scene.add(cube);
renderer.setAnimationLoop((time) => {
  cube.rotation.y = time / 1000;
  renderer.render(scene, camera);
});
```

On teardown call `renderer.setAnimationLoop(null)`, dispose the geometry and material after their last use, then dispose the renderer. Cloned meshes can share resources. Dispose controls to release their DOM listeners.

For WebGPU import `WebGPURenderer` from `three/webgpu` and await `renderer.init()` before the first synchronous render, or use `renderAsync`. Calling `await renderer.setAnimationLoop(callback)` also initializes the WebGPU adapter. `getAnimationLoop()` returns its current callback or `null`. WebGL requires a WebGL 2 context. Canvas output uses sRGB by default. Offscreen render targets stay linear. Canvas tests use Chromium software adapters. Hardware presentation and XR session behavior still require [device evidence](../R187-PARITY-STATUS.md#physical-device-evidence).

## Edit and exchange a model

See the [typed client](../../tests/fixtures/compat-addons.mts) for an example using only the aliases above. Pass a `LoadingManager` to a `GLTFLoader` or `FileLoader` to share URL rewriting, progress, cancellation and completion callbacks. `DefaultLoadingManager` handles callers without a manager. Set the resource path for a model with external buffers or textures. Loading an untrusted model can request external URLs. Use a URL modifier that restricts requests to the resources the application has approved.

```js
const model = await new GLTFLoader(manager).loadAsync("lantern.glb");
scene.add(model.scene);
const transform = new TransformControls(camera, renderer.domElement);
scene.add(transform.getHelper());
transform.attach(model.scene);
transform.setTranslationSnap(0.25);
transform.addEventListener("dragging-changed", (event) => {
  orbit.enabled = !event.value;
});

const bytes = await new GLTFExporter().parseAsync(model.scene, {
  binary: true,
  animations: model.animations,
});
```

- Use `MapControls` to pan with the primary mouse button and rotate with the secondary button. `TransformControls` uses fourJS handles and picking. Reset cancels an active drag. Export the model subtree or hide the helper to keep its handles out of the model. Detach before removing the selected object and dispose controls when closing the view.
- The glTF adapter imports triangle meshes, supported PBR and unlit surfaces, cameras, punctual lights and linear or stepped transform animation. Call `model.dispose()` when finished with its resources. Supply a texture decoder if browser image decoding is unavailable. For skins, morph targets, cubic tracks and non-triangle primitives, use the native glTF APIs in [fourJS](../../packages/fourjs/README.md).
- The exporter emits GLB when `binary` is true and a JSON object with an embedded buffer otherwise. It groups loose objects in a scene and omits invisible subtrees by default. Supply complete position, scale and quaternion tracks in `animations`. A custom plugin can edit nodes, meshes, materials and document metadata. Low-level writer internals and third-party decoder interfaces differ from the reference. The native texture hook returns RGBA8 bytes. The exporter snapshots target directions on spot and directional lights. Independently animated targets require additional rotation keys.

## Build a profile and sweep it along a path

Use planar curves for outlines and holes. Use spatial curves for tubes and extrusion paths. The constructor retains the serialized path in its parameters for export.

```ts
import { ExtrudeGeometry, LineCurve3, Path, Shape, Vector3 } from "three";

const panel = new Shape()
  .moveTo(0, 0)
  .lineTo(4, 0)
  .lineTo(4, 4)
  .lineTo(0, 4)
  .closePath();
panel.holes.push(new Path().absarc(2, 2, 1, 0, 2 * Math.PI));
const rail = new LineCurve3(new Vector3(), new Vector3(0, 0, 3));
const geometry = new ExtrudeGeometry(panel, { extrudePath: rail, steps: 3 });
```

Call `updateArcLengths()` on the enclosing path after changing control points in place. `ShapePath.toShapes()` uses native fourJS fill rules. It preserves the controls of nested contours. Contours that intersect are split into polygonal boundaries. Call `ShapeUtils.triangulateShape` with simple rings. It removes repeated closing points before indexing, and the triangulator may choose a different diagonal than another implementation.

## Use browser images and audio

```ts
import { Audio, AudioListener, AudioLoader, TextureLoader } from "three";

const map = new TextureLoader().load("surface.png");
const listener = new AudioListener();
camera.add(listener);
const sound = new Audio(listener);
sound.setBuffer(await new AudioLoader().loadAsync("cue.wav"));
// In a user-initiated event handler, resume your audio context and call sound.play().
```

- `TextureLoader.load` returns the texture immediately. Wait for `loadAsync` to inspect its pixels. The native image probe recognizes PNG, JPEG, WebP and AVIF. Browser decoding and readable canvas pixels are required. Host images have a 64 MiB decoded byte limit. Call `close()` on a loaded bitmap after the final upload.
- Mark a `CanvasTexture` with `needsUpdate` after drawing. The renderer refreshes a visible `VideoTexture` before each draw. `VideoFrameTexture.setFrame` snapshots the frame, so the caller can close it immediately. Store the video separately. Dynamic sources serialize with an empty URL.
- `PositionalAudio` uses modern Web Audio position and orientation parameters. Update world matrices after moving a source or listener. An application can supply a context with `AudioContext.setContext` and retains responsibility for resuming and closing it. Dispose analysers, sounds and listeners when finished. Clones share decoded audio buffers. Playback, filters and media elements belong to the original instance.
- Use `Timer.update(timestamp)` with frame timestamps in milliseconds and read deltas in seconds. Connect the timer to a document to exclude hidden time. Backward samples are clamped. The compatibility module also supplies the legacy `Clock` class.
- `Cache` is disabled by default. Enabling it lets `FileLoader` reuse successful default-policy requests without custom headers or explicit credential inclusion. Decoded representations have separate entries. Use `Cache.remove` or `Cache.clear` to release references. Cache eviction does not dispose application objects.

## Check the application contract

- **Scenes** support live transforms, parenting, groups, perspective and orthographic cameras, lights, per-light shadow settings, solid backgrounds, fog, mesh picking and orbit controls. Recompute projection matrices after editing lens settings. To render shadows, set `renderer.shadowMap.enabled = true`, set `castShadow` on a light and a mesh, and set `receiveShadow` on a lit surface.
- **Shadows** support the native nine-tap PCF filter with either `PCFShadowMap` or `PCFSoftShadowMap`. The adapters reject Basic and VSM modes. With `renderer.shadowMap.autoUpdate = false`, set `renderer.shadowMap.needsUpdate = true` to refresh the atlas. A new allocation or changed projection can still trigger an update.
- **Geometry** supports editable buffer attributes and common solids, paths, shapes and extrusions. Mark modified streams with `needsUpdate`. Validate custom attribute layouts and geometry extensions explicitly.
- **Buffer data** accepts typed integer, binary16 and float32 attributes. Use `DataUtils.toHalfFloat` to pack constructor words for `Float16BufferAttribute`. Its component setters accept unpacked values. Use `.native` on clamped attributes to share the same bytes with native geometry. Named per-instance streams have a 64 MiB expansion limit. This adapter does not add instanced draw calls.
- **Materials** include unlit, standard and physical views. Standard and physical materials apply live base-map UV transforms. Basic materials use the original UV coordinates. A render target's color texture can supply the map and follows resizes. Render target pixels cannot be embedded in scene JSON. The WebGPU entry also accepts typed color and opacity expressions on `MeshBasicNodeMaterial`. A constant or class name alone does not establish support for every renderer state.
- **Scene JSON** preserves UUID references to shared geometry, materials, shapes, embedded unsigned-byte textures and transform clips in the supported subset. The adapter expects one material per mesh and a base map on the primary UV channel. External image URLs, cube and floating-point image records, additional maps, skeletal rigs and instancing require separate handling.
- **Animation** supports packed position, scale, quaternion and scalar transform tracks. Actions bind to the root, a name or a UUID. Scalar and vector tracks accept discrete, linear, smooth and Bézier interpolation. Pass paired `inTangents` and `outTangents` arrays of absolute time and value coordinates after `InterpolateBezier`. Quaternion tracks use discrete or linear interpolation. Use `AnimationUtils.subclip` for a half-open frame range or `makeClipAdditive` to convert a clip relative to a sampled pose.
- **Shaders** support deferred numeric expressions and selected typed operations. [RFC 0012](../rfcs/0012-shader-source-compatibility.md) excludes arbitrary GLSL and WGSL input. No runtime compilation of supplied shader strings or source patches is provided. `ShaderPass` accepts only the typed screen shaders in the table above. `ACESFilmicToneMappingShader` writes sRGB, unlike r187, which writes linear values. Do not put `GammaCorrectionShader` or `OutputShader` after it, because the frame is then encoded twice.

Use [the method review](../R187-METHOD-REVIEW.md) to find native comparisons. Those comparisons include internal renderer behavior, constructor slots and empty base methods. Some have no public adapter. The aliases do not provide a universal substitute for every r187 package, add-on or private module.
