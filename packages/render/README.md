# @fourjs/render

Prepare a [fourJS](../../README.md) scene for drawing, build render lists
and pick visible objects. Choose a [backend](../../docs/COMPATIBILITY.md#2-render-backends-and-capability-tiers-62)
at application setup. Each implements the `Renderer` interface defined here.
See [specification §61–66](../../docs/SPECIFICATION.md).

## Reuse a static draw

Call `compileStaticBatch(scene)` for a flat set of compatible rectangles, sprites or rigid meshes.
Use one shared material, layer, drawing order and winding.
Lit meshes also need the same geometry.
Use an orthographic viewport with the default ordering and ambient lighting only.

Enable `createGlBatching()` or `createWgpuBatching()` on the renderer.
Pass the returned scene to `renderer.render` instead of the source.
The renderer submits the packed draw each frame.
The GPU clips the full batch.
The packer rejects incompatible draws and combined vertex streams larger than 1,048,576 vertices.

Keep the source resources alive for picking and rendering.
Recompile after changes to geometry, materials, visibility or transforms.
Keep dynamic objects, shadows, interpolation, custom sorting and indirect draws on the ordinary scene path.

## Viewport coordinates

Drawing, picking and captures share [`resolveViewRect(view, width, height, out)`](src/viewport-pixels.ts).
Pass the drawing-buffer dimensions in pixels. The function writes a rectangle
with a bottom-left origin into `out` and returns it.

Normalized views round their shared edges together. On a 101-pixel target the
left half occupies 51 pixels and the right half occupies 50. Absolute sizes
round independently. Backends handle the Y flip. SVG keeps continuous
coordinates. See [viewport tests](tests/viewport-pixels.test.ts).

## Select visible nodes in a rectangle

Register the backend's picking pipeline, then call `update` with the resolved scene and viewport. WebGL2 and WebGPU read an entire selection rectangle in one transfer. The rectangle starts at the viewport's lower-left corner and uses device texels. Positive integer extents must fit within the viewport.

```ts
import { Rectangle2 } from "@fourjs/math";

const picker = renderer.createPickingService?.();
if (picker?.pickRegion) {
  picker.update(scene, viewport);
  const { nodeIds, frame } = await picker.pickRegion({
    viewport,
    region: new Rectangle2(4, 6, 32, 18),
  });
  console.log(frame, nodeIds);
}
picker?.dispose();
```

Each visible node appears once, ordered by its first pixel scanning left to right from the bottom row up. Fully hidden nodes and clear pixels contribute no IDs. Results refer to the update that started the read, even if a later update changes the scene before the promise resolves. A point pick still reads just one texel using normalized device coordinates.

## Inverted-hull outlines

Attach a silhouette with `new MeshOutline(mesh, new HullOutlineMaterial({ thickness: 0.025, color: [0, 0, 0] }))`. The source mesh supplies position, normal, deformation and group ranges. Register the native node-material pipeline before drawing. Back faces expand along projected normals in each viewport, and the depth buffer preserves the fill and nearer occluders. An array of outline materials selects an ink by geometry group. The source owns the outline child. Remove it to detach the effect and dispose caller-owned inks when finished.

## Scalar volume projection

Use `WebglScalarVolumePass` or `WebgpuScalarVolumePass` from the corresponding backend. Call `pass.render(renderer, target, { data, colorMap, mode: "mip" }, camera)` to project the maximum red-channel scalar from a linear 3D texture. Set `mode: "isosurface"` and `threshold` to light the first threshold crossing. Both modes map `colorLimits` (default `[0, 1]`) through the center row of the 2D color map. Set `mode: "emission"` for a Beer–Lambert emission–absorption march instead: `steps` (1–887) fixes the sample count along the camera-to-exit ray and `scattering` tints the per-channel density that drives both the attenuation and the emission of each step. Emission accepts invertible affine `matrixWorld` transforms. Both shaders measure each ray’s step in world space, tested against r187 and a CPU oracle for shear and non-uniform scale ([#1508](https://github.com/danielsimonjr/fourJS/issues/1508)).

`matrixWorld` maps voxel coordinates to world space. The first voxel center is at the origin. The default pass replaces the target image and writes transparent pixels for empty rays. To compose with opaque geometry, first render the scene into a target with depth, then set `depthComposite: true` when projecting into the same target. As in the r187 back-face shader, visible fragments test and write the **exit face of the volume box**. Opaque geometry inside the box therefore occludes the volume along that ray. Empty rays preserve the existing color and depth. Both modes take up to 887 voxel-length steps per ray. Dispose the pass separately from the caller-owned textures and target.

## Planar mesh shadows

Create a `PlanarShadow(caster)`, add it to the scene and call `shadow.update(plane, light)` after moving the caster, light, receiver or shadow parent. Use a world-space plane expressed as `normal.dot(point) + constant = 0`. A light with `w = 1` supplies a position, and `w = 0` supplies the direction toward a directional light. A parallel direction or point light on the plane returns `false` and leaves the last valid transform intact. Hide the shadow for that frame. A zero-cleared stencil attachment limits overlapping projected triangles to a single blend. The default shadow is black with 60% opacity. The caller owns the caster, and `shadow.dispose()` releases the shadow's material.

## What's here

- **`Renderer` (§61)** — the interface every backend implements, with `RendererCapabilities`, `RendererBackend`, resize events (`RendererEventMap`, `ResizeRecord`), and **`NullRenderer`** for headless composition.
- **Render lists** — `buildRenderList` and `buildInterpolatedRenderList` (§43: draws at `interpolationAlpha` between physics poses, including skinned palettes composed from interpolated local poses — never a lerp of `jointMatrices`), producing typed `RenderItem`s (`isUnlitItem` / `isSpriteItem` / `isParticlesItem` / `isSkinnedUnlitItem` / `isSkinnedLitItem`).
- **Per-view lists and §87 culling (§64 stages 2–3)** — `buildViewRenderList` derives one viewport's draws from the frame's list by §46's layer mask and an optional `Frustum`, and `computeWorldBoundingSphere` is the world bound it tests. The frame traverses once; a view is a query over what it produced, so §69's shadow map stays frame state no viewport filters.
- **§66's sort keys as verbs** — `groupRenderListByPipeline` (key 3, for §65 batching) and `sortRenderListByDepth` (key 4, opaque near-to-far and blended far-to-near, on a view's own list). Neither is a default: under §61's `LEQUAL` both permute co-planar opaque draws, which is what a 2D scene is made of.
- **`Renderable`** — the geometry + material scene attachment.
- **`Sprite` and `Texture`** — the §55/§77 MVP tier (`TextureSource` accepts what `@fourjs/text`'s glyph atlas emits). `Sprite.frame` is the atlas cell; `groupSpritesByTexture` reports consecutive same-texture runs. `TextureSource.dimension` supports 2D, cube, array and 3D resources.
- **Particle contract** — `ParticleDrawable` (duck-typed toward `@fourjs/particles`; the dependency matrix forbids the direct edge), `particleQuadGeometry`, and the stride-8 instance layout constants (`PARTICLE_INSTANCE_FLOATS` and offsets).
- **`Shape2D` and §50's twelve shape nodes** — `Circle`, `Ellipse`, `Rectangle` (rounded or not), `RegularPolygon`, `Polygon`, `Star`, `Sector`, `Ring`, `PathShape`, and the three stroke-only primitives `Line`, `Polyline`, `Arc`. Every one derives and owns its geometry from a §51 `Path`.
- **§58 paints, fills and strokes** — `Paint`/`SolidPaint` at the solid tier, `ShapeFill`, and `StrokeStyle` over §52's `expandStroke`. Solid colours travel as per-vertex colour through the existing unlit pipeline, so a stroked, painted shape is still one draw with no new render-item kind. The **paint-object tier** (2026-08-29, behind `registerShapePaints()`) adds `LinearGradientPaint`, `RadialGradientPaint`, and `PatternPaint` (image _and_ render-target textures): a shape constructed without a `material` derives a §60 `NodeMaterial` that evaluates its paints exactly per fragment, drawn through RFC 0001's `"node"` pipeline — still one geometry, one draw. Conic gradients are refused naming §60's missing angle operator; the anti-alias fringe remains staged (it needs a coverage attribute no §57 pipeline reads).

_Added 2026-08-09 (gaps `R-23`, `R-16`, `R-8`): the sections above listed neither the shape family, the paint model, nor the per-view lists. Paint-object tier added 2026-08-29 (R-16's follow-up)._

Set `scene.overrideMaterial` before rendering a scene to draw eligible surfaces with a replacement material. Set `material.allowOverride = false` to keep an authored surface in that pass. Reset the scene property to `null` to restore the usual materials. The same selection drives GPU picking, clipping, sorting and mesh deformation.

For a morphing StandardMaterial mesh, `mesh.geometry` exposes its current CPU pose for rendering, bounds, and picking. Read `mesh.bindGeometry` for authored positions, normals, tangents, and morph targets. CPU skinning applies the same morph weights before joint deformation.

Weighted native StandardMaterial meshes automatically use CPU skinning. Switching to a GPU-skinned surface selects the requested GPU or bone-texture mode when its palette fits.

## HDR output

Create a linear scene target with `format: "rgba16float"` when the initialized renderer reports `capabilities.floatRenderTargets`. WebGPU supports the format directly. WebGL 2 requires `EXT_color_buffer_float`. Render the scene to that target and present its colour texture through a final effect pass.

```ts
const hdr = new RenderTarget({ width, height, format: "rgba16float" });
renderer.render(scene, [viewport], undefined, hdr);
renderer.renderEffect({
  kind: "effect",
  source: hdr.colorTexture,
  effect: { kind: "output-transform", toneMapping: "aces", exposure: 1.25 },
});
```

Register the WebGL effect pipeline with `registerEffectPipeline()` before rendering the pass. Exposure scales linear RGB. Select clamped `"linear"`, `"reinhard"`, Narkowicz `"aces"`, Three.js ACES `"aces-filmic"`, `"agx"`, `"cineon"`, or Khronos PBR `"neutral"`. ACES filmic and AgX transform linear RGB primaries while compressing highlights. Neutral also desaturates bright colors. The default uses unit exposure and applies sRGB encoding. All operators preserve alpha. Read an HDR target with `new Float32Array(await renderer.readPixels(hdr))` to inspect its stored linear values.

### Render a screen shader to a texture

Create a `ShaderRenderTexture` from a screen-domain graph effect and call `update(renderer, source.colorTexture)` to render it. The returned attachment keeps its identity across draws and resizes, so another pass can keep sampling it. Set `resolutionScale` to scale the output relative to the source, or pass `size: [width, height]` for fixed dimensions before scaling. With `autoUpdate: false`, call `invalidate()` to request a new draw. Call `dispose()` when finished.

For a single draw, `convertToShaderTexture(effect, renderer, source.colorTexture)` returns the output attachment. The caller owns its `renderTarget`. Passing an existing texture or render target reuses the texture and preserves its ownership.

## Batching and visibility

Use `BatchedMesh` for independently transformed instances of rigid shapes with a shared material. `RenderBatcher` groups compatible consecutive draws. Each camera tests item bounds against its frustum. A particle emitter can supply live bounds for its particles.

For depth-based visibility, `queryBoundsVisibility` tests world-space bounds against a rendered depth target on WebGL 2 and WebGPU. Applications can use the returned visibility for later draws. The default render-list traversal uses per-view frustum tests.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/render`; publishes as `@danielsimonjr/fourjs-render`.

### Capturing a scene environment

Place a `CubeCamera` at the capture position and call `await camera.update(renderer, scene)`. Pass `camera.texture` to `setCubeBackground` or `setEnvironmentLight`. Subsequent captures update the same texture. Dispose the camera when finished to release the cube and render target.

WebGL 2 and WebGPU render six 90-degree views into a 3 × 2 atlas, read it back once and publish the linear RGBA8 faces together. Each face defaults to 128 × 128 pixels. The atlas width is three times the face size and must fit the renderer's texture limit. Capture after the scene changes to avoid unnecessary readbacks.

## Cube-map lighting

Call `setEnvironmentLight(scene, cubeTexture, intensity)` to light standard materials from a six-face cube map on WebGL and WebGPU. Intensity defaults to 1 and scales linear radiance. Sharp metals reflect the cube along the view-dependent reflection direction. Rough surfaces integrate a wider GGX reflection lobe, and dielectrics also receive cosine-weighted diffuse illumination. Both lobes use 32 deterministic directions per shaded pixel. Direct lights, material maps, ambient occlusion and emissive color still participate in shading.

For 2D float32 images, pass `{ width, height, format: "rgba32float", data }` to `new Texture`. Supply four linear float32 samples per texel via a Float32Array or its byte view. Source edits followed by `markDirty(region)` preserve all 32 bits. The default filter is nearest. WebGL 2 linear filtering requires `OES_texture_float_linear`. Generating WebGL mipmaps also requires `EXT_color_buffer_float`. WebGPU ordinary material sampling and mip generation require `float32-filterable`. A node graph using `loadTexel` can read a base-level texture on every WebGPU device.

To use a Radiance panorama, pass the decoded image to `equirectangularToCube` from `@fourjs/assets`, then pass its result to `createRadianceCube` from `@fourjs/render`. The texture stores six filterable, linear RGBA16F faces. Finite components retain values above one up to 65,504. Supply `{ mipmaps: true }` as the second argument to generate mipmaps.

Use `setCubeBackground(scene, cubeTexture, { intensity, rotation, blurriness })` to show a sky. Intensity scales linear RGB and defaults to one. Rotation takes world-space Euler angles in radians, with optional axis order (default XYZ). Blurriness ranges from zero to one. Both GPU backends sample authored GGX radiance levels when available and filter raw cube directions across face boundaries otherwise. The controls apply to this render root and leave material environment lighting independent. Either assignment can use its own texture and can be cleared with `null`. The caller owns both textures.

Texture sources accept independent `wrapS`, `wrapT` and `wrapR` address modes. Each axis defaults to the existing `wrap` setting. UVs can repeat across one axis while clamping or mirroring across another.

## Scene fog

Use `setSceneFog(scene, { kind: "linear", near: 10, far: 75, color: [0.4, 0.5, 0.6] })` to blend surface colors smoothly across a camera-depth interval. For exponential-squared haze, use `{ kind: "exp2", density: 0.03, color: [0.4, 0.5, 0.6] }`. Color channels are linear values between zero and one.

Both GPU backends evaluate depth for each viewport camera. Fog blends the shaded RGB before transparency blending, preserving fragment alpha and the sky or clear color behind objects. Pass `null` to clear it.

### Project an environment into diffuse coefficients

`projectCubeToSH(cube)` returns nine world-space RGB radiance coefficients. Pass it the float32 faces returned by `equirectangularToCube` or a CPU-backed native cube texture. Native half-float inputs retain radiance above one, and byte textures use their declared color space. The projection uses the six base-level faces in +X, −X, +Y, −Y, +Z, −Z order and weights texel centers by solid angle. Supply a second argument to reuse an existing spherical harmonics field.

Apply single-pass FXAA to a rendered color target with
`renderer.renderEffect({ kind: "effect", source: sceneColor.colorTexture, target: output, effect: { kind: "fxaa" } })`.
The filter samples the source's texel grid, preserves alpha and leaves areas
below its local luminance threshold unchanged. Register the effect pipeline
when using the WebGL backend.

### Bake a light probe grid from a scene

Call `await bakeLightProbeGrid(renderer, scene, grid)` after placing a `LightProbeGrid` in the scene. Each probe captures six linear HDR faces at its transformed cell center. The bake projects the measured radiance with exact cube texel solid angles and publishes coefficients after completing the selected range. Use `start` and `count` for incremental direct-light updates or `bounces` for additional whole-grid indirect passes. Capture resolution defaults to eight texels per face, with near and far distances of 0.1 and 100. The renderer must support a half-float render target and readback.

### Bake specular environment lighting

`createPrefilteredEnvironment(cube, { faceSize, samples, sigma })` returns a snapshot suitable for `setEnvironmentLight(scene, filtered)`. Supply six float32 linear radiance faces or a CPU-backed RGBA16F or RGBA8 cube. RGBA8 color channels are decoded using the cube’s linear or sRGB color space before roughness filtering. The helper bakes GGX-filtered levels on the CPU and both native GPU backends interpolate between them by material roughness. The optional Gaussian preblur width `sigma` is in radians. It defaults to zero and affects all roughness levels, including the base. Supply an existing cube texture as `target` to refresh its contents while preserving environment bindings. Its current width is used unless `faceSize` is supplied. The base is also available to `setCubeBackground`. Dispose the returned texture when finished.

The default face size follows the source width between 16 and 128 texels, and each filtered texel uses up to 128 GGX samples. Increasing `faceSize` retains finer sharp reflections. Increasing `samples` reduces noise from small, bright sources.

`createBloomPasses({ source, horizontal, vertical, target, threshold, strength, radius })` returns three ordered render-graph passes. Add them after the scene pass or submit each to `renderer.renderEffect`. Use linear floating-point targets to preserve highlights above one. The two reusable scratch targets can be smaller than the scene. The composite adds the blurred light to the scene RGB and keeps its alpha. Register the node-material pipeline for the active backend before drawing graph effects (`registerNodeMaterialPipeline()` for WebGL or `registerWebgpuNodeMaterialPipeline()` for WebGPU).

### 3D LUT color grading

Pass a table from `createCubeLutLoader`, `create3dlLutLoader`, or `createImageLutLoader` to `new ColorLutEffect(table, intensity)` and use the result as a render graph pass’s `effect`. Register the native node-material pipeline for your backend. The grade interpolates the table in three dimensions after mapping linear source RGB to the table’s input domain. It clamps input coordinates to the domain, preserves source alpha, and blends by `effect.intensity` from zero to one. Numeric tables retain HDR and signed output within binary16 precision. Dispose the effect when its atlas is no longer needed.

### Depth of field

Render one camera view into a `RenderTarget` constructed with `depthTexture: true`, then add `createDepthOfFieldPass({ source, camera, target, focusDistance, aperture, maxRadius })` after the scene pass. Register the node-material pipeline for the active GPU backend. The output preserves the center pixel’s alpha. A zero aperture or radius copies the source.

`focusDistance` is a positive distance along the camera’s forward axis (negative camera-space Z), in the same world units as the projection’s near and far planes. It is measured to a plane parallel to the image plane. The shader reconstructs reciprocal distance from the projection matrix and the nearest-sampled normalized depth, with zero at the near clip plane and one at the far clip plane. Perspective, infinite-far perspective and orthographic cameras use the same expression. The pass reads the camera projection and source size each draw.

`aperture` is a pixel-radius control at infinity. An eight-tap gather uses the radius `min(maxRadius, aperture * abs(1 - focusDistance / distance))`, measured in source texels. It uses the depth written by the scene, so transparent surfaces with depth writes disabled follow the depth behind them. A single scene-color buffer provides the samples at silhouette edges.
A `ClippingGroup` applies its `clippingPlanes` to descendant meshes, including when their materials are shared outside the group. Planes use world coordinates by default. Set `planeSpace = "local"` to move the section with the group. Nested groups share their union planes and their intersection planes. Set `clipIntersection` to add planes to the intersection set. The depth and GPU picking passes follow the visible section. Shadows use the original caster unless the group sets `clipShadows = true`. Set `clippingEnabled = false` to suspend a section while keeping its children visible. Call `dispose()` to release its generated geometries.

`setMaterialClippingPlanes(material, planes, mode)` clips mesh triangles, lines and points in world coordinates before color, depth, shadow and GPU picking. Meshes that share the material share the live `Plane[]`. A negative signed distance falls behind a plane. The default `"union"` removes points behind any plane. `"intersection"` removes only points behind every plane. An empty list keeps all primitives. Call the returned controller's `dispose()` to remove clipping and release its generated meshes. The native render list caches clipped geometry per mesh until its world transform, planes, source or deformation changes. Vertex attributes are interpolated at cut edges and section interiors remain open.

`new SmaaPass().createPasses({ source, edges, weights, target })` builds the color edge, blending weight and neighborhood stages of SMAA 1x medium. Supply two distinct linear RGBA scratch targets matching the source size and register the backend’s node-material pipeline. Execute the passes in order and call `dispose()` on the `SmaaPass` when finished. Edge detection compares local RGB contrast at a default threshold of 0.1. The weight pass searches up to 16 source pixels per direction using the original SMAA lookup values. The final pass blends RGB in gamma-corrected space and interpolates alpha. The area table contains only the texels addressable by this preset.

Uses SMAA. Copyright (C) 2011 by Jorge Jimenez, Jose I. Echevarria, Tiago Sousa, Belen Masia, Fernando Navarro and Diego Gutierrez. [SMAA license](SMAA-LICENSE)

`createScreenSpaceReflectionPass({ source, camera, target, kernel, maxDistance, thickness, opacity, maxStep })` reflects visible scene color from surfaces of any orientation. Render one camera into a target with sampleable depth and register the backend’s node-material pipeline. `kernel` is `"view-space"` (default: the original fourJS fractional view-space march, including packed mask-sized normals) or `"r187"` (three.js `SSRShader`'s one-pixel screen-space march). The kernel is an explicit option; it is not inferred from normal-map size. With `kernel: "r187"` the pass follows three.js r187’s `SSRShader`: it projects the reflected ray to a screen-space segment and marches it one pixel per step, comparing the perspective-correct ray depth with each sample’s view depth. A sample behind the ray hits when its distance from the ray is within `max(3 × the pixel’s view-space width, thickness)`. The first hit wins. With a `normals` texture, a hit on a surface that faces away from the ray ends the march as an opaque backface. A hit farther than `maxDistance` from the origin’s tangent plane also ends it. `maxStep` bounds the march like r187’s `MAX_STEP` and defaults to the source diagonal, `Math.ceil(Math.sqrt(width * width + height * height))`, tracking resizes. The march is unrolled in the shader graph, which is limited to `MAX_SHADER_GRAPH_NODES`. `screenSpaceReflectionSteps(mapped)` reports how many samples fit, 17 with a normals texture, so rays longer than that stop early. Distance falloff is enabled by default. An optional linear `normals` texture encodes view-space normals as RGB in [0, 1] and reflectivity in alpha. Otherwise the pass derives geometric normals from depth at the origin and skips the backface test. Only the nearest depth surface at each pixel is available, so hidden geometry, geometry outside the view and intersections between samples can be missed. Planar capture remains available for mirrors that need offscreen content.

`createGroundTruthAmbientOcclusionPasses({ source, camera, scratch: [a, b], target })` computes ambient visibility by integrating the two angular horizons in each view-space slice. Render a single camera into a target with sampleable depth. Provide two separate, equally sized linear color targets, preferably `rgba16float`, and register the native node-material pipeline. Execute the returned passes in order. The default resolve uses a 16-tap Poisson filter weighted by visibility, plane distance and surface normal. It multiplies scene RGB by visibility and preserves alpha.

Choose `output` from `raw`, `denoised`, `composite`, `normal`, `depth` and `diffuse`. Normal input is optional. Supply linear, screen-aligned RGB view normals encoded in [0, 1] for smooth shading. Without them the pass uses depth derivatives. `samples` controls the horizon search (1–32), and `denoiseSamples` sets the filter count (1–16). Radius defaults to 0.25 world units. Screen-space mode measures radius in units of 100 horizontal pixels. Optional world-space clip bounds fade the effect over one radius outside the box. A deterministic rotation pattern stabilizes the denoiser across frames. A supplied red-channel `denoiseNoise` tile overrides it. Visibility depends on the nearest surface visible to the camera.

`createScalableObscurancePasses` samples seven positions on a rotated spiral and estimates obscurance from their displacement along the center surface normal. Supply a camera with a finite far plane, a source target with sampleable depth, and two distinct matching linear scratch targets for blur. Optional normals use view-space RGB encoded in [0, 1]. The estimator otherwise derives normals from depth. `kernelRadius` is in pixels. `blurDepthCutoff` is a fraction of the camera's far-minus-near range. Each Gaussian pass stops on the first excessive depth difference in each direction. Set `blurRadius: 0` for a single pass without scratch targets, or choose `output: "visibility"` to inspect the obscurance factor.

`createAmbientOcclusionPass({ source, camera, target, radius, intensity })` darkens visible creases using four pairs of screen-space depth samples. Render the camera view into a target with `depthTexture: true` and register the renderer's node-material pipeline. The pass converts normalized attachment depth to clip-space Z in [−1, 1] and reconstructs view positions with the camera's inverse projection. Radius is measured in scene units and intensity scales the darkening. Both default to one. Paired directions cancel on planar surfaces. Clear pixels and source alpha pass through. Geometry hidden from the camera cannot contribute occlusion.

`rasterizeGaussianSplats(cloud, localToClip, width, height)` projects Gaussian covariance ellipsoids into a CPU-rendered transparent texture. Pass the camera projection multiplied by the model-view matrix and select the camera's depth convention. The returned straight-alpha sRGB image can be uploaded as a native texture.

Add a `GaussianSplatMesh(cloud)` to a scene to blend splats into native WebGL2 and WebGPU draws with opaque scene depth testing. Call `mesh.updateSplats(camera, width, height, depthRange)` when the view or cloud moves. Projection and sorting run on the CPU. The GPU samples the Gaussian falloff and blends the overlapping quads.

SPZ clouds with spherical harmonics shade by the viewing direction through degree three. The mesh computes the local eye automatically. For CPU rendering, pass `localCameraPosition` in the raster options when the cloud includes directional coefficients.

glTF ellipse splats use radial camera distance for transparency sorting. The native mesh accounts for its world transform while retaining projected depth for opaque occlusion. For CPU rasterization, pass the camera position in local coordinates as `localCameraPosition` and the model matrix as `localToWorld` when the model has scale or shear. The scene compositor blends transparent draws in the renderer’s working space. Overlapping splats authored in sRGB can therefore differ from an encoded-space composition.

`createIesTexture(profile)` packs an angular intensity profile into a filterable linear RGBA16F texture. Polar coordinates clamp at the poles and azimuth wraps around the light.

### Multiple color attachments

A screen-domain shader graph can write up to four offscreen targets in one draw. Register the backend's node-material pipeline, assign the primary RGBA expression to `builder.output.color`, and place extra RGBA expressions in `builder.output.attachments`. Pass the primary target as `target` and the remaining targets as an `attachments` object with matching names. The target object can use a different key order from the shader declaration. All targets must have matching dimensions and sample counts. `RenderGraph.validate()` tracks reads from each attachment.

```ts
const builder = new ShaderGraphBuilder("screen");
const uv = builder.uv();
builder.output.color = builder.vec4(uv, 0, 1);
builder.output.attachments = { mask: builder.vec4(uv.swizzle("x"), 0, 0, 1) };
renderer.renderEffect({
  kind: "effect",
  source: input.colorTexture,
  effect: { kind: "graph", graph: builder.graph() },
  target: colorTarget,
  attachments: { mask: maskTarget },
});
```

A `WebglColorAttachmentPass` or `WebgpuColorAttachmentPass` runs a paired
`AttachmentShader` across one to four existing render targets with matching
dimensions. Each fragment output location writes its own target in the same
draw. Attach RGBA8 and RGBA16F targets together for independent color and HDR
data. Call `pass.render(renderer, [albedo, position])`, then sample each target's
`colorTexture` or use the renderer's usual `readPixels`. GLSL ES 3.00 receives
`in vec2 uv` and WGSL receives `@location(0) uv: vec2f` in its `fs` entry point.
Both use bottom-left UV coordinates. Call `pass.dispose()` to release the compiled
programs. The pass leaves depth and stencil contents available for later rendering.

For indexed or nonindexed geometry, set `shader.meshVertex` to paired GLSL and WGSL vertex modules and pass a `BufferGeometry` as the third argument to `render`. Vertex locations 0, 1 and 2 carry local position, normal and UV. The shader should declare the streams present on the geometry and emit clip-space coordinates. Mesh draws retain existing colors outside their silhouette and leave depth untouched.

### Normalized byte data textures

Use `format: "r8unorm"` or `"rg8unorm"` with tightly packed linear byte data. Rows have no padding. Both backends sample the stored channels in [0, 1], fill absent color channels with zero and return alpha one. The formats support 2D images, cube faces, arrays, volumes, mipmaps and regional 2D updates. Resident byte counts include only the stored channels. Atlas pages and slice readbacks present RGBA8 with the same channel defaults.

### Rendering texture array layers and volume slices

Create a `TextureSliceTarget({ texture, layer, mipLevel })` for an RGBA8 or
RGBA16F array or 3D texture. Call `renderWebglTextureSlice` or
`renderWebgpuTextureSlice` with the renderer, scene, views, and target. The
usual scene pipelines render geometry, depth, and transparency. A GPU transfer
writes the selected color slice. Scene output is converted to sRGB for an
sRGB texture. Native readback returns bottom-row-first RGBA8 bytes or float32
HDR components through `readWebglTextureSlice` and `readWebgpuTextureSlice`. Pass a third `Rectangle2` argument to transfer only that region of the selected mip and layer, measured from the bottom left.

Use `target.select(layer, mipLevel)` to choose another subresource while retaining
earlier results. Array layer counts stay fixed across mips and volume depth
halves at each mip. Render each desired mip explicitly. To publish an existing
render target, including an MRT output, use `copyWebglTextureSlice` or
`copyWebgpuTextureSlice` with matching dimensions, format and color space.
The copy preserves encoded sRGB components.

GPU writes leave the CPU texture source intact. Redraw after replacing that
source, marking it dirty, or restoring a lost GPU context. Disposing the slice
target releases its staging surfaces. Its texture remains owned by the caller.

### Variance shadows

Call `registerGlVarianceShadows()` from `@fourjs/render-webgl` or `registerWebgpuVarianceShadows()` from `@fourjs/render-webgpu` before initializing that backend. Select the filter with `setVarianceShadows(scene, { radius: 2, minimumVariance: 0.00002, lightBleedReduction: 0.2 })`. Passing `null` restores 3×3 percentage-closer filtering. WebGL spot, point and cascaded shadow maps also use the existing `registerGlShadowAtlas()` registration.

The receiver tent-filters depth and squared depth across a radius of 1–8 shadow texels, then evaluates the one-sided Chebyshev bound. Each receiver samples up to `(2 * radius + 1)²` depths. Atlas taps stay within the owning tile. A variance floor reduces numerical artifacts on nearly flat depths. Raising light bleed reduction darkens uncertain visibility around occluders.

### Persistent heterogeneous meshes

`BatchedMesh` draws instances of different rigid shapes with one shared material. Register shapes with `addGeometry`, then create independent instances with `addInstance`. Both calls return stable numeric handles. Use `setMatrixAt` for an instance-local affine transform, `setVisibleAt` to toggle visibility, and `setDrawRangeAt` to select a whole-primitive range of source indices or vertices. `setGeometryIdAt` swaps the shape while preserving the instance transform. Delete instances before deleting their registered geometry.

Shapes share a primitive topology and attribute layout. Indexed and non-indexed input can coexist. Registration copies the source. The batch bakes local transforms into packed vertex streams and issues a single indexed draw per viewport. Each camera retains its own index ordering. The default draws opaque instances front-to-back and transparent instances back-to-front by camera-space depth. Equal depths preserve insertion order. Set `sortMode` to `"none"` for insertion order or explicitly choose either depth order.

Call `releaseCamera(camera)` when a viewer permanently removes a camera. Call `dispose()` on the batch to release all its geometry and cached view buffers. Source geometries and the shared material remain caller-owned.

### Afterimage trails

Create one `AfterimagePass(damp)` per independent view. After drawing the current frame into a render target, call `pass.render(renderer, frame, destination)`. Omit the destination to present to the drawing buffer. Each RGBA channel keeps the greater of the current value and its damped history. Previous values at or below 0.1 expire. The default damping is 0.96 per rendered frame. History follows the source dimensions and color space. Floating-point history preserves decaying trails and HDR intensity, including when the displayed result is 8-bit. Register the backend’s node-material pipeline before renderer initialization. WebGL also requires `registerEffectPipeline()` for the final copy. Call `reset()` for a camera cut and `dispose()` when the view closes.

`new FrustumArray().setFromCameras(views, depthRange)` caches the union of native cameras or viewports for visibility queries. By default each view uses its camera’s authored projection and depth convention. Each viewport may override `depthRange` for the query. Query points, spheres, axis-aligned boxes, native renderables or sprites in world space. Refresh the collection after changing a camera. An empty collection has no visible points or objects.

`setBoxFromObject(box, root)` replaces a world-space Box3 with the bounds of the root and its descendants. `expandBoxByObject(box, root)` adds the subtree to the existing box. Both include geometry on hidden nodes and hidden batch instances. The default transforms cached local boxes. Pass `true` as the third argument for tighter bounds computed from individual posed vertices. Skinning and morphing follow the current pose in either mode.

`createConvexHullFromObject(root)` constructs a world-space convex hull from the current posed vertices of every renderable in the subtree, including hidden geometry and batched instances. A hull requires four finite, noncoplanar points.

### Lens flares

Add a `Lensflare` to a scene or light and attach `LensflareElement` textures. Render the camera view into a target with `depthTexture: true`, then execute the passes returned by `createLensflarePasses({ flare, view, source, target })` in order. Both native GPU backends use their registered node-material pipeline. The camera view and source dimensions determine each element’s framebuffer-pixel size. The distance runs from the source at 0 through the viewport center at 0.5 to the opposite side at 1.

The flare samples nine scene-depth positions across a 16-pixel source footprint. Occluders progressively dim every element. Sources outside the view or too close to its edge to fit the footprint contribute no light. Source movement, tint, size, distance and texture updates apply on the next draw. Rebuild the pass list after adding or removing elements. To draw several flare sources in one view, pass their array as `flare`. Each source groups up to six elements per pass. Two passes require one intermediate color target. Longer chains reuse two in alternation. The caller owns textures and intermediate targets.

### Atmospheric sky

`new AtmosphericSky({ sunPosition: [1, 0.25, -1] })` bakes Y-up daylight scattering into a linear RGBA16F cube. Pass `sky.texture` to `setCubeBackground` or `setEnvironmentLight`. Use `sky.update({ turbidity, rayleigh, mieCoefficient, mieDirectionalG })` when the weather or sun changes. Existing scene bindings see the refreshed texture. An overhead sun is the default. A sun position below the horizon also controls twilight fade through its height, as in r187. Use a numeric `showSunDisc` multiplier to fade or brighten the direct disc while preserving atmospheric scattering. Set `showSunDisc: false` for diffuse lighting, or increase `faceSize` to resolve the small solar disc between texel centers. Call `sky.dispose()` to release the cube.

Cloud banks use four drifting gradient-noise octaves. Set `cloudCoverage` to zero for a clear sky. Adjust `cloudScale`, `cloudDensity`, `cloudElevation` and `cloudSpeed` to shape the layer. Call `sky.update({ time: elapsedSeconds })` to bake a new cloud frame into the existing cube. Smaller face sizes reduce CPU work during animation. The default `cloudOccludesSunDisc: true` follows r187 SkyMesh's direct-disc attenuation. Set it to false for r187 Sky's brighter disc beneath cloud.

### Point clouds

`PointCloud` takes point-mode `BufferGeometry` and a `PointMaterial` from `@fourjs/materials`. Indices and draw ranges select the points. Its fixed size is measured in physical viewport pixels. Perspective attenuation multiplies the size by half the viewport height divided by positive view depth. Orthographic cameras use fixed sizes. The WebGL standard pipeline must be registered. Both native renderers and their ID passes use the same oriented quads, RGBA vertex colors, sprite texture and alpha cutoff. Each view caches its expanded geometry. Dispose the cloud to release those buffers.

Use `CameraFacingSprite(material, { anchor, width, height, screenRotation, sizeAttenuation })` for a textured quad that faces each active camera. Rotation is in radians around the anchor. Set `sizeAttenuation: false` for a constant apparent size as perspective depth changes. The standard `Sprite` draws in its local XY plane. Color rendering, GPU picking and CPU camera-ray picking share the facing transform. A camera-facing sprite owns its quad and borrows its material and texture.

### Offscreen multisampling

Pass `samples: 4` to `RenderTarget`, a render-graph transient, a cube camera, or the surface options of `TextureSliceTarget`. The default is one sample per pixel. Both GPU backends retain per-sample color and depth across scene draws and resolve color after each pass. Materials, effects, copies and `readPixels` consume the resolved color texture. A slice write resolves into the selected mip and layer. Other layers and levels keep their contents.

WebGPU supports one or four samples. WebGL 2 checks the requested power of two against the exact counts supported by both attachment formats. `renderer.capabilities.maxSamples` gives the device ceiling. Matching sample counts are required across simultaneous color attachments. Multisample targets support RGBA8 and renderable RGBA16Float, including attachment-only depth and stencil. Sampling depth requires a single-sample target.

### Stereo displays

Use `new StereoCamera({ aspect: 1 })` for full-frame eye targets. Update the rig from the source perspective camera each frame and render `stereo.left` and `stereo.right` into separate targets. Register the backend's node material pipeline and add the display pass after both scene passes, with both producers declared in its graph inputs.

`createAnaglyphPass({ left, right, target })` combines linear RGB using the Dubois red/cyan calibration. Supply `colorMatrixLeft` and `colorMatrixRight` as column-major nine-element arrays to calibrate different filters. The pass preserves the greater eye alpha. Apply the usual output transform after compositing when presenting encoded color.

`createParallaxBarrierPass({ left, right, target })` selects one complete eye pixel per physical destination row, starting with the right eye at the bottom. To render directly to the drawing buffer, pass `drawingBuffer: canvas` in place of `target`. Row parity follows destination resizing independently of the eye-target resolution.

### Dot screen and film effects

`createRgbHalftonePasses({ source, scratch: [a, b], target })` simulates separate red, green and blue print screens. Give it two linear RGBA targets matching the source size and execute the returned passes in order with the native node-material pipeline registered. Linear `rgba16float` scratch targets preserve the separation values before blending. The default dots use four-pixel spacing and 15°, 30° and 45° rotations. Each pixel evaluates four neighboring cells and samples nine source colors per cell. Use `shape` to select dot, ellipse, line, square or diamond. `scatter` jitters the cell positions. `blendMode` selects linear, multiply, add, lighter or darker, and `blending` controls the mix. Greyscale averages the screened RGB result. Enabled screening writes opaque alpha. Set `disabled` for a direct RGBA copy.

`createImageEdgeEffect(filter, source.width, source.height)` produces an opaque grayscale edge map for `renderer.renderEffect`. Choose `"sobel"` for the gradient of the red channel, or `"frei-chen"` for edges relative to the total energy of the local RGB neighborhood. Both sample adjacent source texels on WebGL and WebGPU.

Use `createContrastAdaptiveSharpenEffect(sharpness, denoise)` to sharpen normalized RGB in a color render target with the five-texel contrast-adaptive filter from Three.js r187’s `SharpenNode`. The default attenuation is 0.2 stops. Zero applies the strongest sharpening, and two stops reduce the sharpening weight to one quarter. Set `denoise` to reduce sharpening in noisy neighborhoods. Pass the effect to `renderer.renderEffect` after registering the backend’s node-material pipeline. The filter reads the source dimensions from its texture, clamps the kernel at image edges and preserves center alpha. [r187 sharpening filter](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/tsl/display/SharpenNode.js)

`createDepthLimitedBlurPass({source, camera, target, depthCutoff, weights, offsets})` filters all four color channels using arbitrary pixel offsets and weights. Each side stops independently upon crossing the view-space depth cutoff. Pixels at the far plane preserve the target contents.

`createMipDepthOfFieldEffect(color, focus, maxBlur, useDepthAttachment)` biases the mip level of a borrowed 2D color texture by twice the blur factor times the distance between sampled depth and focus. Use a mipmap minification filter. The pass reads the source color’s red channel by default, or the source depth attachment when selected, and writes opaque RGB.

`createBokehPass({source, camera, target, focusDistance, aperture, maxBlur})` filters a scene color/depth target with a 41-tap aperture. Focus distance is in world units. Signed defocus and horizontal UV blur limits scale the four rings, while aspect defaults to the source target’s current width divided by height.

`createOpticalBokehPass({source, camera, ...lens})` supports thin-lens or manual near/far falloff, normalized autofocus coordinates, chromatic fringing, highlight gain, aperture bias, pentagonal masking, depth smoothing, focus visualization, dithering and vignetting. Pass `focusPoint: null` to use `focusDistance` in meters. The default aperture uses three rings with four samples on the first ring; a single pass supports up to 40 off-center gathers. For larger apertures, call `createOpticalBokehPasses(options, [scratchA, scratchB])` and submit the returned passes in order. Use two source-sized RGBA16F or RGBA32F targets for intermediate weighted color and weight sums. `createBokehDepthPass(source, camera, near, far, target)` provides the companion inverted smooth view-depth visualization.

`createLuminosityHighPassEffect(threshold, width, fallback)` smoothly blends the fallback RGBA into the full source texel as linear luminance rises from `threshold` to `threshold + width`. Defaults are a threshold and width of one and transparent black. A width of zero gives a hard cutoff.

`createHeightNormalEffect(source.width, source.height, normalZ)` converts a red-channel height map to an opaque RGB normal map. The default Z component is 0.05. Smaller positive values make height differences appear steeper.

`createVignetteEffect(offset, darkness)` shades RGB toward the corners while preserving alpha. `createMirrorEffect(side)` reflects the chosen source half (left, right, top or bottom). `createKaleidoscopeEffect(sides, angle)` repeats a reflected wedge around the screen center, with rotation in radians. Each returns a graph effect for `renderer.renderEffect`.

`createTiltShiftEffect(axis, step, focusRow)` applies a nine-tap horizontal or vertical blur with zero spacing at the focus row. Chain both axes for a two-pass effect. `createFocusEffect(width, height, sampleDistance, waveFactor)` samples seven neighbors around each pixel, uses the lowest blue channel to select a color, and returns an opaque image. Pass source dimensions in pixels.

`createDirectionalBlurEffect(axis, step)` applies a constant-spacing nine-tap blur. `createConvolutionEffect(weights, [du, dv])` accepts centered kernels of either parity, including negative weights, and filters all RGBA channels. Set the UV increment from the source dimensions for texel-sized steps. `createGaussianKernel(sigma)` supplies a normalized kernel of up to 25 taps.

`DotScreenPass` rotates and scales a halftone pattern in source-pixel coordinates. Edit its `center`, `angle` or `scale` and call `pass.render(renderer, source, target)` after rendering the scene. It reads the current source dimensions each frame.

`FilmPass(intensity, grayscale)` adds animated grain. Call `pass.render(renderer, source, target, deltaSeconds)` to advance its clock. For a declarative screen-effect pass, `film.effect(timeSeconds)` evaluates at an absolute time and `dots.effect(source.width, source.height)` produces the halftone graph. Both preserve source alpha and use the native screen shader pipeline.

### Temporal antialiasing for static scenes

Create a `TemporalAntialiasingPass` per independent view. Call `pass.render(renderer, scene, camera, target, sampleLevel)` on successive frames. Each call captures up to `2 ** sampleLevel` jittered views (levels 0–5, default 0). Until all 32 samples arrive, a centered capture contributes the remaining weight. Later calls copy the converged image. The pass shifts the authored projection in pixel units and restores it after sampling, including tiled, off-axis and custom matrices. Register the backend node-material pipeline before initialization and register the WebGL effect pipeline for copies.

Call `reset()` after changing the scene or camera. Changing resolution or renderer restarts accumulation automatically. The caller owns the output target. Call `dispose()` to release the private half-float targets.

For a WebCodecs decoder, construct a `VideoFrameTexture` with a readable
surface such as `new OffscreenCanvas(1, 1)`. Each `setFrame(frame)` copies the
displayed image into restorable texture storage. The caller owns the frame and
may close it as soon as the call returns.

### Selected mesh outlines

`SelectiveOutlinePass` draws screen-space silhouettes around selected meshes, including mesh descendants of selected groups. Render the scene color into a target, then call `pass.render(renderer, scene, camera, selected, source, destination)`. Omit the destination to present on the drawing buffer. The pass captures selected and occluding depths independently, detects exterior edges and applies a separable Gaussian blur. Set `visibleEdgeColor` and `hiddenEdgeColor` as linear RGB triples, `edgeStrength` for the additive overlay, and `edgeThickness` for its blur radius. The default `downSampleRatio` is 2. The overlay preserves the source alpha. Register the backend node-material pipeline and the WebGL effect pipeline before renderer initialization. Call `dispose()` to release the capture material and intermediate targets.

Use `createMotionBlurPass({ source, velocity, samples: 16, target })` to integrate color and alpha over an exposure. Supply a signed RG velocity texture in bottom-left-origin UV units. A displacement of 0.25 on X spans one quarter of the source width. The samples are centered on the current frame. Constant colors and zero-motion regions retain their brightness. Use a floating-point attachment for negative velocities.

Use `createSceneTransitionPass({ from, to, progress, mask, threshold, target })`
to blend two rendered scenes. Progress runs from zero to one. Omit the mask
for a crossfade, or use its red channel to reveal low-valued regions first.
Both source targets remain caller-owned.

For native BC1–BC6H, ETC2 RGB and punch-through alpha, EAC R/RG or the additional square and rectangular ASTC block footprints through 12×12, call `registerExtendedTextureFormats()` before creating textures or reading renderer capabilities. Basic BC7, ETC2 RGBA and ASTC 4×4 are built in. The format descriptor supplies the block byte count and dimensions for all authored mip levels.

### Directional shadow cascades

Set `sun.shadow.cascades` to 2–4 to fit stabilized shadow maps to the first viewport camera. Set `cascadeBreaks(count, near, far)` to return the far edge of each slice as a fraction of the effective shadow distance. For example, `() => [0.2, 0.5, 1]` places the edges of three slices at 10, 25 and 50 metres when `far` is 50. Breaks must increase from beyond the near plane and end at one. Without a callback, `cascadeLambda` controls practical splitting.

Set `cascadeFade` to a fraction in 0–1 to blend the end of each slice into the next. The final slice fades to full visibility at the shadow distance. Zero selects a hard boundary. WebGL requires `registerGlShadowAtlas()` before initialization.

### Inspecting a live shadow atlas

Attach one `ShadowMapViewer` to the renderer before rendering the shadow-casting scene. Register the backend's node-material pipeline to enable its screen-graph pass. After each scene render, call `viewer.render(light, { x, y, width, height }, target, face)`. Destination coordinates are pixels measured from the bottom left. Omit the target to draw on the canvas. Directional cascades and point-light faces use zero-based indices. An absolute tile number can replace the light. The grayscale output is one minus stored depth, so a cleared texel is black. A missing tile returns `false`. Call `viewer.dispose()` to detach it. The renderer owns the shadow map and the caller owns any destination.

### Pixelated scene rendering

`new RenderPixelatedPass(pixelSize)` renders the scene directly onto a reduced-resolution grid and expands it with nearest sampling. Call `pass.render(renderer, scene, camera, destination, clearColor)` instead of rendering the scene into that destination first. Change `pixelSize` at runtime to resize the grid. The pass darkens depth discontinuities with `depthEdgeStrength` (default 0.4) and brightens view-space normal creases with `normalEdgeStrength` (default 0.3). Setting either strength to zero disables that calculation. Register the backend node-material pipeline before initialization and call `dispose()` to release the capture surfaces.

`computeMorphedAttributes(mesh)` returns authored position and normal streams alongside independent snapshots of the current local-space pose. It evaluates all vertices, including those outside the draw range, and applies morphs before skinning. Pass `"drawn"` as the second argument to leave unreferenced vertices zero. This scope intersects the draw range with valid material groups for a material array and includes only complete primitives. Skinning transforms normals as directions. Meshes without normals return undefined normal streams.

### Optimizing a static scene

`new SceneOptimizer(root).toBatchedMesh()` groups consecutive compatible opaque mesh draws into `BatchedMesh` instances. It preserves traversal order, selected material slots, overlapping draw groups, draw ranges, reflected winding, layer membership and shadow settings. Meshes under different transformed parents can share a batch. Shared lit, standard and unlit materials remain live references. Compatible unlit tint variants become vertex colors in an owned batch material.

Keep the optimizer while using the optimized scene. The original mesh nodes stay in the hierarchy with their draw layers temporarily disabled. The batch snapshots their relative transforms and geometry. Call `optimizer.dispose()` before editing or individually picking those meshes to restore their layers and release the snapshots. Caller-owned geometry, materials and textures remain usable. Transparent or deformed meshes, programmable materials, named attributes, clipping and LOD retain their individual draws.

`new GlitchPass(size = 64, random = 0)` generates a nearest-sampled displacement texture. Pass a numeric seed or a function returning values in [0, 1) for reproducible frames. Call `render(renderer, source, target)` each frame for a strong burst every 120–240 frames, weaker distortion during the following fifth of the interval, and clean copies between bursts. Set `goWild` for a strong burst every frame. Use `effect(width, height, settings)` to control individual frames in a render graph. Width and height describe the destination in pixels. Register the backend node-material and effect pipelines and call `dispose()` to release the displacement texture.

To sample a block-compressed 2D array, pass `dimension: "array"`, `depth`, a supported compressed `format`, and authored `levels` to `Texture`. Each mip packs complete layers consecutively, including one full block per layer at sub-block mip sizes. Array depth stays constant across the chain. Use a three-component sample coordinate whose final component selects the layer.

Use `new ArrayTexture({ width, height, depth, data })` for mutable layer-major texels. After editing the CPU bytes for a layer, call `texture.addLayerUpdate(layer)`. Each renderer uploads distinct changed layers since its own last use. Full invalidation, changed storage or sampler state, first use, context restoration and readers older than the last 32 edits use a full upload. WebGL regenerates an enabled mip chain after the batch. WebGPU regenerates the affected layers’ mip chains.

`SSAARenderPass.render(renderer, scene, camera, target, clearColor)` resolves a fresh set of jittered views each frame, including for moving scenes. Levels 0 through 5 select 1, 2, 4, 8, 16 or 32 samples. The default level is 4. The default unbiased weights spread rounding error across samples. Set `unbiased = false` for equal weights. The pass preserves the camera's projection and active view tile. Register the native screen-effect pipelines and call `dispose()` when finished.

### Mesh motion vectors

`MotionVectorPass.render(renderer, scene, camera, target)` writes current minus previous screen position in bottom-left UV units to RG in a caller-owned, depth-equipped RGBA16F target. Alpha is one on covered geometry and zero on background. Supply `target.colorTexture` as a motion blur velocity field. Register the native node-material pipeline before rendering. Each camera keeps its own history; pass a fifth object key to distinguish histories using the same camera. Call `reset(cameraOrKey)` after a cut or `reset()` for all views. First captures, newly visible nodes and target size changes start at zero velocity. Failed draws leave the last completed history intact.

Capture covers opaque triangle `Mesh` and `Renderable` surfaces with depth testing, writing and color writes enabled. It respects hierarchy visibility, camera layers, groups, draw ranges, face sides, scissor and geometric depth occlusion. Transparent and alpha-tested surfaces, node materials, specialized renderable subclasses, arbitrary shader-instanced geometry, sprites, scene material overrides, custom clipping and LOD selection are outside this pass. Rigid `BatchedMesh` instances share one velocity draw. The pass tracks stable instance and geometry handles across deletion, repacking, visibility and shape changes, and follows each camera’s index ordering. New or newly visible handles start at zero velocity. Native batches accept rigid source shapes. For morphs and skeletal animation, capture uses the native CPU evaluation of the final vertex pose, including morphs before skinning. Each view retains a position snapshot per deformed mesh. Bind geometry replacement starts a new history for that mesh. Rigid geometry uses matrix history and assumes static vertex positions between captures. The pass owns its velocity materials and scratch geometry; disposing it leaves source geometries, materials and targets with the caller.

`createPoissonDenoisePass({ source, camera, normals, signal, target })` filters a linear RGB or AO signal. Supply a scene capture with sampleable depth and a linear texture of view-space normals encoded from [-1, 1] to [0, 1]. Omitting `signal` filters the capture's own color. The default disk uses 16 samples, two turns and a four-pixel radius. Tune `lumaPhi`, `depthPhi` and `normalPhi` for color contrast, distance from the center tangent plane and agreement between normals. Optional noise and `noiseChannel` rotate the disk. The pass preserves signal alpha and leaves clear-depth pixels untouched.

`new HTMLTexture(element)` samples a drawable HTML child of a `<canvas content="drawable">`. Set the child's `drawable` attribute, attach the canvas to the document, and give the child its CSS size. The texture starts as transparent black until its first paint. Changes to a child's layout or style update its snapshot and dimensions on paint. Call `requestPaint()` after moving the child to another paint-capable canvas. The texture defaults to sRGB and supports ordinary filtering and mipmaps. `captureError` exposes capture or upload failures.

WebGL2 uploads directly when the child belongs to the renderer canvas. WebGPU uploads directly on hardware adapters with `drawElementImageToTexture`. For software WebGPU adapters, browsers without a native GPU upload method, or a separate WebGL source canvas, pass `{ readbackContext: sourceCanvas.getContext("2d") }`. This context must belong to the drawable canvas and have an unclipped bitmap large enough to hold the element. The bridge restores the pixels and drawing state after each read. Chromium software WebGPU can lose its device when importing compositor images directly. Both modes require browser support for capturing drawable children. Disposal closes the snapshot and removes only the texture’s listener.

### Application-owned 2D textures

For WebGL, bind and populate a complete 2D color texture on the renderer's canvas context, configure its sampling parameters, and call `importWebglTexture(gl, handle, width, height)` from `@fourjs/render-webgl`. For WebGPU, use the initialized renderer's `nativeDevice` to create a filterable, single-sampled 2D color texture with `TEXTURE_BINDING` usage. Call `await importWebgpuTexture(device, handle, "linear")` from `@fourjs/render-webgpu`. WebGPU also supports nearest filtering.

Assign the returned wrapper to a material map. Writes to the original allocation become visible on subsequent draws. The application must keep the handle valid while it is sampled, dispose the wrapper when finished, and release its own native texture. After context or device loss, create a new allocation and wrapper for the restored renderer.

A render root can supply an opaque linear RGB background with `setSceneBackgroundColor(root, rgb)`. Each viewport clears its own rectangle to that color. Passing `null` restores each viewport's clear settings. WebGL2, WebGPU, Canvas 2D and SVG honor the same root setting.

Surface shaders can read the current render root’s background with `new ShaderBackgroundBindings(builder)`. Pass `bindings.update` to `setShaderDrawHooks(material, { material: bindings.update })`. The `intensity` and `blurriness` reads use the active background settings. The `rotation` read supplies the inverse cube orientation, or identity for a 2D image, solid color or clear background. Use `setSceneBackgroundDefaults(root, { intensity, blurriness })` to supply scalar levels when the active background has no corresponding texture setting. The defaults are one and zero.

Use `new ShaderVelocityBindings(builder)` for screen-space motion vectors. `velocity.read()` returns the current normalized device coordinates minus the previous coordinates. Pass explicit current and previous local positions for animated vertex deformation. Attach `velocity.hooks` with `setShaderDrawHooks(material, velocity.hooks)` so the renderer records each camera and completed object draw. The first draw starts with zero rigid motion. Set `velocity.projectionMatrix` to an unjittered lens when using temporal jitter, then assign `null` to resume the active camera projection.

Use `bindShaderBufferAttribute(builder, geometry, name, source, type, offset)` to read a packed `BufferAttribute` or a field of an `InterleavedStream` in a surface graph. The source declares vertex or instance stepping. The function accepts scalars, vectors and column-major 3×3 or 4×4 matrices. For padded records, supply the type and starting component offset. After editing the source array, call `source.markDirty()` to publish the changes on subsequent draws.

To share a graph and its geometry across objects with independent streams, declare the fields with `builder.customAttribute(name, type, rate)`. Call `setShaderAttributeReferences(material, { paint: object => paints.get(object) })` to resolve a field from the current object. A callback can also capture an explicit source. Return a `BufferAttribute` with the declared width and input rate, or return null to omit a draw that lacks the required stream. Compose matrix inputs using `builder.matrixFromColumns` and return the matching `InterleavedStream.field(offset, width)` for each column. Pass null for the readers to restore the geometry’s attributes.

A surface shader can bind a scene light with `new ShaderLightBindings(builder, light)`. Attach `bindings.update` to the material draw hook. Use `read("position")` and `read("viewPosition")` for world and camera space. Directional and spot lights also expose `targetPosition` and a normalized, camera-space `targetDirection` from the target toward the emitter. Imported targets track their scene nodes. A native directional or spot light supplies a target one unit down its emission axis, and the native sun tracks the world origin.

Use `read("shadowSlot")` with a classic lighting graph to apply per-fragment transmission to one directional, spot or point light. Select the light object once. The binding looks up its current shadow atlas slot before each object draws, even when another light takes its place in scene order. The renderer skips the override when the light is absent from the view, its shadow was not submitted, or the mesh has `receiveShadow = false`.

```ts
let selected: ShaderLightBindings;
const material = createClassicLightingMaterial({ model: "phong" }, (graph) => {
  selected = new ShaderLightBindings(graph, lamp);
  return {
    shadow: {
      slot: selected.read("shadowSlot"),
      visibility: graph.texture(transmissionMap).swizzle("xyz"),
    },
  };
});
setShaderDrawHooks(material, { object: (draw) => selected.update(draw) });
```

The renderer allocates a fresh weak lookup for each tracked atlas submission. A render into an offscreen target uses the lights submitted for that target. On WebGL2, register the shadow pipeline and the shadow atlas before creating the renderer when drawing positional or secondary directional shadows.

Read `shadowMatrix` to transform world positions into the light’s texture coordinates. A point light instead supplies a translation into its local shadow cube. `projectionUV(worldPosition)` applies the matrix and divides by W. With no argument it uses the mesh vertex’s world position. To bind several lights to one material, call each binding’s `update(context)` in its material draw hook.

`setSceneTextureBackground(root, texture, { matrix, intensity })` draws a 2D image across each WebGL2 or WebGPU viewport behind scene geometry. The optional affine UV matrix is copied when assigned. Intensity scales sampled RGB and preserves alpha. Passing `null` reveals the cube background or viewport clear. The caller owns the texture.

For photographic adjustments, pass `createExposureEffect(exposure)`, `createBrightnessContrastEffect(brightness, contrast)`, `createHueSaturationEffect(hue, saturation)`, or `createColorCorrectionEffect(power, multiply, add)` to `renderEffect`. All four operate on linear RGB and retain source alpha. Hue and saturation range from −1 to 1. Color correction accepts a separate exponent, gain and offset for each channel.

Use `createSepiaEffect(amount)` for a variable-strength sepia matrix, `createColorifyEffect(tint)` to tint linear-sRGB luminance, or `createTechnicolorEffect()` for the opaque red/cyan two-strip approximation. Each factory returns a screen effect accepted by `renderEffect`. Sepia and colorify preserve source alpha.

`createTriangleBlurEffect([du, dv])` samples RGBA along a line in normalized texture coordinates. For a separable two-dimensional blur, render a horizontal pass to an intermediate target and a vertical pass to the destination.

`createRgbShiftEffect(amount, angle)` separates red and blue in opposite directions, with distance in UV units and angle in radians. `createBleachBypassEffect(opacity)` blends a luminance-based bleach bypass treatment with the original RGB. Both effects retain source alpha.

`createCopyEffect(opacity)` scales RGBA, including alpha. `createBlendEffect(destination, progress, opacity)` interpolates the source and destination before scaling RGBA. For depth encoded in a color texture, `createDepthVisualizationEffect({ encoding, reversedDepth, opacity })` displays forward depth as one minus depth and reversed depth directly. The default encoding reads red; `"rgba"` decodes a Three-style packed depth texel. The effect writes the specified alpha.

CubeCamera.activeMipmapLevel selects a face resolution for the next capture. Capturing a higher level stores it in Texture.cubeMips and preserves the base and previously captured levels. Unwritten levels start transparent black. All six faces use the rig’s current visibility mask. RGBA8 and half-float captures support the same layout.

Use `new Texture({ dimension: "cube", width, height, format, levels })` to upload authored block-compressed cube maps. Each mip packs six square faces in +X, −X, +Y, −Y, +Z, −Z order. Include the base level first and retain a full compression block for every face in sub-block mips. Use the renderer’s `compressedTextureFormats` to select a supported format.

For a block-compressed array, edit the selected layer’s bytes at each authored mip and call `arrayTexture.addLayerUpdate(layer)`. Each renderer tracks its own revision and uploads the announced layers without recreating resident storage. Call `markDirty()` for a full refresh.
Use `cloneDataTexture(texture.source)` for a fresh resource sharing CPU texels, or pass `true` to copy all texel bytes. Assign `destination.source = copyTextureSource(source.source)` to update an existing texture while retaining its identity. `cloneRenderTarget(target)` duplicates the attachment configuration with separate GPU storage. Video textures have a live `clone()` method. [Texture capability inventory](../../docs/R187-TEXTURES.md)

Create a `LiveWoodMaterial({ species: "teak", finish: "semigloss" })` for per-fragment PBR grain on WebGL2 or WebGPU. A mesh's local position and distance to the active camera drive the rings and pores, including on geometry without UV charts. Use `setGrain({ species, matrix, parameters, finish })` to replace the authored settings. The material owns a small parameter texture and releases it on disposal. `WoodMaterial` remains available for baking a UV projection.

Use `createFlakeNormalMap(surface, random)` to generate a car-paint normal map. Supply a fresh canvas at the desired resolution. The generator uses a fresh Mulberry32 stream with seed 1234567 by default. Pass a seeded random function returning values in [0, 1) for repeatable output. A 512 × 512 canvas matches the r187 default. The returned texture captures the canvas as linear RGBA data in native row order and can be assigned to a standard material's normal map.

`TextureComputation(width, height, variables)` runs screen-graph kernels over RGBA16F state on WebGL2 or WebGPU. Each variable has a unique name, an initial texture and a kernel. A kernel samples its previous value with `source` and other previous values by their variable names. Call `compute(renderer)` once per step and pass `target(name).colorTexture` to a material or another effect. All kernels see the same previous generation, even for cyclic dependencies. `initialize(renderer)` explicitly reseeds both targets and `dispose()` releases owned targets. Initial textures remain caller-owned.

Use `computation.renderTexture(renderer, input, output)` to copy an external data texture or target color texture into one selected generation, or export it into a borrowed target. The copy leaves the computation clock and all other variables untouched. As in r187, the copy samples at destination pixel centers divided by the computation dimensions, so a smaller destination selects the corresponding part of the input.

For GPU-resident texture copies use `copyWebglTextureRegion` or `copyWebgpuTextureRegion` from the backend package. Pass the renderer, source and destination textures, and optional `sourceMip`, `destinationMip`, `sourceOrigin`, `destinationOrigin` and `extent`. Origins and extent are integer XYZ texels in the selected mip. Linear RGBA8 and RGBA16F textures support 2D/array transfers or volume-to-volume copies. Only the specified mip and box change. The source and destination may share a texture across distinct mips. CPU source arrays retain their authored contents.

`clearWebglTarget(renderer, target, values)` and `clearWebgpuTarget(renderer, target, values)` clear an entire render target. Include `color` (four finite components), `depth` (raw stored depth from 0 to 1), or `stencil` (an unsigned byte) to select each attachment. Omitted attachments retain their contents. Color clears resolve multisample targets immediately.

`copyWebglTextureRegion` and `copyWebgpuTextureRegion` can write a 2D source, array layer, or volume slice directly to the color attachment of a single-sample render target, including before its first draw. Set `sourceMip`, `sourceOrigin`, `destinationOrigin`, and `extent` in texels. A target has one destination mip and one color layer. The two backends interpret Y from the bottom and preserve pixels outside the transfer.

Use `sampleDepthCompare(builder, reference, options)` in a screen graph with `sourceDepth: true` and a sampleable source depth attachment. The default compares reference ≤ stored depth at the current UV. Select `filter: "linear"` for a bilinear blend of four comparison results. Coordinates clamp at the attachment edges. Supply reference values and a comparison appropriate to the target’s forward or reversed depth convention.

`gatherVoxelScreen(renderer, sceneTarget, camera, tracer, options)` reconstructs world positions from a rendered scene target with `depthTexture: true`. Supply an optional floating-point target of signed view-space normals, or let the gather reconstruct normals from neighboring depths. Register the backend's node-material pipeline before calling it. The returned caller-owned linear RGBA16F texture contains diffuse irradiance in RGB and ambient visibility in alpha. The gather reads the depth buffer back to the CPU and traces each visible pixel against the prepared voxel field. Set `frame` to vary the sampling direction over a 64-frame cycle.

`await captureVoxelShadowMaps(renderer, draw)` captures the shadow pass submitted by a synchronous draw callback. It returns a CPU visibility lookup keyed by light and world position for scene voxel baking. The lookup retains depth and tile transforms across later frames.

Set `debug: "radiance"` or `debug: "opacity"` on a screen-space voxel gather to inspect the first occupied voxel along each visible camera ray. The returned RGB holds its unpremultiplied radiance or three axis opacities. `debugLevel` selects an authored mip level and defaults to zero.

`VoxelConeTracer.diffuseRadianceSampler(count, tanHalfAngle, maxDistance)` creates a cosine-weighted gather for cached indirect lighting. Supply the surface position, normal, rotation in turns, elevation offset within each stratum and destination vector. It writes mean incident radiance in linear RGB.

Subscribe through `graph.events.on("beforeRenderPipeline", listener)` to update inputs before `graph.execute(renderer)` draws its first enabled pass. `afterRenderPipeline` runs after the last enabled pass completes successfully. Both notify once per execution and pass the renderer to listeners in registration order. The returned function unsubscribes the listener. Explicit graph subscriptions take effect from the first execution. The corresponding Three.js TSL callbacks become available as the pipeline compiles its output node.

### Camera shader bindings

Use `ShaderCameraBindings` to read the active camera in a surface vertex or fragment graph. Attach its `update` method to the per-viewport hook. The material can then move between perspective, orthographic and stereo views without rebinding its uniforms.

```ts
const builder = new NodeMaterialBuilder();
const camera = new ShaderCameraBindings(builder);
const worldPoint = builder
  .modelMatrix()
  .multiply(builder.vec4(builder.attribute("position"), 1));
const viewPoint = camera.read("view").multiply(worldPoint);
builder.output.color = builder.vec4(viewPoint.swizzle("xyz").abs(), 1);
const material = builder.build();
setShaderDrawHooks(material, { material: camera.update });
```

Camera bindings include `projection`, `inverseProjection`, `view`, `world`, `normal`, `position`, `near`, `far`, `index`, and `viewport`. Both projection matrices follow the active backend’s clip range, including reversed depth. The normal matrix reads the camera’s authored normal transform with an identity default. The index uses the viewport’s optional `cameraIndex` or its zero-based position within the render call. WebXR supplies the eye index even when it submits each eye separately. The viewport reports its bottom-left origin and extent in physical target pixels. Each eye in a multi-viewport stereo render has its own camera and clip planes. The browser comparison exercises both a two-eye viewport list and separate eye submissions on WebGL2 and WebGPU. Node-material scenes use the per-eye path on XR projection layers. Single-pass hardware multiview currently supports unlit draws.

### Shader draw callbacks

Wrap a node-material draw hook with `scheduleShaderUpdate(frequency, callback)` to update a shared resource once per animation frame, once per render, or on every drawn object. Attach a separate wrapper to each phase that needs independent scheduling. The `afterObject` phase runs after the backend submits the draw command. A callback can return `false` to retry its update on the next eligible draw. The `"none"` frequency disables a callback.

```ts
const update = scheduleShaderUpdate("frame", (draw, timing) => {
  sharedValues.set("pulse", Math.sin(timing.time));
});
const flush = scheduleShaderUpdate("render", (draw) => {
  recordRenderedView(draw.view.camera);
});
setShaderDrawHooks(material, { beforeObject: update, afterObject: flush });
```

Reuse the same wrapper on several materials to share its update. Each renderer has its own schedule and monotonic clock. The second callback argument gives `time` and `deltaTime` in seconds, sampled once per observed animation frame starting with zero, plus separate `frameId` and `renderId` identities. `Application.step()` and `withShaderFrame` group synchronous renders into one animation frame. A standalone render is its own frame. Nested renders retain the outer render’s timing and completed callbacks when it resumes.

Use `new ShaderUniformGroup(values, frequency, shared)` to sample the named values of a `MaterialUniformGroup` at a draw boundary. Install `group.update` as the `object` hook on each participating node material. Edit the source with `values.set(name, value)`. The `"object"` frequency reads the current values on every draw. The `"render"` frequency samples once per scene render call. The `"frame"` frequency samples once per `Application.step()`, including extra render calls made by listeners. In a standalone render loop, wrap the synchronous render calls for one animation frame in `withShaderFrame(renderer, () => { ... })`. Each unwrapped render call starts its own frame.

A group constructed with the default `"manual"` frequency captures values on first use and after `group.invalidate()`. Invalidation refreshes any frequency on its next draw. Render and frame groups share one snapshot across the renderer's participating materials and objects by default. Pass `false` as the third argument to retain separate snapshots for each object and material, or pass `true` to share a manual group's snapshot. Renderers keep independent snapshots. Use `values.bind(material)` for immediate live edits when the material does not need scheduled sampling.

Attach callbacks with `setShaderDrawHooks(material, hooks)` on a node material. On its first draw, the renderer calls `beforeFrame`, `beforeMaterial`, and `beforeObject`, then `frame`, `material`, and `object`. Each registered material gets its frame callbacks once per scene render call and its material callbacks once per viewport in that call. The object callbacks can set uniforms or texture bindings for the current draw. `afterObject` runs after the backend issues the draw command.

Callbacks receive the renderer, scene, viewport, source object and its ID, and current render item. The item is pooled. Read it during the callback. Pass `null` to detach the material’s callbacks.

Use `createShaderPropertyUpdates` as the object callback to bind live data to a shared material. A `ShaderUniformArray` declared in the graph can read flat per-object components through an `arrays` entry. Each named reader gets the draw context and can read nested application properties, node metadata, renderer settings or material properties. Uniform readers may return a number, a numeric array, or a vector or matrix with `toArray()`. Texture readers can return a texture or `null`.

```ts
setShaderDrawHooks(material, {
  object: createShaderPropertyUpdates({
    uniforms: {
      worldNormal: createShaderTransformReader("normal"),
      gain: () => settings.lighting.gain,
      offset: ({ object }) => object?.position.x ?? 0,
    },
    arrays: [{ array: weights, read: ({ object }) => object.metadata.weights }],
    textures: { decal: ({ objectId }) => decals.get(objectId ?? "") ?? null },
  }),
});
```

`createShaderTransformReader(member, source?)` binds a model transform to a uniform. An omitted source uses the submitted pose, including interpolation. An explicit scene node uses its current world transform. Vector members provide world position, view position, world scale and direction. Direction follows the positive Z basis of an ordinary object and the negative Z basis of an explicit camera. Matrix members provide world, inverse world, model-view, world normal and view normal transforms. The model-view product is evaluated in CPU precision before the uniform upload. The radius uses the drawn geometry’s base and morph vertices and the largest world-axis scale of the selected transform.

`ShaderMaterialProperties` reads a live `StandardMaterial` or `PointMaterial` into a surface graph. Call `read("roughness")`, `read("color")`, or another material member while authoring the graph. Install the binding's `update` callback as an object draw hook. It refreshes factors, native UV transforms and texture bindings on each draw, including map replacement or removal. Scalar reads use their material-specific channels, such as green for roughness and blue for metalness. Use `colorChannels`, `emissiveChannels` and `opacityChannels` for their full four-component texture results. A neutral texture supplies missing samples. Call `dispose()` on the bindings when the graph is retired.

```ts
const builder = new NodeMaterialBuilder();
const properties = new ShaderMaterialProperties(builder, surface);
const base = properties.read("color");
const roughness = properties.read("roughness");
builder.output.color = builder.vec4(base.multiply(roughness), 1);
const graph = builder.build();
setShaderDrawHooks(graph, { object: properties.update });
```

Pass a third options object for classic specular, emissive intensity, sprite rotation, line parameters, independent opacity and bump maps, or explicit shading normals. A standard material carries the sheen factor in its sheen color and the emissive intensity in its emissive color, so the optional multipliers default to one. The source selects the UV attribute, face mode and flat shading when the graph is built. Affine transforms, texture identities and scalar/color factors can change between draws. Infinite attenuation distance uses the maximum finite 32-bit shader value.

`readPhysical("roughness")` and `readPhysical("clearcoatRoughness")` apply the material maps, the 0.045 roughness floor and the screen-space geometric-normal variation. Pass `{ hasNormals: false }` for a geometry without normals to omit that variation. `readPhysical("anisotropy")` returns the mapped strength. `readPhysical("alphaT")` interpolates from squared roughness to 1 using squared anisotropy strength. `anisotropyT` and `anisotropyB` return the oriented tangent and bitangent in view space. These frame reads use authored tangents when available and otherwise derive the axes from position and UV gradients.

Use `read("refractionRatio")`, `read("environmentIntensity")`, and `read("environmentRotation")` for environment-driven shaders. Set `refractionRatio`, `environmentMap`, `environmentIntensity`, and `environmentRotation` in the material details. A material map uses its own strength and inverse rotation. A scene lighting texture supplies its rotation when the material has none bound. An empty scene retains the material rotation and the scene strength. Call `setEnvironmentLight(scene, null, intensity)` to set that strength without a cube.

For skinned meshes with node materials, the geometry's position, normal and tangent shader inputs follow each drawn skeleton. The position includes active bind-space morph targets before skinning. Normal and tangent xyz retain the magnitude of the weighted linear joint transform until the shader normalizes them. `ShaderVelocityBindings.readSkinned()` includes the last completed local vertex pose in motion vectors. Attach the binding's draw hooks as for rigid velocity.

Use `new ShaderMorphBindings(builder, geometry)` to blend the geometry's four native morph poses in surface shaders. Assign `morph.position().subtract(builder.attribute("position"))` to `output.positionOffset`. Use `morph.normal()` as the local normal, and `morph.color()` as the interpolated vertex color. Pass an RGBA expression to `morph.color(base)` to blend a different base color. Install `morph.hooks` with `setShaderDrawHooks` to bind the pose texture and read the active mesh's `MorphWeights` on each draw. For per-instance animation, pass a four-component instance attribute as the third constructor argument. Rebuild the bindings when changing pose layouts and call `morph.dispose()` after their final use.

`new ShaderInstanceBindings(builder, source)` accepts instance-rate column-major mat4 records in an `InterleavedStream` and optional RGB or RGBA `BufferAttribute` colors. Set `source.count` to draw an active prefix, or pass a function that selects a source for each object sharing the material. Assign `bindings.position().subtract(builder.attribute("position"))` to the vertex offset. Use `bindings.normal()`, `bindings.color()` and `bindings.previousPosition()` for transformed normals, instance tints and motion. Install `bindings.hooks` with `setShaderDrawHooks`; call `markDirty()` on edited streams and `bindings.dispose()` after their last draw.

For a node-material mesh, `builder.meshIndex("vertex")` and `builder.meshIndex("instance")` expose unsigned indices in both shader stages. Fragment reads preserve the primitive’s flat index. Use `builder.interpolate()` on a float conversion for a smooth varying. `setGeometryInstanceCount()` can also drive instancing directly from the index without an additional attribute stream.

### Batch shader inputs

`shaderBatchInputs(builder)` supplies a batched instance’s linear RGBA multiplier, stable unsigned 32-bit index, visible draw ordinal (`drawIndex`), and tangent postmultiplied by the instance’s linear transform. The draw ordinal follows the visible order for the current camera. A `BatchedMesh` provides the inputs used by its material, including when hiding instances, culling them per camera, or sorting their draws. The normal and position vertex streams already include the batch transform. The separate color is the instance multiplier alone, including its alpha. Source vertex colors and named attributes remain available independently in camera-specific geometry.
