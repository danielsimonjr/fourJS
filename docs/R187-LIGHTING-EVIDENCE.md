# Lighting, shadow and helper coverage in r187

This review follows the `three@0.187.0` source tree. The [inventory test](../packages/fourjs/tests/r187-lighting-inventory.test.mjs) compares the filenames below with the r187 file list of all five directories. Each entry names the observable behavior under test or a boundary of the native API. A filename match alone establishes no rendering parity.

## Core lights

The [light guide](guides/three-light-functions.md) details units and backend behavior for [#1552](https://github.com/danielsimonjr/fourJS/issues/1552).

### src/lights

- `Light.js`, `AmbientLight.js`, `HemisphereLight.js` — [collection](../packages/render/tests/lights.test.ts) handles additive ambient and sky/ground terms. [Imported objects](../packages/fourjs/tests/three-object-optics.test.ts) retain authored optics. Light is shared state, with native Lambert units for irradiance.
- `DirectionalLight.js`, `DirectionalLightShadow.js` — [atlas tests](../packages/render/tests/shadow-atlas.test.ts) exercise bounds, camera fitting and texel stability. Directional targets and projection overrides feed the native atlas.
- `PointLight.js`, `SpotLight.js` — [power conversion](../packages/scene/tests/light-power.test.ts) and [authored attenuation](../packages/render/tests/light-mapper.test.ts) cover the inverse-power clamp, smooth falloff and zero contribution at and beyond range for both emitters. Omitting decay selects the native falloff curve.
- `PointLightShadow.js`, `SpotLightShadow.js` — [shadow views](../packages/render/tests/shadow-view.test.mjs) expose six face viewports and compare spot frustum classification. The native atlas uses square tiles even with a rectangular spot lens.
- `LightShadow.js` — [refresh tests](../packages/render/tests/shadow-refresh.test.ts) exercise tile reuse. Atlas ownership and filtering are shared. Independent per-light filter selection and material-node bias overrides remain outside this comparison.
- `RectAreaLight.js` — [dimensions and state](../packages/scene/tests/rect-area-light.test.ts) and [finite-area readbacks](../tests/browser/fixtures/gpu-readback-check.ts) cover one-sided emission, orientation, area and material response.
- `LightProbe.js` — [SH readbacks](../tests/browser/fixtures/sh-light-check.ts) test direction-dependent diffuse response. See also the cube coefficient comparison below.
- `webgpu/IESSpotLight.js`, `webgpu/ProjectorLight.js` — [projector comparisons](../tests/browser/fixtures/cube-background-check.ts) compare IES profiles, RGB cookies and rectangular footprints across lens aspects on both backends.

## Cascaded shadows

[Issue #1558](https://github.com/danielsimonjr/fourJS/issues/1558) covers native atlas fitting and receiver output.

### examples/jsm/csm

- `CSM.js`, `CSMFrustum.js` — [split comparisons](../packages/render/tests/sun-cascades.test.mjs) recompute uniform, logarithmic and practical depths against r187 as near, far and the effective shadow range change. [Fit tests](../packages/render/tests/shadow-atlas.test.ts) check containment and sub-texel motion.
- `CSMHelper.js` — [helper comparisons](../packages/fourjs/tests/cascade-shadow-helper.test.mjs) compare frusta and split centers. Shadow boxes follow the native atlas matrices, so their extents can differ from r187.
- `CSMShader.js`, `CSMShadowNode.js` — the former patches upstream shader chunks. Native receivers use the renderer's atlas directly. [Transition readbacks](../tests/browser/fixtures/cube-background-check.ts) check custom split midpoints, hard graph visibility against r187 and the solar fade bands. This covers receiver behavior without promising shader injection compatibility.

## Addon helpers

[Issue #1563](https://github.com/danielsimonjr/fourJS/issues/1563) covers transformed geometry, visibility, material state and picking. Native guides can emit line data instead of owning a scene object.

### examples/jsm/helpers

- `AnimationPathHelper.js` — [clip traversal](../packages/fourjs/tests/animation-path-guide.test.ts) compares nonuniform paths and keyframe markers.
- `LightProbeGridHelper.js`, `LightProbeGridHelperWebGL.js` — [grid visualization](../packages/fourjs/tests/light-probe-grid-helper.test.ts) checks transformed vertices, coefficient updates, visible draws and retained vertex-color material. Each probe has six axial samples on an octahedron.
- `LightProbeHelper.js`, `LightProbeHelperGPU.js` — a one-cell grid displays the same nine RGB coefficients through that helper. There is no dedicated single-probe sphere, automatic binding to a separate probe or GPU helper class.
- `OctreeHelper.js` — [native triangle hierarchy](../packages/fourjs/tests/static-triangle-index-helper.test.ts) checks twelve edges per box, index replacement and transform/color retention. Tree topology follows the native index.
- `PositionalAudioHelper.js` — [cone guide](../packages/fourjs/tests/audio-cone-guide.test.ts) follows live angles, pose, radius and sector colors.
- `RapierHelper.js` — [debug streams](../tests/integration/debug-overlay-render.test.ts) support an application-owned colored line overlay. A Rapier-world subscription and its collider extraction are outside this API.
- `RectAreaLightHelper.js` — [light guides](../packages/fourjs/tests/light-guides.test.ts) inspect transformed emitter outlines. There is no separate back-face fill mesh.
- `TextureHelper.js`, `TextureHelperGPU.js` — [texture tests](../packages/fourjs/tests/texture-helper.test.ts) verify live 2D, cube, array and volume bindings, incompatible dimension changes and borrowed resource lifetime.
- `VertexNormalsHelper.js`, `VertexTangentsHelper.js` — [endpoint comparisons](../packages/fourjs/tests/vertex-direction-guide.test.mjs) use reflected and nonuniform parent transforms.
- `ViewHelper.js` — [orientation tests](../packages/fourjs/tests/view-helper.test.ts) check six views, CSS viewport offsets and frontmost picking after an external camera turn.

## Lighting addons

[Issue #1564](https://github.com/danielsimonjr/fourJS/issues/1564) includes prepared fields and the distinct scene bake. [Rendered comparisons](../tests/browser/fixtures/cube-background-check.ts) cover clustered receivers, progressive UV1 atlases, voxel radiance and temporal screen gathers.

### examples/jsm/lighting

- `ClusteredLighting.js`, `DynamicLighting.js` — [cluster lists](../packages/render/tests/clustered-lights.test.mjs) and [dynamic batches](../packages/render/tests/dynamic-light-reference.test.mjs) compare moving point and spot selection and packed radiometry. [Standard clusters](../packages/render/tests/standard-light-clusters.test.ts) are per-view and require backend registration.
- `LightMapper.js` — [baking tests](../packages/render/tests/light-mapper.test.ts) check covered sample means, reset, visibility and failure recovery. The native CPU baker takes static meshes with nonoverlapping UV1 charts and up to 256 samples.
- `LightProbeGrid.js`, `LightProbeGridWebGL.js`, `LightProbeGridUtils.js` — [bouncing capture](../packages/render/tests/bake-light-probe-grid.test.ts), [volume priority](../packages/render/tests/probe-grid-data.test.ts) and [transformed interpolation](../tests/browser/fixtures/sh-light-check.ts) cover the shared grid. The upstream internal sun replacement and restoration functions have no public native equivalent.
- `vxgi/VXGIConeTracer.js`, `vxgi/VXGIIrradiance.js` — [prepared volume tests](../packages/render/tests/voxel-irradiance.test.ts) check signed directional lookup, mip interpolation, premultiplied radiance, distance-weighted AO and invalid fields. Prepared data must already contain the desired emission and occlusion.
- `vxgi/VXGISceneCollector.js`, `vxgi/VXGIVolume.js` — [scene extraction](../packages/fourjs/tests/voxel-scene.test.mjs) checks grouped surfaces, alpha cutouts and transforms. [Bounce tests](../packages/fourjs/tests/voxel-bounce.test.mjs) isolate secondary diffuse energy. Scene voxelization is an explicit bake that must be refreshed for changed inputs.
- `vxgi/VXGINode.js` — [screen gathering](../packages/render/tests/voxel-screen.test.ts) and the [compositing guide](guides/three-light-functions.md#baking-indirect-illumination-from-voxels) cover the native depth and albedo path. An application supplies frame state and owns the gathered texture.

## Light addons

[Issue #1565](https://github.com/danielsimonjr/fourJS/issues/1565) covers cube capture data, area emitters and solar receivers.

### examples/jsm/lights

- `LightProbeGenerator.js` — [cube tests](../packages/render/tests/cube-spherical-harmonics.test.ts) compare all 27 RGB coefficients of an asymmetric HDR cube and check constant energy and byte color space.
- `RectAreaLightTexturesLib.js`, `RectAreaLightUniformsLib.js` — upstream data and uniform initialization support LTC shading. Native area integration uses quadrature, so the compatibility routes accept `init()` and throw an error when code reads an `LTC_*` texture. [Moving emitters](../tests/browser/fixtures/cube-background-check.ts) compare direct area lighting alongside punctual sources. [LTC graph math](../packages/materials/tests/shader-ltc.test.ts) is separate from the stock material. No shared mutable upstream texture tables are installed.
- `SunLight.js`, `SunLightNode.js` — [world direction](../packages/scene/tests/sun-light.test.mjs) follows the resolved emitter position. Shading uses native directional light collection.
- `SunLightShadow.js`, `SunShadowNode.js` — [camera-dependent splits](../packages/render/tests/sun-cascades.test.mjs) compare atlas extents. [Fade readbacks](../tests/browser/fixtures/cube-background-check.ts) compare five depths in each of the overlap and far bands against [r187 solar visibility](../tests/browser/fixtures/sun-shadow-reference.mjs) with a one-byte tolerance.
