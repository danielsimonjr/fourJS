# Three.js r187 object, physics, utility and WebXR add-ons

The four families contain 50 JavaScript modules. Each row names the upstream
files and limits the comparison to the stated operations. A public add-on
may use the same native path as another one. A helper shared by add-ons
receives no extra credit for being called by multiple loaders or renderers.

The [inventory test](../packages/fourjs/tests/r187-native-addons.test.mjs)
compares these tables against the r187 file list and checks the
local evidence links. The assertions live in the linked suites. Two shared
browser drivers, [scene checks](../tests/browser/fixtures/cube-background-check.ts)
and [readback checks](../tests/browser/fixtures/gpu-readback-check.ts), register
tests for Chromium and WebGPU. WebXR compositor checks run only on WebGL.

## Objects

All 15 files expose public objects. The [object guide](guides/three-object-addons.md)
links their fixtures. These checks compare output and transformations without
requiring the same material classes, shader language or render hooks.

| Upstream files                                   | Verified behavior and limits                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GaussianSplat.js                                 | Readback checks cover depth sorting and anisotropic falloff. [Scene rays](../packages/fourjs/tests/gaussian-scene-raycast.test.mjs) check oriented ellipsoids.                                                                                                                   |
| GroundedSkybox.js                                | [Ground projection](../packages/fourjs/tests/grounded-skybox.test.ts) compares geometry. Panorama loading is separate.                                                                                                                                                           |
| Lensflare.js, LensflareMesh.js                   | Scene checks exercise visibility behind occluders and viewport-relative ghost placement through the shared flare path.                                                                                                                                                           |
| MarchingCubes.js                                 | [Field tests](../packages/geometry/tests/marching-cubes.test.ts) cover extraction. Scene checks draw successive edits through the same mesh buffers.                                                                                                                             |
| Reflector.js, Refractor.js                       | Readback checks compare left/right ordering and near-plane clipping. Scene checks sample both projected surfaces against r187.                                                                                                                                                   |
| ReflectorForSSRPass.js                           | Scene checks compare horizontal ground height and Fresnel attenuation. The [receiver](../packages/fourjs/tests/ssr-ground-reflector.test.ts) covers that orientation only.                                                                                                       |
| ShadowMesh.js                                    | Readback checks project a point-light shadow and verify that overlapping faces darken once.                                                                                                                                                                                      |
| Sky.js, SkyMesh.js                               | Scene checks compare HDR samples and fractional sun-disc radiance while the [sky fixture](../tests/browser/fixtures/atmospheric-sky-page.ts) changes scattering, sun position, cloud coverage and time.                                                                          |
| Water.js, WaterMesh.js, Water2.js, Water2Mesh.js | [Water tests](../packages/fourjs/tests/water.test.ts) move the parent plane and check the reflected camera, absolute time, back-face refusal and recovery after failed draws. Scene checks compare animated reflection and refraction colors. The host supplies time in seconds. |

## Physics

These are public convenience wrappers. The [r187 Rapier wrapper](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/physics/RapierPhysics.js)
loads a CDN module, constructs a 3D world with gravity (0, −9.81, 0), uses a
timer capped at 1/30 second per tick and copies body poses into meshes or
instance matrices. In fourJS the application registers explicit bodies,
steps the pinned solver at a fixed interval and publishes poses to nodes.
There is no claim of equal trajectories under different clocks, automatic
instance-matrix synchronization or scene traversal of physics metadata.

| Upstream files   | Verified behavior and limits                                                                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RapierPhysics.js | [Live integration](../tests/integration/physics-rapier.test.ts) compares free fall to the substep formula, isolates an impulse on one of two 3D bodies and checks node pose and velocity every step. [Adapter tests](../packages/physics-rapier/tests/rapier3d-adapter.test.ts) check body lifecycle and quaternion transport. |
| AmmoPhysics.js   | No Ammo adapter. The compatibility `AmmoPhysics` runs on the Rapier adapter. The [shared tests](../tests/integration/physics-solvers.test.ts) verify registered solver behavior only.                                                                                                                                          |
| JoltPhysics.js   | No Jolt adapter. The compatibility `JoltPhysics` runs on the Rapier adapter. [Adapter compatibility](COMPATIBILITY.md) lists supported solvers.                                                                                                                                                                                |

Under §95 a new solver adapter requires an accepted design and its own
conformance evidence. The absence of Ammo and Jolt remains explicit.

## Utils

The utilities include independently callable operations and implementation
helpers. The rows identify where the native data model differs.

| Upstream files                              | Verified behavior and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BufferGeometryUtils.js                      | [Attribute transforms](../packages/geometry/tests/core-attribute-operations.test.ts), [interleaving](../packages/geometry/tests/interleave-attributes.test.ts), [deinterleaving](../packages/geometry/tests/deinterleave-geometry.test.mjs), [concatenation](../packages/geometry/tests/merge-attributes.test.mjs) and [group ordering](../packages/geometry/tests/merge-groups.test.ts) cover packed fields, normalized values and index remapping. Native mixed-width records use byte offsets and aligned strides. |
| CameraUtils.js                              | [Window camera](../packages/scene/tests/window-camera.test.ts) compares framing corners with r187.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ColorUtils.js                               | [Kelvin reference](../packages/math/tests/kelvin-reference.test.mjs) compares linear RGB at clamps and piecewise boundaries.                                                                                                                                                                                                                                                                                                                                                                                          |
| GaussianSplatUtils.js                       | Shared loader helpers. [Splat decoding](../packages/assets/tests/gaussian-splat.test.ts) checks covariance, with no equivalence claim for all spherical-harmonics packing helpers.                                                                                                                                                                                                                                                                                                                                    |
| GeometryCompressionUtils.js                 | [Normal encoding](../packages/geometry/tests/unsigned-normal.test.ts) compares unsigned normal storage.                                                                                                                                                                                                                                                                                                                                                                                                               |
| GeometryUtils.js                            | [Fractal lines](../packages/geometry/tests/fractal-lines.test.ts) check Hilbert coverage and Gosper step lengths using native indexed geometry.                                                                                                                                                                                                                                                                                                                                                                       |
| LDrawUtils.js                               | [LDraw merge](../packages/fourjs/tests/merge-ldraw.test.mjs) checks scene flattening.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| MeshletGeometryUtils.js                     | [Meshlet LODs](../packages/geometry/tests/meshlet-lods.test.ts) compare cluster construction.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| SceneOptimizer.js                           | Scene checks compare the optimized and restored pixels. Four rigid draws collapse to one and six grouped draws collapse to one.                                                                                                                                                                                                                                                                                                                                                                                       |
| SceneUtils.js                               | [Instance expansion](../packages/fourjs/tests/instance-mesh-group.test.mjs), [material groups](../packages/fourjs/tests/material-mesh-groups.test.mjs) and [sorting](../packages/geometry/tests/sort-instance-attributes.test.ts) cover the transformations of mesh data.                                                                                                                                                                                                                                             |
| ShadowMapViewer.js, ShadowMapViewerGPU.js   | Scene checks compare live atlas tiles, point faces and stale-map refusal. Spotlights compare occupancy masks because native linear depth differs from r187 perspective depth.                                                                                                                                                                                                                                                                                                                                         |
| SkeletonUtils.js                            | [Retarget](../packages/scene/tests/retarget.test.ts) and [baked animation](../packages/fourjs/tests/bake-retarget.test.ts) cover skeleton motion.                                                                                                                                                                                                                                                                                                                                                                     |
| SortUtils.js                                | [Radix sorting](../packages/core/tests/radix-sort.test.ts) checks stable ascending and descending keys.                                                                                                                                                                                                                                                                                                                                                                                                               |
| UVsDebug.js                                 | [UV layout](../packages/geometry/tests/uv-layout.test.ts) emits SVG. Canvas text and pixel appearance are outside the comparison.                                                                                                                                                                                                                                                                                                                                                                                     |
| WebGLTextureUtils.js, WebGPUTextureUtils.js | [Export tests](../packages/fourjs/tests/usdz-textures.test.ts) exercise an injected decompressor. Renderer-specific construction of a decompression pass remains outside that contract.                                                                                                                                                                                                                                                                                                                               |
| WorkerPool.js                               | [Worker creation](../packages/core/tests/worker-creator-reference.test.mjs) compares the factory contract.                                                                                                                                                                                                                                                                                                                                                                                                            |
| unwrapUVs.js                                | [UV unwrapping](../packages/fourjs/tests/unwrap-mesh-uvs.test.ts) verifies the native mesh adapter.                                                                                                                                                                                                                                                                                                                                                                                                                   |

## WebXR

The application obtains the session and negotiates features. Native tests
exercise [simulated sessions](../packages/fourjs/tests/webxr.test.ts),
[depth fallback](../packages/fourjs/tests/webxr-depth.test.ts) and
[multiview](../packages/fourjs/tests/webxr-multiview.test.mjs). Readback
checks compare per-eye framebuffer colors, depth array slices, shape layers
and media. A session that explicitly omits depth sensing yields two empty
depth views even when the caller requests depth. These checks do not
establish headset support. Device and driver observations stay in
[#1414](https://github.com/danielsimonjr/fourJS/issues/1414).

| Upstream files                                                     | Verified behavior and limits                                                                                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ARButton.js, VRButton.js, XRButton.js                              | Host UI and session acquisition are outside the native presentation API. Simulated sessions check setup, end and cleanup.                                              |
| OculusHandModel.js, OculusHandPointerModel.js                      | Hand joints, pinch hysteresis and action-frame picking are covered. Oculus-specific assets and pointer visuals remain outside scope.                                   |
| Text2D.js                                                          | [Text nodes](../packages/fourjs/tests/text-node.test.ts) provide scene text. There is no XR-specific canvas-label comparison.                                          |
| WebGLXRFallback.js                                                 | The upstream helper switches renderers. Native presentation accepts an existing WebGL renderer. Projection-to-base-layer fallback stays on that renderer.              |
| XRControllerModelFactory.js                                        | Controller connection, grip and ray tracking are covered. Profile downloads and model animation are outside the input contract.                                        |
| XREstimatedLight.js                                                | No environmental light estimation comparison.                                                                                                                          |
| XRHandModelFactory.js, XRHandMeshModel.js, XRHandPrimitiveModel.js | The factory and its mesh and primitive helpers build visuals. Native input supplies 25 joint poses and radii and invalidates lost poses. Applications supply geometry. |
| XRPlanes.js                                                        | Surface hits and anchors have lifecycle tests. They do not establish detected-plane mesh support.                                                                      |

The compatibility factories accept application-supplied GLB assets. A hand
factory loads `left.glb` or `right.glb` from its configured directory.
It matches nodes in the loaded scene to tracked joints by name. A controller
factory requests `<profile>/<handedness>.glb` from its configured directory.

Register `GLTFGaussianSplatLoaderExtension` with the compatibility
`GLTFLoader` to load ellipse splats from glTF. The loader supports uncompressed
`KHR_gaussian_splatting` primitives.
