# Three.js r187 camera family ledger

The census covers 25 methods on six camera-family prototypes. Inherited scene-node operations are counted where they originate. Native cameras look along local negative Z. fourJS projection updates accept negative-one-to-one, zero-to-one and reversed zero-to-one depth ranges.

## Camera (5)

| Reference method                     | Native counterpart                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| copy, clone                          | copyCamera(source, destination) or copyCamera(source) for detached perspective and orthographic cameras              |
| getWorldDirection                    | Node.getWorldDirection                                                                                               |
| updateMatrixWorld, updateWorldMatrix | Camera.updateViewMatrix resolves the ancestor pose and updates the inverse. resolveWorldTransforms updates a subtree |

Imported Three and glTF cameras set `ignoreViewScale`. Their view uses signed world-matrix decomposition, including a rotated camera beneath a nonuniformly scaled or reflected parent. Native cameras with scale inheritance enabled use the full world transform. [Perspective and orthographic comparisons](../../packages/scene/tests/camera-family-ledger.test.mjs)

copyCamera preserves lens settings, the current matrices (including custom projections), local transforms, masks and independent camera metadata. It copies one camera. The facade’s scene serialization and instantiation APIs handle camera hierarchies and registered components.

## PerspectiveCamera (12)

| Reference method               | Native counterpart                                                  |
| ------------------------------ | ------------------------------------------------------------------- |
| copy                           | copyCamera                                                          |
| setFocalLength, getFocalLength | Same-name millimeter lens operations                                |
| getEffectiveFOV                | Same-name operation in radians                                      |
| getFilmWidth, getFilmHeight    | Same-name millimeter film dimensions                                |
| getViewBounds, getViewSize     | getCameraViewBounds and getCameraViewSize on the current projection |
| setViewOffset, clearViewOffset | Same-name tile and full-image operations                            |
| updateProjectionMatrix         | Same-name operation with renderer depth range                       |
| toJSON                         | writeThreeCamera emits ObjectLoader JSON; parseThreeObject reads it |

## OrthographicCamera (5)

| Reference method               | Native counterpart                                                  |
| ------------------------------ | ------------------------------------------------------------------- |
| copy                           | copyCamera                                                          |
| setViewOffset, clearViewOffset | Same-name tile and full-image operations                            |
| updateProjectionMatrix         | Same-name operation with renderer depth range                       |
| toJSON                         | writeThreeCamera emits ObjectLoader JSON; parseThreeObject reads it |

## StereoCamera (1)

| Reference method | Native counterpart                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------- |
| update           | StereoCamera.update positions the eyes using source focus or an explicit convergence override |

Set aspect to one for the r187 full-aspect eye projection. The native default is one half for equal side-by-side viewports. Set leftLayers and rightLayers to enable stereo-only objects. Without overrides the eyes inherit the source mask. Film shifts and image tiles are preserved in each native eye.

## CubeCamera (2)

| Reference method       | Native counterpart                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| updateCoordinateSystem | Six fixed face orientations in the native cube convention, with each face projection selected for the capture backend  |
| update                 | CubeCamera.update(renderer, root) captures six viewports into an owned linear cube texture and resolves asynchronously |

## ArrayCamera (0)

The reference class stores a list of subcameras and per-camera culling configuration. Native renderers accept a list of Viewport objects with a camera and pixel or normalized rectangle per entry. Each viewport uses its own culling frustum by default. To select r187 ArrayCamera’s shared-frustum behavior, update a FrustumArray from all eyes and assign it to each viewport’s cullingFrustum. These APIs cover multi-camera output. There is no hardware multiview toggle on the native viewport list.

[Perspective, orthographic, copy and stereo oracles](../../packages/scene/tests/camera-family-ledger.test.mjs) · [Native camera projections](../../packages/scene/tests/camera.test.ts) · [Serialized camera optics](../../packages/fourjs/tests/three-object-optics.test.ts) · [Scene round trips](../../packages/fourjs/tests/scene-serializers.test.ts) · [Cube capture](../../tests/browser/fixtures/cube-camera-page.ts) · [Stereo viewport readback](../../tests/browser/fixtures/stereo-camera-page.ts)

writeThreeCamera writes finite camera lenses, local transforms, independent metadata, layer masks, disabled tiles and nested cameras or plain groups. A caller can provide original asset UUIDs. Native scene serialization also preserves infinite clipping and focus. [ObjectLoader round-trip tests](../../packages/fourjs/tests/three-camera-writing.test.mjs)

CubeCamera.activeMipmapLevel captures directly into an independently retained mip level. Rig layer masks apply to every face. Both backend readback fixtures verify that the base stays fixed while the selected mip changes with the visibility mask.

### CameraHelper

`CameraHelper(camera)` draws 25 line segments and follows the camera’s world transform. After changing the lens, refresh the camera projection and call `helper.update()`. Use `helper.setColors(frustum, cone, up, target, cross)` with linear RGB triples to distinguish the guide components. Supply a finite second argument to bound an infinite far plane. The existing `CameraFrustumGeometry` remains available for a compact 15-line guide. [Transformed camera and color comparisons](../../packages/fourjs/tests/camera-helper.test.mjs)

### Rebuilding lenses across backends

An explicit projection depth range persists across subsequent lens edits, tiled projection updates and inverse rebuilds. Stereo eyes and planar capture cameras inherit the source range unless the caller supplies one. A capture targeting a different range preserves the source camera’s authored projection convention. [Camera comparisons](../../packages/scene/tests/camera-family-ledger.test.mjs)

To switch between r187’s shared and per-eye frustum decisions, set `view.cullingFrustum` to the current camera union or remove the override. Eye-specific layer masks still apply. The native GPU fixture submits an edge object to one or both eyes depending on this setting and compares the resulting pixels. [r187 draw-list comparison](../../packages/render/tests/array-camera-culling.test.mjs) · [Stereo pixel and draw counts](../../tests/browser/fixtures/stereo-camera-page.ts)

### WebXR projection-layer multiview

On WebGL2, pass `projectionLayer: { multiview: true }` to `startWebXRPresentation` to request a texture-array projection layer. When the driver exposes `OVR_multiview2` with at least two views, compatible opaque unlit meshes share one draw across the two eyes. The shader selects the eye projection with `gl_ViewID_OVR`. Both eyes must share color and depth arrays, consecutive ascending layers, the viewport rectangle, clear color, layer mask and winding. The shared draw uses the union of the eye frusta.

Other configurations use the ordinary per-eye draw path, including reversed layer order, transparent or lit meshes, animation through morph streams, per-eye LOD, batching, fog and texture backgrounds. Ordinary side-by-side camera viewports continue to render per view. The pinned r187 XRManager also selects multiview through the WebGL extension and disables it for WebGPU. The Chromium 156 ANGLE SwiftShader Vulkan driver reported four supported views. The native path uses two. A simulated XR session verified distinct eye pixels and halved geometry submissions on this driver. Physical headset performance remains unmeasured. [Native compositor fixture](../../tests/browser/fixtures/webxr-page.ts)
