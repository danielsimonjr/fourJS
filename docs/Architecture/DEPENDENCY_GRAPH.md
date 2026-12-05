<!-- repo-map:no-verification -->
<!-- GENERATED FILE -- do not edit by hand.
     Regenerate with `bun run graph`. -->

# fourjs-monorepo - Dependency Graph

**Version**: 0.0.0 | **Last Updated**: 2026-12-05

This document provides a comprehensive dependency graph of all files, components, imports, functions, and variables in the codebase.

---

## Table of Contents

1. [Overview](#overview)
2. [Package Dependencies](#package-dependencies)
3. [Packages/render webgpu Dependencies](#packages-render-webgpu-dependencies)
4. [Packages/text Dependencies](#packages-text-dependencies)
5. [Packages/math Dependencies](#packages-math-dependencies)
6. [Packages/ui Dependencies](#packages-ui-dependencies)
7. [Packages/serialization Dependencies](#packages-serialization-dependencies)
8. [Packages/render webgl Dependencies](#packages-render-webgl-dependencies)
9. [Packages/physics box2d Dependencies](#packages-physics-box2d-dependencies)
10. [Packages/physics physjs Dependencies](#packages-physics-physjs-dependencies)
11. [Packages/core Dependencies](#packages-core-dependencies)
12. [Packages/scene Dependencies](#packages-scene-dependencies)
13. [Packages/assets Dependencies](#packages-assets-dependencies)
14. [Packages/render Dependencies](#packages-render-dependencies)
15. [Packages/physics Dependencies](#packages-physics-dependencies)
16. [Packages/geometry Dependencies](#packages-geometry-dependencies)
17. [Packages/materials Dependencies](#packages-materials-dependencies)
18. [Packages/fourjs Dependencies](#packages-fourjs-dependencies)
19. [Packages/fourjs/text Dependencies](#packages-fourjs-text-dependencies)
20. [Packages/render canvas Dependencies](#packages-render-canvas-dependencies)
21. [Packages/particles Dependencies](#packages-particles-dependencies)
22. [Packages/diagnostics Dependencies](#packages-diagnostics-dependencies)
23. [Packages/physics soft Dependencies](#packages-physics-soft-dependencies)
24. [Packages/input Dependencies](#packages-input-dependencies)
25. [Packages/animation Dependencies](#packages-animation-dependencies)
26. [Packages/render svg Dependencies](#packages-render-svg-dependencies)
27. [Packages/motion Dependencies](#packages-motion-dependencies)
28. [Packages/physics rapier Dependencies](#packages-physics-rapier-dependencies)
29. [Dependency Matrix](#dependency-matrix)
30. [Circular Dependency Analysis](#circular-dependency-analysis)
31. [Visual Dependency Graph](#visual-dependency-graph)
32. [Summary Statistics](#summary-statistics)

---

<a id="overview"></a>
## Overview

The codebase is organized into the following modules:

- **packages/render-webgpu**: 68 files
- **packages/text**: 10 files
- **packages/math**: 44 files
- **packages/ui**: 16 files
- **packages/serialization**: 9 files
- **packages/render-webgl**: 66 files
- **packages/physics-box2d**: 4 files
- **packages/physics-physjs**: 3 files
- **packages/core**: 20 files
- **packages/scene**: 34 files
- **packages/assets**: 149 files
- **packages/render**: 188 files
- **packages/physics**: 26 files
- **packages/geometry**: 107 files
- **packages/materials**: 90 files
- **packages/fourjs**: 254 files
- **packages/fourjs/text**: 1 file
- **packages/render-canvas**: 6 files
- **packages/particles**: 9 files
- **packages/diagnostics**: 13 files
- **packages/physics-soft**: 4 files
- **packages/input**: 23 files
- **packages/animation**: 33 files
- **packages/render-svg**: 8 files
- **packages/motion**: 30 files
- **packages/physics-rapier**: 8 files

---

<a id="package-dependencies"></a>
## Package Dependencies

| Package | Depends On | Files (Active) | Files (Dormant) |
|---------|------------|----------------|-----------------|
| `@fourjs/render-webgpu` (`packages/render-webgpu/`) | `@fourjs/render`, `@fourjs/core`, `@fourjs/math`, `@fourjs/scene`, `@fourjs/materials`, `@fourjs/geometry` | 68 | 0 |
| `@fourjs/text` (`packages/text/`) | `@fourjs/geometry`, `@fourjs/core` | 10 | 9 |
| `@fourjs/math` (`packages/math/`) | (none) | 44 | 0 |
| `@fourjs/ui` (`packages/ui/`) | `@fourjs/core`, `@fourjs/math`, `@fourjs/input`, `@fourjs/scene`, `@fourjs/text` | 16 | 0 |
| `@fourjs/serialization` (`packages/serialization/`) | `@fourjs/core`, `@fourjs/math`, `@fourjs/scene` | 9 | 0 |
| `@fourjs/render-webgl` (`packages/render-webgl/`) | `@fourjs/render`, `@fourjs/math`, `@fourjs/core`, `@fourjs/scene`, `@fourjs/geometry` | 66 | 0 |
| `@fourjs/physics-box2d` (`packages/physics-box2d/`) | `@fourjs/core`, `@fourjs/math`, `@fourjs/physics` | 4 | 0 |
| `@fourjs/physics-physjs` (`packages/physics-physjs/`) | `@fourjs/core`, `@fourjs/math`, `@fourjs/physics` | 3 | 0 |
| `@fourjs/core` (`packages/core/`) | (none) | 20 | 0 |
| `@fourjs/scene` (`packages/scene/`) | `@fourjs/core`, `@fourjs/math` | 34 | 0 |
| `@fourjs/assets` (`packages/assets/`) | `@fourjs/core` | 149 | 0 |
| `@fourjs/render` (`packages/render/`) | `@fourjs/materials`, `@fourjs/scene`, `@fourjs/math`, `@fourjs/core`, `@fourjs/geometry` | 188 | 0 |
| `@fourjs/physics` (`packages/physics/`) | `@fourjs/math`, `@fourjs/core`, `@fourjs/motion`, `@fourjs/scene` | 26 | 0 |
| `@fourjs/geometry` (`packages/geometry/`) | `@fourjs/math`, `@fourjs/core` | 107 | 0 |
| `@fourjs/materials` (`packages/materials/`) | `@fourjs/core`, `@fourjs/math` | 90 | 0 |
| `fourJS` (`packages/fourjs/`) | `@fourjs/animation`, `@fourjs/assets`, `@fourjs/math`, `@fourjs/scene`, `@fourjs/materials`, `@fourjs/render`, `@fourjs/text`, `@fourjs/geometry`, `@fourjs/motion`, `@fourjs/diagnostics`, `@fourjs/physics`, `@fourjs/serialization`, `@fourjs/ui`, `@fourjs/core`, `@fourjs/render-webgl`, `@fourjs/render-webgpu`, `@fourjs/physics-soft`, `@fourjs/input`, `@fourjs/render-svg`, `@fourjs/particles`, `@fourjs/physics-rapier`, `@fourjs/physics-box2d`, `@fourjs/physics-physjs`, `@fourjs/render-canvas` | 255 | 5 |
| `@fourjs/render-canvas` (`packages/render-canvas/`) | `@fourjs/math`, `@fourjs/render`, `@fourjs/core`, `@fourjs/scene` | 6 | 0 |
| `@fourjs/particles` (`packages/particles/`) | `@fourjs/math`, `@fourjs/scene`, `@fourjs/core` | 9 | 0 |
| `@fourjs/diagnostics` (`packages/diagnostics/`) | `@fourjs/core`, `@fourjs/math` | 13 | 1 |
| `@fourjs/physics-soft` (`packages/physics-soft/`) | `@fourjs/core`, `@fourjs/motion`, `@fourjs/geometry`, `@fourjs/math`, `@fourjs/scene` | 4 | 0 |
| `@fourjs/input` (`packages/input/`) | `@fourjs/math`, `@fourjs/scene`, `@fourjs/core`, `@fourjs/geometry` | 23 | 0 |
| `@fourjs/animation` (`packages/animation/`) | `@fourjs/math`, `@fourjs/core`, `@fourjs/scene`, `@fourjs/motion` | 33 | 0 |
| `@fourjs/render-svg` (`packages/render-svg/`) | `@fourjs/math`, `@fourjs/render`, `@fourjs/core` | 8 | 0 |
| `@fourjs/motion` (`packages/motion/`) | `@fourjs/math`, `@fourjs/core`, `@fourjs/scene` | 30 | 0 |
| `@fourjs/physics-rapier` (`packages/physics-rapier/`) | `@fourjs/core`, `@fourjs/math`, `@fourjs/physics` | 8 | 0 |
| `@fourjs-tools/docs` (`tools/docs/`) | (none) | 0 | 0 |

### Package Dependency Diagram

```mermaid
graph LR
    P0[packages/render-webgpu]
    P1[packages/text]
    P2[packages/math]
    P3[packages/ui]
    P4[packages/serialization]
    P5[packages/render-webgl]
    P6[packages/physics-box2d]
    P7[packages/physics-physjs]
    P8[packages/core]
    P9[packages/scene]
    P10[packages/assets]
    P11[packages/render]
    P12[packages/physics]
    P13[packages/geometry]
    P14[packages/materials]
    P15[packages/fourjs]
    P16[packages/render-canvas]
    P17[packages/particles]
    P18[packages/diagnostics]
    P19[packages/physics-soft]
    P20[packages/input]
    P21[packages/animation]
    P22[packages/render-svg]
    P23[packages/motion]
    P24[packages/physics-rapier]
    P25[tools/docs]
    P0 --> P11
    P0 --> P8
    P0 --> P2
    P0 --> P9
    P0 --> P14
    P0 --> P13
    P1 --> P13
    P1 --> P8
    P3 --> P8
    P3 --> P2
    P3 --> P20
    P3 --> P9
    P3 --> P1
    P4 --> P8
    P4 --> P2
    P4 --> P9
    P5 --> P11
    P5 --> P2
    P5 --> P8
    P5 --> P9
    P5 --> P13
    P6 --> P8
    P6 --> P2
    P6 --> P12
    P7 --> P8
    P7 --> P2
    P7 --> P12
    P9 --> P8
    P9 --> P2
    P10 --> P8
    P11 --> P14
    P11 --> P9
    P11 --> P2
    P11 --> P8
    P11 --> P13
    P12 --> P2
    P12 --> P8
    P12 --> P23
    P12 --> P9
    P13 --> P2
    P13 --> P8
    P14 --> P8
    P14 --> P2
    P15 --> P21
    P15 --> P10
    P15 --> P2
    P15 --> P9
    P15 --> P14
    P15 --> P11
    P15 --> P1
    P15 --> P13
    P15 --> P23
    P15 --> P18
    P15 --> P12
    P15 --> P4
    P15 --> P3
    P15 --> P8
    P15 --> P5
    P15 --> P0
    P15 --> P19
    P15 --> P20
    P15 --> P22
    P15 --> P17
    P15 --> P24
    P15 --> P6
    P15 --> P7
    P15 --> P16
    P16 --> P2
    P16 --> P11
    P16 --> P8
    P16 --> P9
    P17 --> P2
    P17 --> P9
    P17 --> P8
    P18 --> P8
    P18 --> P2
    P19 --> P8
    P19 --> P23
    P19 --> P13
    P19 --> P2
    P19 --> P9
    P20 --> P2
    P20 --> P9
    P20 --> P8
    P20 --> P13
    P21 --> P2
    P21 --> P8
    P21 --> P9
    P21 --> P23
    P22 --> P2
    P22 --> P11
    P22 --> P8
    P23 --> P2
    P23 --> P8
    P23 --> P9
    P24 --> P8
    P24 --> P2
    P24 --> P12
```

---

<a id="packages-render-webgpu-dependencies"></a>

## Packages/render webgpu Dependencies

### `packages/render-webgpu/src/wgpu-variance-shadows.ts` - wgpu-variance-shadows module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-shadow.js` | `installVarianceShadowWgsl` | Import |

**Exports:**
- Functions: `registerWebgpuVarianceShadows`

---

### `packages/render-webgpu/src/wgpu-shadow.ts` - §69's shadow tier on WebGPU (WP-R1.7): the depth-only caster module, the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `SHADOW_CUBE_FACES, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-ies-registry.js` | `wgpuClusters, wgpuIes, wgpuProbeGrid` | Import |
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice, GpuSampler` | Import |
| `./wgpu-bindings.js` | `DRAW_UNIFORM_WGSL` | Import |
| `./wgpu-lights.js` | `LIGHTS_BIND_GROUP_INDEX, LIGHT_BINDING_BYTES, HEMISPHERE_UNIFORM_MEMBERS_WGSL, LIGHT_UNIFORM_BYTES, LIGHT_UNIFORM_MEMBERS_WGSL, LIGHT_UNIFORM_STRIDE_BYTES, ENVIRONMENT_ENTRIES` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, POSITION_SHADER_LOCATION, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Functions: `createShadowLightsBindGroupLayout`, `createShadowSampler`, `installVarianceShadowWgsl`, `writeShadowUniforms`
- Constants: `SHADOW_MATRIX_OFFSET`, `SHADOW_PARAMS_OFFSET`, `SHADOW_LEGACY_UNIFORM_BYTES`, `SHADOW_CASCADE_MATRIX_OFFSET`, `SHADOW_SPOT_MATRIX_OFFSET`, `SHADOW_CASCADE_SPLITS_OFFSET`, `SHADOW_VIEW_DEPTH_OFFSET`, `SHADOW_ATLAS_OFFSET`, `SHADOW_INFO_OFFSET`, `SHADOW_PUNCTUAL_SLOT_OFFSET`, `SHADOW_PUNCTUAL_PARAMS_OFFSET`, `SHADOW_PUNCTUAL_RANGE_OFFSET`, `SHADOW_LIGHT_UNIFORM_BYTES`, `SHADOW_MAP_BINDING`, `SHADOW_SAMPLER_BINDING`, `SHADOW_LIGHT_UNIFORM_WGSL`, `SHADOW_FACTOR_WGSL`, `SHADOW_SHADER_SOURCE`, `SHADOW_UNIFORM_SPARE_BYTES`

---

### `packages/render-webgpu/src/webgpu-renderer.ts` - Draws fourJS scenes with WebGPU (§61, §62 backend 1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `getSceneBackgroundColor, countDraw` |
| `@fourjs/render` | `ShadowMapCapture` |
| `@fourjs/render` | `isViewMirrored, renderItemFace, orderedTransparentFaces` |
| `@fourjs/core` | `DEV, EventEmitter, FourError, devWarnOnce` |
| `@fourjs/math` | `Frustum, writeNormalMatrixOrIdentity, Matrix4, Rectangle2` |
| `@fourjs/render` | `COLOR_GRADE_DEFAULTS, RenderTarget, TransmissionCapture, buildInterpolatedRenderList, buildRenderList, getCubeBackgroundSettings, getSceneTextureBackground, getSceneFog, packViewFog, copyCameraProjection, getEnvironmentLight, buildViewRenderList, MAX_SKINNING_JOINTS, MAX_TEXTURE_SKINNING_JOINTS, SKIN_PALETTE_TEXELS_PER_JOINT, SKIN_PALETTE_TEXTURE_WIDTH, MAX_SHADOWED_PUNCTUAL_LIGHTS, MAX_SHADOW_CASCADES, collectSceneLights, unionViewLayerMask, ShadowAtlasRefresh, createSceneLights, isRenderTargetTexture, isSkinnedLitItem, isSkinnedUnlitItem, intersectScissor, validateReadbackRegion, EffectRenderPass, InstancedRun, RenderBatch, PickingService, RenderInterpolation, RenderItem, RenderStatistics, Renderer, beginShaderDrawUpdates, RendererCapabilities, RendererResourceAllocations, RendererEventMap, RendererOptions, ScissorRect, TONE_MAPPING_OPERATORS` |
| `@fourjs/scene` | `Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./counted-compute-kernel.js` | `createCountedComputeKernel, CountedComputeKernel, CountedComputeKernelOptions` | Import |
| `./wgpu-pipeline-cache.js` | `materialBlend` | Import |
| `./wgpu-depth-bias.js` | `polygonBias` | Import |
| `./wgpu-multisample.js` | `targetColorAttachment, targetPipeline, multisampleScenePass` | Import |
| `./wgpu-fog.js` | `FOG_OFFSET, FOG_BINDING_BYTES` | Import |
| `./wgpu-ies-registry.js` | `wgpuClusters, wgpuIes, wgpuProbeGrid` | Import |
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./visibility-target.js` | `webgpuVisibilityTarget` | Import |
| `./wgpu-cube-background.js` | `WgpuCubeBackground, textureBackgroundSource` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_TEXTURE_USAGE, UNIFORM_STRIDE_BYTES, Gpu, GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuCanvasContext, GpuCommandEncoder, GpuDevice, GpuRenderPassEncoder, GpuRenderPipeline, GpuSampler, GpuTexture, GpuTextureView, WebgpuCanvas` | Import |
| `./wgpu-bindings.js` | `DRAW_COLOR_OFFSET, DRAW_MODEL_OFFSET, DRAW_NORMAL_OFFSET, DRAW_VIEW_PROJECTION_OFFSET, MAP_BIND_GROUP_INDEX, createDrawBindGroupLayout, createSurfaceBindGroupLayout` | Import |
| `./wgpu-cutout.js` | `writeCutoutUvRows` | Import |
| `./wgpu-batch.js` | `WgpuRenderBatching` | Import (type-only) |
| `./wgpu-effect.js` | `EFFECT_BIND_GROUP_INDEX, EFFECT_PASS_VERTEX_COUNT, EFFECT_UNIFORM_BYTES, createEffectBindGroupLayout, WgpuEffectKind` | Import |
| `./wgpu-geometry.js` | `geometryTopology, submitMeshDraw, CacheableGeometry, WgpuGeometryCache, WgpuGeometryRecord` | Import |
| `./wgpu-gpu-timer.js` | `WgpuGpuTimer` | Import |
| `./wgpu-lights.js` | `LIGHTS_BIND_GROUP_INDEX, LIGHT_BINDING_BYTES, LIGHT_UNIFORM_STRIDE_BYTES, LIGHT_UNIFORM_STRIDE_FLOATS, SHADED_MAP_BIND_GROUP_INDEX, SHADED_MR_BIND_GROUP_INDEX, createLightsBindGroupLayout, writeLightUniforms` | Import |
| `./wgpu-compute.js` | `WgpuComputeCache, createComputeBuffer, readComputeBufferBytes, writeComputeBuffer, ComputeBufferOptions, ComputePassDescriptor, WgpuComputeBuffer` | Import |
| `./wgpu-readback-buffer.js` | `ComputeReadbackOptions, WgpuReadbackBuffer` | Import (type-only) |
| `./wgpu-particles.js` | `PARTICLE_MODEL_OFFSET, PARTICLE_PROJECTION_OFFSET, PARTICLE_VIEW_OFFSET, WgpuParticleCache, createParticleBindGroupLayout, WgpuParticleRecord` | Import |
| `./wgpu-particle-simulation.js` | `ParticleDepthSource, WgpuParticleSimulation, WgpuParticleSimulationOptions` | Import |
| `./wgpu-pipeline-cache.js` | `WgpuPipelineCache, materialDepthTest, WgpuPipelineDescriptor` | Import |
| `./wgpu-pipeline-memo.js` | `WgpuPipelineMemo, createPipelineRequest` | Import |
| `./wgpu-storage-texture.js` | `WgpuStorageTexture, StorageTextureOptions` | Import |
| `./wgpu-readback.js` | `readTexturePixels, readbackBytesPerRow` | Import |
| `./wgpu-render-target.js` | `RENDER_TARGET_COLOR_FORMAT, RENDER_TARGET_DEPTH_TEXTURE_FORMAT, WgpuRenderTargetCache, WgpuTransientTargetPool, WgpuRenderTargetRecord` | Import |
| `./wgpu-standard.js` | `STANDARD_EMISSIVE_OFFSET, STANDARD_MORPH_WEIGHTS_OFFSET, STANDARD_SURFACE_OFFSET, STANDARD_COAT_OFFSET, STANDARD_UNIFORM_BYTES, STANDARD_UV_UNIFORM_BYTES, createStandardBindGroupLayout` | Import |
| `./wgpu-sprite.js` | `createSpriteBindGroupLayout` | Import |
| `./wgpu-shadow.js` | `SHADOW_LIGHT_UNIFORM_BYTES, SHADOW_MAP_BINDING, SHADOW_SAMPLER_BINDING, createShadowLightsBindGroupLayout, createShadowSampler, writeShadowUniforms` | Import |
| `./wgpu-stencil.js` | `CLEAR_STENCIL, applyStencilReference, frameWantsStencil, stencilDescriptor` | Import |
| `./wgpu-texture.js` | `WgpuTextureCache, supportedCompressedFormats, WgpuCacheableTexture, WgpuTextureRecord` | Import |
| `./wgpu-node-registry.js` | `resolveWebgpuNodeMaterialPipelineFactory, WgpuNodeFrameState, WgpuNodeMaterialPipelines` | Import |
| `./wgpu-picking-registry.js` | `resolvePickingServiceFactory, PickingRendererHost` | Import |
| `./wgpu-skinning-registry.js` | `resolveSkinningPipelineFactory, SkinnedPrograms, SkinningPipelineHost, WgpuSkinnedDrawDescriptor` | Import |
| `./wgpu-surface-group.js` | `WgpuSurfaceGroupCache, SurfaceSources` | Import |
| `./wgpu-unlit.js` | `CLEAR_VERTEX_COUNT, DRAW_MORPH_WEIGHT_OFFSET, DRAW_MORPH_WEIGHTS_OFFSET, morphHasNormals, morphTargetCount, morphVariant, WgpuMorph` | Import |

**Exports:**
- Classes: `WebgpuRenderer`
- Functions: `hostGpu`

---

### `packages/render-webgpu/src/wgpu-cutout.ts` - wgpu-cutout module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-depth.js` | `forwardClipZ` | Import |
| `./wgpu-bindings.js` | `MAP_BINDING_WGSL` | Import |
| `./wgpu-unlit.js` | `COLOR_BUFFER_LAYOUT, POSITION_BUFFER_LAYOUT, UV_BUFFER_LAYOUT, FRAGMENT_ENTRY_POINT, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Functions: `cutoutVertexLayouts`, `cutoutShaderSource`, `writeCutoutUvRows`

---

### `packages/render-webgpu/src/shader-compute-class.ts` - The WGSL spellings of r187's three compute node classes —

**Exports:**
- Classes: `ShaderComputeElement`, `ShaderAtomicFunctionNode`, `ShaderBarrierNode`, `ShaderWorkgroupInfoNode`
- Types: `ShaderComputeElementType`, `ShaderBarrierScope`
- Functions: `shaderComputeLiteral`

---

### `packages/render-webgpu/src/wgpu-compute.ts` - §82's GPU compute on the WebGPU backend (WP-R1.8) — compute pipelines, bind

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `shaderStorageStride, NodeMaterial` |
| `@fourjs/core` | `FourError` |
| `@fourjs/render` | `COMPUTE_ENTRY_POINT, ComputeBinding, ComputeBindingAccess, ComputeBuffer, ComputePassDescriptor` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-storage-texture.js` | `WgpuStorageTexture, StorageTextureOptions` | Import |
| `./wgpu-readback-buffer.js` | `WgpuReadbackBuffer, ComputeReadbackOptions` | Import |
| `./wgpu-compute-storage.js` | `bindNodeStorage` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBindGroupLayout, GpuBindGroupLayoutEntry, GpuBindGroupEntry, GpuTextureView, GpuCommandEncoder, GpuComputePipeline, GpuComputePipelineDescriptor, GpuDevice, GpuPipelineLayout, GpuShaderModule, GpuBuffer` | Import |

**Exports:**
- Classes: `WgpuComputeBuffer`, `WgpuComputeCache`
- Interfaces: `ComputeBufferOptions`, `StorageAttributeDescriptor`, `StorageAttributeUploadLayout`, `ParticleSimulationField`, `ParticleSimulationFieldParams`
- Functions: `storageAttributeGpuByteLength`, `encodeStorageAttributeUpload`, `decodeStorageAttributeReadback`, `createComputeBuffer`, `writeComputeBuffer`, `readComputeBufferBytes`, `writeParticleSimulationParams`, `particleIntegratorWorkgroups`
- Constants: `PARTICLE_INTEGRATOR_WORKGROUP_SIZE`, `PARTICLE_SIMULATION_MAX_FIELDS`, `PARTICLE_SIMULATION_HEADER_FLOATS`, `PARTICLE_SIMULATION_FIELD_FLOATS`, `PARTICLE_SIMULATION_PARAMS_FLOATS`, `PARTICLE_FIELD_KIND`, `PARTICLE_INTEGRATOR_SHADER_SOURCE`, `PARTICLE_DEPTH_COLLIDE_SHADER_SOURCE`

---

### `packages/render-webgpu/src/webgpu-device.ts` - The WebGPU surface this backend touches, described structurally (§61, §62).

**Exports:**
- Interfaces: `GpuDeviceLostInfo`, `GpuQuerySet`, `GpuBuffer`, `GpuTextureViewDescriptor`, `GpuTexture`, `GpuComputePipelineDescriptor`, `GpuComputePassEncoder`, `GpuVertexBufferLayout`, `GpuBlendState`, `GpuBlendComponent`, `GpuRenderPipelineDescriptor`, `GpuStencilFaceState`, `GpuRenderPassDescriptor`, `GpuRenderPassEncoder`, `GpuCommandEncoder`, `GpuQueue`, `GpuSamplerDescriptor`, `GpuBufferDescriptor`, `GpuTextureDescriptor`, `GpuBindGroupLayoutEntry`, `GpuBufferBinding`, `GpuBindGroupEntry`, `GpuDevice`, `GpuAdapter`, `Gpu`, `GpuCanvasContext`, `WebgpuCanvas`
- Types: `GpuTextureView`, `GpuSampler`, `GpuShaderModule`, `GpuBindGroupLayout`, `GpuPipelineLayout`, `GpuBindGroup`, `GpuRenderPipeline`, `GpuComputePipeline`, `GpuCommandBuffer`
- Constants: `GPU_BUFFER_USAGE`, `GPU_MAP_MODE`, `GPU_TEXTURE_USAGE`, `GPU_SHADER_STAGE`, `UNIFORM_STRIDE_BYTES`

---

### `packages/render-webgpu/src/external-texture.ts` - external-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `ExternalTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuDevice, GpuTexture` | Import (type-only) |
| `./wgpu-bindings.js` | `createTextureBindGroupLayout, MAP_TEXTURE_BINDING, MAP_SAMPLER_BINDING` | Import |

**Exports:**
- Functions: `importWebgpuTexture`

---

### `packages/render-webgpu/src/wgpu-lights.ts` - The frame's lighting as **one uniform buffer** (§68, WP-R1.5), plus the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `MAX_LIGHT_SLOTS, MAX_PUNCTUAL_LIGHTS, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-ies-registry.js` | `wgpuClusters, wgpuIes, wgpuProbeGrid` | Import |
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice` | Import |
| `./wgpu-bindings.js` | `MAP_SAMPLER_BINDING, MAP_TEXTURE_BINDING` | Import |

**Exports:**
- Functions: `createLightsBindGroupLayout`, `shadedMrBindingWgsl`, `writeLightUniforms`
- Constants: `LIGHTS_BIND_GROUP_INDEX`, `SHADED_MAP_BIND_GROUP_INDEX`, `SHADED_MR_BIND_GROUP_INDEX`, `LIGHT_AMBIENT_OFFSET`, `LIGHT_DIRECTION_OFFSET`, `LIGHT_COLOR_OFFSET`, `LIGHT_CAMERA_OFFSET`, `LIGHT_COUNTS_OFFSET`, `LIGHT_PUNCTUAL_POSITION_OFFSET`, `LIGHT_PUNCTUAL_COLOR_OFFSET`, `LIGHT_PUNCTUAL_DIRECTION_OFFSET`, `LIGHT_PUNCTUAL_PARAMS_OFFSET`, `LIGHT_UNIFORM_BYTES`, `LIGHT_UNIFORM_FLOATS`, `HEMISPHERE_SKY_OFFSET`, `HEMISPHERE_GROUND_OFFSET`, `HEMISPHERE_UP_OFFSET`, `LIGHT_BINDING_BYTES`, `LIGHT_UNIFORM_STRIDE_BYTES`, `LIGHT_UNIFORM_STRIDE_FLOATS`, `ENVIRONMENT_ENTRIES`, `LIGHT_UNIFORM_MEMBERS_WGSL`, `HEMISPHERE_UNIFORM_MEMBERS_WGSL`, `LIGHT_UNIFORM_WGSL`, `HEMISPHERE_IRRADIANCE_WGSL`, `PUNCTUAL_PROFILE_WGSL`, `PUNCTUAL_LIGHT_WGSL`, `SHADED_MAP_BINDING_WGSL`, `SHADED_MR_BINDING_WGSL`

---

### `packages/render-webgpu/src/visibility-target.ts` - visibility-target module

**Exports:**
- Constants: `webgpuVisibilityTarget`

---

### `packages/render-webgpu/src/camera-depth.ts` - camera-depth module

**Exports:**
- Functions: `cameraDepthShader`
- Constants: `forwardClipZ`, `forwardFogZ`

---

### `packages/render-webgpu/src/wgpu-surface-group.ts` - The standard family's surface bind groups (WP-W4.2): the group from

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `isRenderTargetTexture, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_TEXTURE_USAGE, GpuBindGroup, GpuBindGroupLayout, GpuDevice, GpuSampler, GpuTexture, GpuTextureView` | Import |
| `./wgpu-bindings.js` | `SURFACE_EMISSIVE_BINDING, SURFACE_COAT_BINDING, SURFACE_COAT_SAMPLER, SURFACE_SPECULAR_INTENSITY_BINDING, SURFACE_SPECULAR_COLOR_BINDING, SURFACE_SPECULAR_INTENSITY_SAMPLER, SURFACE_SPECULAR_COLOR_SAMPLER, SURFACE_MR_BINDING, SURFACE_NORMAL_BINDING, SURFACE_OCCLUSION_BINDING, SURFACE_SAMPLER_BINDING` | Import |
| `./wgpu-standard.js` | `SURFACE_DEFAULT_TEXELS` | Import |
| `./wgpu-render-target.js` | `WgpuRenderTargetCache` | Import (type-only) |
| `./wgpu-texture.js` | `WgpuCacheableTexture, WgpuTextureCache` | Import (type-only) |

**Exports:**
- Classes: `WgpuSurfaceGroupCache`
- Interfaces: `SurfaceSources`

---

### `packages/render-webgpu/src/wgpu-skinning-registry.ts` - The skinning pipeline's registration slot (§54, §62; RFC 0003) — the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuBindGroup, GpuBindGroupLayout, GpuDevice, GpuRenderPipeline` | Import (type-only) |
| `./wgpu-pipeline-cache.js` | `WgpuDepthTest, WgpuPipelineDescriptor, WgpuStencilDescriptor` | Import (type-only) |

**Exports:**
- Interfaces: `SkinningPipelineHost`, `WgpuSkinnedDrawDescriptor`, `WgpuSkinnedShadowDescriptor`, `SkinnedUnlitPipeline`, `SkinnedLitPipeline`, `SkinnedPrograms`, `SkinningPipelineFactory`
- Functions: `setSkinningPipelineFactory`, `resolveSkinningPipelineFactory`, `clearRegisteredSkinningPipeline`

---

### `packages/render-webgpu/src/target-resources.ts` - target-resources module

**Exports:**
- Constants: `webgpuTargetResources`

---

### `packages/render-webgpu/src/wgpu-standard.ts` - The metallic-roughness pipeline in hand-written WGSL (§57

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `GGX_ENERGY_WORDS, woodShaders` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alpha-hash.js` | `ALPHA_HASH_WGSL` | Import |
| `./wgpu-iridescence.js` | `IRIDESCENCE_WGSL` | Import |
| `./wgpu-ies-registry.js` | `wgpuClusters, wgpuIes, wgpuProbeGrid` | Import |
| `./wgpu-bindings.js` | `SURFACE_EMISSIVE_BINDING, SURFACE_COAT_BINDING, SURFACE_COAT_SAMPLER, SURFACE_SPECULAR_INTENSITY_BINDING, SURFACE_SPECULAR_COLOR_BINDING, SURFACE_SPECULAR_INTENSITY_SAMPLER, SURFACE_SPECULAR_COLOR_SAMPLER, SURFACE_MR_BINDING, SURFACE_NORMAL_BINDING, SURFACE_OCCLUSION_BINDING, SURFACE_SAMPLER_BINDING` | Import |
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice` | Import |
| `./wgpu-lights.js` | `LIGHT_UNIFORM_WGSL, HEMISPHERE_IRRADIANCE_WGSL, PUNCTUAL_LIGHT_WGSL, SHADED_MAP_BIND_GROUP_INDEX, SHADED_MAP_BINDING_WGSL, SHADED_MR_BIND_GROUP_INDEX, shadedMrBindingWgsl` | Import |
| `./wgpu-lit.js` | `shadedVertexStageWgsl` | Import |
| `./wgpu-shadow.js` | `SHADOW_FACTOR_WGSL, SHADOW_LIGHT_UNIFORM_WGSL` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, morphTargetCount, WgpuMorph` | Import |

**Exports:**
- Interfaces: `SurfaceMaps`
- Functions: `surfaceBindingWgsl`, `createStandardBindGroupLayout`, `standardShaderSource`
- Constants: `NO_SURFACE_MAPS`, `SURFACE_DEFAULT_TEXELS`, `STANDARD_SURFACE_TANGENT_WGSL`, `MAPPED_NORMAL_WGSL`, `STANDARD_VIEW_PROJECTION_OFFSET`, `STANDARD_MODEL_OFFSET`, `STANDARD_BASE_COLOR_OFFSET`, `STANDARD_NORMAL_OFFSET`, `STANDARD_EMISSIVE_OFFSET`, `STANDARD_SURFACE_OFFSET`, `STANDARD_UNIFORM_BYTES`, `STANDARD_COAT_OFFSET`, `STANDARD_UV_UNIFORM_BYTES`, `STANDARD_UNIFORM_WGSL`, `MORPH_STANDARD_UNIFORM_WGSL`, `MORPH_N_STANDARD_UNIFORM_WGSL`, `STANDARD_MORPH_WEIGHTS_OFFSET`, `STANDARD_DIRECT_LOBE_WGSL`

---

### `packages/render-webgpu/src/wgpu-depth-bias.ts` - wgpu-depth-bias module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `PolygonOffset` |

**Exports:**
- Functions: `polygonBias`, `biasKey`, `biasState`

---

### `packages/render-webgpu/src/wgpu-probe-grid-shader.ts` - wgpu-probe-grid-shader module

**Exports:**
- Constants: `probeGridWgsl`

---

### `packages/render-webgpu/src/gpu-sort.ts` - gpu-sort module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `ComputeBuffer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |
| `./wgpu-compute.js` | `WgpuComputeBuffer` | Import (type-only) |

**Exports:**
- Classes: `WebgpuBitonicSort`, `WebgpuCountingSort`
- Functions: `countingSortIndices`

---

### `packages/render-webgpu/src/wgpu-picking-registry.ts` - The picking pipeline's registration slot (§71, §62; RFC 0005) — the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `PickingService` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-texture.js` | `WgpuCacheableTexture` | Import (type-only) |
| `./webgpu-device.js` | `GpuBindGroup, GpuBindGroupLayout, GpuDevice` | Import (type-only) |
| `./wgpu-geometry.js` | `WgpuGeometryCache` | Import (type-only) |
| `./wgpu-particles.js` | `WgpuParticleCache` | Import (type-only) |
| `./wgpu-render-target.js` | `WgpuRenderTargetCache` | Import (type-only) |

**Exports:**
- Interfaces: `PickingRendererHost`, `PickingServiceFactory`
- Functions: `setPickingServiceFactory`, `resolvePickingServiceFactory`, `clearRegisteredPickingPipeline`

---

### `packages/render-webgpu/src/wgpu-pipeline-cache.ts` - The lazy, descriptor-keyed render-pipeline cache (§4.2 of the R-1 plan).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `PolygonOffset` |
| `@fourjs/render` | `BlendMode, RenderItemStencil` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-material-face.js` | `wgpuPrimitive` | Import |
| `./wgpu-depth-bias.js` | `biasKey, biasState` | Import |
| `./wgpu-multisample.js` | `createTargetPipeline` | Import |
| `./camera-depth.js` | `cameraDepthShader` | Import |
| `./wgpu-fog.js` | `withSceneFog` | Import |
| `./webgpu-device.js` | `GpuBindGroupLayout, GpuBlendState, GpuDevice, GpuPipelineLayout, GpuRenderPipeline, GpuShaderModule, GpuStencilFaceState, GpuVertexBufferLayout` | Import |
| `./wgpu-batch.js` | `batchVertexBufferLayout` | Import |
| `./wgpu-effect.js` | `effectShaderSource, WgpuEffectKind` | Import |
| `./wgpu-lit.js` | `litShaderSource, shadedVertexBufferLayouts` | Import |
| `./wgpu-particles.js` | `PARTICLE_GPU_VERTEX_BUFFER_LAYOUTS, PARTICLE_SHADER_SOURCE, PARTICLE_VERTEX_BUFFER_LAYOUTS` | Import |
| `./wgpu-cutout.js` | `cutoutVertexLayouts, cutoutShaderSource` | Import |
| `./wgpu-shadow.js` | `SHADOW_SHADER_SOURCE` | Import |
| `./wgpu-sprite.js` | `SPRITE_SHADER_SOURCE` | Import |
| `./wgpu-standard.js` | `NO_SURFACE_MAPS, standardShaderSource, SurfaceMaps` | Import |
| `./wgpu-unlit.js` | `clearShaderSource, FRAGMENT_ENTRY_POINT, POSITION_BUFFER_LAYOUT, UV_BUFFER_LAYOUT, VERTEX_ENTRY_POINT, unlitShaderSource, unlitVertexBufferLayouts, WgpuMorph` | Import |

**Exports:**
- Classes: `WgpuPipelineCache`
- Interfaces: `WgpuStencilDescriptor`, `WgpuBatchStream`, `WgpuPipelineDescriptor`
- Types: `WgpuDepthTest`, `WgpuPipelineKind`
- Functions: `blendStateFor`, `blendKey`, `materialBlend`, `materialDepthTest`, `depthKey`, `depthCompareFor`, `pipelineKey`, `stencilStateFor`

---

### `packages/render-webgpu/src/wgpu-standard-clusters.ts` - wgpu-standard-clusters module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `packStandardLightClusters, StandardLightClusterOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBuffer, GpuDevice` | Import |
| `./wgpu-ies-registry.js` | `setWgpuClusters` | Import |

**Exports:**
- Functions: `registerWebgpuStandardLightClusters`

---

### `packages/render-webgpu/src/wgpu-batch.ts` - §65 batching for the WebGPU backend — the GPU half of `@fourjs/render`'s

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/render` | `INSTANCE_FLOATS, RenderBatcher, BatchAtlasStatistics, InstancedRun, RenderBatch, RenderBatchOptions, RenderItem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GpuBuffer, GpuDevice, GpuRenderPassEncoder, GpuVertexBufferLayout` | Import |
| `./wgpu-unlit.js` | `COLOR_SHADER_LOCATION, POSITION_SHADER_LOCATION, UV_SHADER_LOCATION` | Import |

**Exports:**
- Classes: `WgpuBatching`
- Interfaces: `WgpuRenderBatching`
- Functions: `batchVertexBufferLayout`, `createWgpuBatching`

---

### `packages/render-webgpu/src/wgpu-readback.ts` - `readPixels`' mechanism: `copyTextureToBuffer` + `mapAsync` (WP-R1.6; §61,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `decodeFloat16, expandNormalizedTexels, textureTexelBytes` |
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_MAP_MODE, GpuDevice, GpuTexture` | Import |

**Exports:**
- Functions: `readbackBytesPerRow`, `readTexturePixels`
- Constants: `READBACK_ROW_ALIGNMENT`

---

### `packages/render-webgpu/src/wgpu-fog.ts` - wgpu-fog module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-depth.js` | `forwardFogZ` | Import |

**Exports:**
- Functions: `withSceneFog`, `fogFragmentEntry`
- Constants: `FOG_OFFSET`, `FOG_BINDING_BYTES`

---

### `packages/render-webgpu/src/wgpu-multisample.ts` - wgpu-multisample module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuDevice, GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuRenderPassEncoder, GpuTextureView` | Import (type-only) |

**Exports:**
- Functions: `createTargetPipeline`, `targetPipeline`, `targetColorAttachment`, `multisampleScenePass`

---

### `packages/render-webgpu/src/shader-compute-dispatch.ts` - The WGSL spellings of r187's three compute-dispatch node classes —

**Exports:**
- Classes: `ShaderComputeBuiltinNode`, `ShaderComputeNode`, `ShaderSubgroupFunctionNode`
- Types: `ShaderComputeBuiltinName`, `ShaderComputeBuiltinNodeType`, `ShaderComputeSize`
- Constants: `MAX_COMPUTE_WORKGROUPS_PER_DIMENSION`

---

### `packages/render-webgpu/src/counted-compute-kernel.ts` - counted-compute-kernel module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/render` | `ComputePassDescriptor` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuDevice` | Import (type-only) |
| `./wgpu-compute.js` | `createComputeBuffer, writeComputeBuffer` | Import |

**Exports:**
- Interfaces: `CountedComputeKernelOptions`, `CountedComputeKernel`
- Functions: `createCountedComputeKernel`

---

### `packages/render-webgpu/src/wgpu-ies-registry.ts` - wgpu-ies-registry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Viewport` |
| `@fourjs/render` | `SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuBuffer, GpuBindGroupEntry, GpuBindGroupLayoutEntry, GpuDevice` | Import (type-only) |

**Exports:**
- Interfaces: `WgpuIesLighting`
- Functions: `setWgpuIes`, `setWgpuProbeGrid`, `setWgpuClusters`
- Constants: `wgpuIes`, `wgpuProbeGrid`, `wgpuClusters`

---

### `packages/render-webgpu/src/index.ts` - `@fourjs/render-webgpu` — the WebGPU backend (§62 backend 1).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_MAP_MODE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE, UNIFORM_STRIDE_BYTES` | Re-export |
| `./webgpu-renderer.js` | `hostGpu, WebgpuRenderer` | Re-export |
| `./register.js` | `isWebgpuSupported, probeWebgpuAdapter, registerWebgpuRenderer` | Re-export |
| `./wgpu-bindings.js` | `DRAW_COLOR_OFFSET, DRAW_MODEL_OFFSET, DRAW_NORMAL_OFFSET, DRAW_UNIFORM_BYTES, DRAW_UNIFORM_FLOATS, DRAW_UNIFORM_WGSL, DRAW_VIEW_PROJECTION_OFFSET, MAP_BINDING_WGSL, MAP_BIND_GROUP_INDEX, MAP_SAMPLER_BINDING, MAP_TEXTURE_BINDING, SURFACE_EMISSIVE_BINDING, SURFACE_MR_BINDING, SURFACE_NORMAL_BINDING, SURFACE_OCCLUSION_BINDING, SURFACE_SAMPLER_BINDING, createDrawBindGroupLayout, createSurfaceBindGroupLayout, createTextureBindGroupLayout` | Re-export |
| `./wgpu-surface-group.js` | `WgpuSurfaceGroupCache` | Re-export |
| `./wgpu-geometry.js` | `WgpuGeometryCache` | Re-export |
| `./wgpu-staging.js` | `STAGING_DIRECT_THRESHOLD, STAGING_RING_FRAMES, WgpuStagingRing` | Re-export |
| `./wgpu-pipeline-cache.js` | `blendStateFor, pipelineKey, depthCompareFor, stencilStateFor, WgpuPipelineCache` | Re-export |
| `./wgpu-batch.js` | `WgpuBatching, batchVertexBufferLayout, createWgpuBatching` | Re-export |
| `./wgpu-sprite.js` | `SPRITE_MODEL_OFFSET, SPRITE_SHADER_SOURCE, SPRITE_TINT_OFFSET, SPRITE_UNIFORM_BYTES, SPRITE_UNIFORM_WGSL, SPRITE_VIEW_PROJECTION_OFFSET, createSpriteBindGroupLayout` | Re-export |
| `./wgpu-texture.js` | `MIPMAP_SHADER_SOURCE, WgpuTextureCache, mipLevelCount, samplerKey, textureByteLength` | Re-export |
| `./wgpu-unlit.js` | `CLEAR_SHADER_SOURCE, CLEAR_VERTEX_COUNT, COLOR_BUFFER_LAYOUT, COLOR_SHADER_LOCATION, DRAW_MORPH_WEIGHT_OFFSET, DRAW_MORPH_WEIGHTS_OFFSET, MORPH_N_DRAW_UNIFORM_WGSL, morphHasNormals, morphTargetCount, morphVariant, morphVertexBufferLayouts, FRAGMENT_ENTRY_POINT, MORPH_DRAW_UNIFORM_WGSL, MORPH_WEIGHT_WGSL, NORMAL1_BUFFER_LAYOUT, NORMAL1_SHADER_LOCATION, POSITION1_BUFFER_LAYOUT, POSITION1_SHADER_LOCATION, POSITION_BUFFER_LAYOUT, POSITION_SHADER_LOCATION, UV_BUFFER_LAYOUT, UV_SHADER_LOCATION, VERTEX_ENTRY_POINT, unlitShaderSource, unlitVertexBufferLayouts, unlitFragmentStageWgsl, WgpuMorph` | Re-export |
| `./wgpu-lights.js` | `LIGHTS_BIND_GROUP_INDEX, LIGHT_AMBIENT_OFFSET, LIGHT_CAMERA_OFFSET, LIGHT_COLOR_OFFSET, LIGHT_COUNTS_OFFSET, LIGHT_DIRECTION_OFFSET, LIGHT_PUNCTUAL_COLOR_OFFSET, LIGHT_PUNCTUAL_DIRECTION_OFFSET, LIGHT_PUNCTUAL_PARAMS_OFFSET, LIGHT_PUNCTUAL_POSITION_OFFSET, HEMISPHERE_GROUND_OFFSET, HEMISPHERE_IRRADIANCE_WGSL, HEMISPHERE_SKY_OFFSET, HEMISPHERE_UNIFORM_MEMBERS_WGSL, HEMISPHERE_UP_OFFSET, LIGHT_BINDING_BYTES, LIGHT_UNIFORM_BYTES, LIGHT_UNIFORM_FLOATS, LIGHT_UNIFORM_MEMBERS_WGSL, LIGHT_UNIFORM_STRIDE_BYTES, LIGHT_UNIFORM_STRIDE_FLOATS, LIGHT_UNIFORM_WGSL, PUNCTUAL_LIGHT_WGSL, SHADED_MAP_BINDING_WGSL, SHADED_MAP_BIND_GROUP_INDEX, SHADED_MR_BINDING_WGSL, SHADED_MR_BIND_GROUP_INDEX, createLightsBindGroupLayout, shadedMrBindingWgsl, writeLightUniforms` | Re-export |
| `./wgpu-lit.js` | `NORMAL_BUFFER_LAYOUT, NORMAL_MATRIX_WGSL, NORMAL_SHADER_LOCATION, litShaderSource, shadedVertexBufferLayouts, shadedVertexStageWgsl, litFragmentStageWgsl` | Re-export |
| `./wgpu-render-target.js` | `RENDER_TARGET_COLOR_FORMAT, RENDER_TARGET_DEPTH_FORMAT, RENDER_TARGET_DEPTH_STENCIL_FORMAT, RENDER_TARGET_DEPTH_TEXTURE_FORMAT, WgpuRenderTargetCache, WgpuTransientTargetPool, renderTargetDepthFormat, transientUsageOf` | Re-export |
| `./wgpu-effect.js` | `EFFECT_BIND_GROUP_INDEX, EFFECT_GRADE_OFFSET, EFFECT_PASS_VERTEX_COUNT, EFFECT_UNIFORM_BYTES, EFFECT_UNIFORM_WGSL, createEffectBindGroupLayout, effectShaderSource` | Re-export |
| `./wgpu-readback.js` | `READBACK_ROW_ALIGNMENT, readTexturePixels, readbackBytesPerRow` | Re-export |
| `./wgpu-compute.js` | `COMPUTE_ENTRY_POINT, PARTICLE_DEPTH_COLLIDE_SHADER_SOURCE, PARTICLE_FIELD_KIND, PARTICLE_INTEGRATOR_SHADER_SOURCE, PARTICLE_INTEGRATOR_WORKGROUP_SIZE, PARTICLE_SIMULATION_FIELD_FLOATS, PARTICLE_SIMULATION_HEADER_FLOATS, PARTICLE_SIMULATION_MAX_FIELDS, PARTICLE_SIMULATION_PARAMS_FLOATS, WgpuComputeBuffer, WgpuComputeCache, createComputeBuffer, particleIntegratorWorkgroups, readComputeBufferBytes, writeComputeBuffer, writeParticleSimulationParams` | Re-export |
| `./wgpu-particles.js` | `PARTICLE_GPU_INSTANCE_BUFFER_LAYOUT, PARTICLE_GPU_POSITION_BUFFER_LAYOUT, PARTICLE_GPU_VERTEX_BUFFER_LAYOUTS, PARTICLE_APPEARANCE_SHADER_SOURCE, PARTICLE_INSTANCE_BUFFER_LAYOUT, PARTICLE_INSTANCE_STRIDE_BYTES, PARTICLE_MODEL_OFFSET, PARTICLE_PROJECTION_OFFSET, PARTICLE_SHADER_SOURCE, PARTICLE_WIDE_INSTANCE_BUFFER_LAYOUT, PARTICLE_WIDE_INSTANCE_STRIDE_BYTES, PARTICLE_UNIFORM_BYTES, PARTICLE_UNIFORM_WGSL, PARTICLE_VERTEX_BUFFER_LAYOUTS, PARTICLE_VIEW_OFFSET, WgpuParticleCache, createParticleBindGroupLayout` | Re-export |
| `./wgpu-particle-simulation.js` | `DEFAULT_DEPTH_BIAS, PARTICLE_SIMULATION_SCRATCH_BYTES, PARTICLE_SIMULATION_VECTOR_BYTES, WgpuParticleSimulation` | Re-export |
| `./wgpu-shadow.js` | `SHADOW_ATLAS_OFFSET, SHADOW_CASCADE_MATRIX_OFFSET, SHADOW_CASCADE_SPLITS_OFFSET, SHADOW_FACTOR_WGSL, SHADOW_INFO_OFFSET, SHADOW_LEGACY_UNIFORM_BYTES, SHADOW_PUNCTUAL_PARAMS_OFFSET, SHADOW_PUNCTUAL_RANGE_OFFSET, SHADOW_PUNCTUAL_SLOT_OFFSET, SHADOW_SPOT_MATRIX_OFFSET, SHADOW_VIEW_DEPTH_OFFSET, SHADOW_LIGHT_UNIFORM_BYTES, SHADOW_LIGHT_UNIFORM_WGSL, SHADOW_MAP_BINDING, SHADOW_MATRIX_OFFSET, SHADOW_PARAMS_OFFSET, SHADOW_SAMPLER_BINDING, SHADOW_SHADER_SOURCE, SHADOW_UNIFORM_SPARE_BYTES, createShadowLightsBindGroupLayout, createShadowSampler, writeShadowUniforms` | Re-export |
| `./wgpu-stencil.js` | `CLEAR_STENCIL, STENCIL_ALL_BITS, applyStencilReference, frameWantsStencil, stencilDescriptor` | Re-export |
| `./wgpu-standard.js` | `MORPH_N_STANDARD_UNIFORM_WGSL, MORPH_STANDARD_UNIFORM_WGSL, STANDARD_MORPH_WEIGHTS_OFFSET, NO_SURFACE_MAPS, SURFACE_DEFAULT_TEXELS, STANDARD_BASE_COLOR_OFFSET, STANDARD_EMISSIVE_OFFSET, STANDARD_MODEL_OFFSET, STANDARD_NORMAL_OFFSET, STANDARD_SURFACE_OFFSET, STANDARD_DIRECT_LOBE_WGSL, STANDARD_SURFACE_TANGENT_WGSL, MAPPED_NORMAL_WGSL, STANDARD_UNIFORM_BYTES, STANDARD_UV_UNIFORM_BYTES, STANDARD_UNIFORM_WGSL, STANDARD_VIEW_PROJECTION_OFFSET, createStandardBindGroupLayout, standardShaderSource` | Re-export |
| `./wgpu-node-registry.js` | `clearRegisteredWebgpuNodeMaterialPipeline, resolveWebgpuNodeMaterialPipelineFactory, setWebgpuNodeMaterialPipelineFactory` | Re-export |
| `./wgpu-node-program.js` | `NODE_SCREEN_BLOCK_BASE_BYTES, NODE_SCREEN_TEXTURE_GROUP, NODE_SURFACE_BLOCK_BASE_BYTES, NODE_SURFACE_BLOCK_GROUP, NODE_SURFACE_TEXTURE_GROUP, WgpuNodePipelineStore, emitShaderGraphWgsl, registerWebgpuNodeMaterialPipeline` | Re-export |
| `./wgpu-picking-registry.js` | `clearRegisteredPickingPipeline, resolvePickingServiceFactory` | Re-export |
| `./wgpu-picking.js` | `ID_MODEL_OFFSET, ID_PICK_OFFSET, ID_SHADER_SOURCE, ID_UNIFORM_BYTES, ID_VIEW_PROJECTION_OFFSET, PARTICLE_ID_MODEL_OFFSET, PARTICLE_ID_PICK_OFFSET, PARTICLE_ID_PROJECTION_OFFSET, PARTICLE_ID_SHADER_SOURCE, PARTICLE_ID_UNIFORM_BYTES, PARTICLE_ID_VIEW_OFFSET, SKINNED_ID_PALETTE_BYTES, SKINNED_ID_SHADER_SOURCE, WebgpuPickingService, registerPickingPipeline` | Re-export |
| `./wgpu-skinning-registry.js` | `clearRegisteredSkinningPipeline, resolveSkinningPipelineFactory` | Re-export |
| `./wgpu-skinning.js` | `JOINTS_BUFFER_LAYOUT, JOINTS_SHADER_LOCATION, JOINT_PALETTE_BINDING, JOINT_PALETTE_BYTES, JOINT_PALETTE_FLOATS, WEIGHTS_BUFFER_LAYOUT, WEIGHTS_SHADER_LOCATION, createJointPaletteBindGroupLayout, registerSkinningPipeline, SKINNED_SHADOW_SHADER_SOURCE, SKINNED_SHADOW_VERTEX_BUFFER_LAYOUTS, skinnedLitShaderSource, skinnedLitVertexBufferLayouts, skinnedPaletteBindGroupIndex, skinnedShadowShaderSource, skinnedUnlitShaderSource, skinnedUnlitVertexBufferLayouts, skinningWgsl` | Re-export |
| `./bounds-visibility.js` | `queryWebgpuBoundsVisibility` | Re-export |
| `./wgpu-ies.js` | `registerWebgpuIesLights, registerWebgpuIesLights` | Re-export |
| `./color-attachments.js` | `WebgpuColorAttachmentPass` | Re-export |
| `./texture-slice.js` | `copyWebgpuTextureSlice, renderWebgpuTextureSlice, readWebgpuTextureSlice` | Re-export |
| `./wgpu-variance-shadows.js` | `registerWebgpuVarianceShadows` | Re-export |
| `./wgpu-standard-clusters.js` | `registerWebgpuStandardLightClusters` | Re-export |
| `./wgpu-probe-grid.js` | `registerWebgpuLightProbeGrids` | Re-export |
| `./wgpu-depth-bias.js` | `biasState` | Re-export |
| `./external-texture.js` | `importWebgpuTexture` | Re-export |
| `./scalar-volume.js` | `WebgpuScalarVolumePass` | Re-export |
| `./gpu-sort.js` | `WebgpuBitonicSort, WebgpuCountingSort, countingSortIndices` | Re-export |
| `./depth-cube.js` | `WebgpuDepthCube` | Re-export |
| `./texture-region-copy.js` | `copyWebgpuTextureRegion` | Re-export |
| `./framebuffer-copy.js` | `copyWebgpuFramebufferToTexture` | Re-export |
| `./clear-attachments.js` | `clearWebgpuTarget` | Re-export |
| `./skinning-compute.js` | `WebgpuSkinningCompute` | Re-export |
| `./shader-compute-class.js` | `ShaderAtomicFunctionNode, ShaderBarrierNode, ShaderComputeElement, ShaderWorkgroupInfoNode, shaderComputeLiteral` | Re-export |
| `./shader-compute-dispatch.js` | `MAX_COMPUTE_WORKGROUPS_PER_DIMENSION, ShaderComputeBuiltinNode, ShaderComputeNode, ShaderSubgroupFunctionNode` | Re-export |
| `./webgpu-device.js` | `Gpu, GpuAdapter, GpuStencilFaceState, GpuBindGroup, GpuBindGroupEntry, GpuBindGroupLayout, GpuBindGroupLayoutEntry, GpuBlendComponent, GpuBlendState, GpuBuffer, GpuBufferDescriptor, GpuCanvasContext, GpuCommandBuffer, GpuCommandEncoder, GpuComputePassEncoder, GpuComputePipeline, GpuComputePipelineDescriptor, GpuDevice, GpuDeviceLostInfo, GpuPipelineLayout, GpuQuerySet, GpuQueue, GpuRenderPassDescriptor, GpuRenderPassEncoder, GpuRenderPipeline, GpuBufferBinding, GpuRenderPipelineDescriptor, GpuSampler, GpuSamplerDescriptor, GpuShaderModule, GpuTexture, GpuTextureDescriptor, GpuTextureView, GpuTextureViewDescriptor, GpuVertexBufferLayout, WebgpuCanvas` | Re-export (type-only) |
| `./wgpu-surface-group.js` | `SurfaceSources` | Re-export (type-only) |
| `./wgpu-geometry.js` | `CacheableGeometry, WgpuGeometryRecord` | Re-export (type-only) |
| `./wgpu-pipeline-cache.js` | `WgpuBatchStream, WgpuPipelineDescriptor, WgpuPipelineKind, WgpuStencilDescriptor` | Re-export (type-only) |
| `./wgpu-batch.js` | `WgpuRenderBatching` | Re-export (type-only) |
| `./wgpu-texture.js` | `ResolvedSamplerState, WgpuCacheableTexture, WgpuTextureRecord` | Re-export (type-only) |
| `./wgpu-render-target.js` | `WgpuCacheableRenderTarget, WgpuRenderTargetRecord` | Re-export (type-only) |
| `./wgpu-effect.js` | `WgpuEffectKind` | Re-export (type-only) |
| `./counted-compute-kernel.js` | `CountedComputeKernel, CountedComputeKernelOptions` | Re-export (type-only) |
| `./wgpu-storage-texture.js` | `StorageTextureFormat, StorageTextureOptions, WgpuStorageTexture` | Re-export (type-only) |
| `./wgpu-compute.js` | `ComputeBinding, ComputeBindingAccess, ComputeBufferOptions, ComputePassDescriptor` | Re-export (type-only) |
| `./wgpu-compute.js` | `ParticleSimulationField, ParticleSimulationFieldParams` | Re-export (type-only) |
| `./wgpu-readback-buffer.js` | `ComputeReadbackOptions, WgpuReadbackBuffer` | Re-export (type-only) |
| `./wgpu-particles.js` | `WgpuParticleRecord` | Re-export (type-only) |
| `./wgpu-particle-simulation.js` | `ParticleDepthSource, WgpuParticleSimulationOptions` | Re-export (type-only) |
| `./wgpu-stencil.js` | `WgpuStencilSource` | Re-export (type-only) |
| `./wgpu-standard.js` | `SurfaceMaps` | Re-export (type-only) |
| `./wgpu-node-registry.js` | `WgpuNodeFrameState, WgpuNodeItemMaterial, WgpuNodeMaterialPipelineFactory, WgpuNodeMaterialPipelines, WgpuNodePipelineHost` | Re-export (type-only) |
| `./wgpu-node-program.js` | `EmittedWgslNodeShader` | Re-export (type-only) |
| `./wgpu-picking-registry.js` | `PickingRendererHost, PickingServiceFactory` | Re-export (type-only) |
| `./wgpu-skinning-registry.js` | `SkinningPipelineFactory, SkinningPipelineHost, SkinnedLitPipeline, SkinnedPrograms, SkinnedUnlitPipeline, WgpuSkinnedDrawDescriptor, WgpuSkinnedShadowDescriptor` | Re-export (type-only) |
| `./shader-compute-class.js` | `ShaderBarrierScope, ShaderComputeElementType` | Re-export (type-only) |
| `./shader-compute-dispatch.js` | `ShaderComputeBuiltinName, ShaderComputeBuiltinNodeType, ShaderComputeSize` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `GPU_BUFFER_USAGE`, `GPU_MAP_MODE`, `GPU_SHADER_STAGE`, `GPU_TEXTURE_USAGE`, `UNIFORM_STRIDE_BYTES`, `hostGpu`, `WebgpuRenderer`, `isWebgpuSupported`, `probeWebgpuAdapter`, `registerWebgpuRenderer`, `DRAW_COLOR_OFFSET`, `DRAW_MODEL_OFFSET`, `DRAW_NORMAL_OFFSET`, `DRAW_UNIFORM_BYTES`, `DRAW_UNIFORM_FLOATS`, `DRAW_UNIFORM_WGSL`, `DRAW_VIEW_PROJECTION_OFFSET`, `MAP_BINDING_WGSL`, `MAP_BIND_GROUP_INDEX`, `MAP_SAMPLER_BINDING`, `MAP_TEXTURE_BINDING`, `SURFACE_EMISSIVE_BINDING`, `SURFACE_MR_BINDING`, `SURFACE_NORMAL_BINDING`, `SURFACE_OCCLUSION_BINDING`, `SURFACE_SAMPLER_BINDING`, `createDrawBindGroupLayout`, `createSurfaceBindGroupLayout`, `createTextureBindGroupLayout`, `WgpuSurfaceGroupCache`, `WgpuGeometryCache`, `STAGING_DIRECT_THRESHOLD`, `STAGING_RING_FRAMES`, `WgpuStagingRing`, `blendStateFor`, `pipelineKey`, `depthCompareFor`, `stencilStateFor`, `WgpuPipelineCache`, `WgpuBatching`, `batchVertexBufferLayout`, `createWgpuBatching`, `SPRITE_MODEL_OFFSET`, `SPRITE_SHADER_SOURCE`, `SPRITE_TINT_OFFSET`, `SPRITE_UNIFORM_BYTES`, `SPRITE_UNIFORM_WGSL`, `SPRITE_VIEW_PROJECTION_OFFSET`, `createSpriteBindGroupLayout`, `MIPMAP_SHADER_SOURCE`, `WgpuTextureCache`, `mipLevelCount`, `samplerKey`, `textureByteLength`, `CLEAR_SHADER_SOURCE`, `CLEAR_VERTEX_COUNT`, `COLOR_BUFFER_LAYOUT`, `COLOR_SHADER_LOCATION`, `DRAW_MORPH_WEIGHT_OFFSET`, `DRAW_MORPH_WEIGHTS_OFFSET`, `MORPH_N_DRAW_UNIFORM_WGSL`, `morphHasNormals`, `morphTargetCount`, `morphVariant`, `morphVertexBufferLayouts`, `FRAGMENT_ENTRY_POINT`, `MORPH_DRAW_UNIFORM_WGSL`, `MORPH_WEIGHT_WGSL`, `NORMAL1_BUFFER_LAYOUT`, `NORMAL1_SHADER_LOCATION`, `POSITION1_BUFFER_LAYOUT`, `POSITION1_SHADER_LOCATION`, `POSITION_BUFFER_LAYOUT`, `POSITION_SHADER_LOCATION`, `UV_BUFFER_LAYOUT`, `UV_SHADER_LOCATION`, `VERTEX_ENTRY_POINT`, `unlitShaderSource`, `unlitVertexBufferLayouts`, `unlitFragmentStageWgsl`, `WgpuMorph`, `LIGHTS_BIND_GROUP_INDEX`, `LIGHT_AMBIENT_OFFSET`, `LIGHT_CAMERA_OFFSET`, `LIGHT_COLOR_OFFSET`, `LIGHT_COUNTS_OFFSET`, `LIGHT_DIRECTION_OFFSET`, `LIGHT_PUNCTUAL_COLOR_OFFSET`, `LIGHT_PUNCTUAL_DIRECTION_OFFSET`, `LIGHT_PUNCTUAL_PARAMS_OFFSET`, `LIGHT_PUNCTUAL_POSITION_OFFSET`, `HEMISPHERE_GROUND_OFFSET`, `HEMISPHERE_IRRADIANCE_WGSL`, `HEMISPHERE_SKY_OFFSET`, `HEMISPHERE_UNIFORM_MEMBERS_WGSL`, `HEMISPHERE_UP_OFFSET`, `LIGHT_BINDING_BYTES`, `LIGHT_UNIFORM_BYTES`, `LIGHT_UNIFORM_FLOATS`, `LIGHT_UNIFORM_MEMBERS_WGSL`, `LIGHT_UNIFORM_STRIDE_BYTES`, `LIGHT_UNIFORM_STRIDE_FLOATS`, `LIGHT_UNIFORM_WGSL`, `PUNCTUAL_LIGHT_WGSL`, `SHADED_MAP_BINDING_WGSL`, `SHADED_MAP_BIND_GROUP_INDEX`, `SHADED_MR_BINDING_WGSL`, `SHADED_MR_BIND_GROUP_INDEX`, `createLightsBindGroupLayout`, `shadedMrBindingWgsl`, `writeLightUniforms`, `NORMAL_BUFFER_LAYOUT`, `NORMAL_MATRIX_WGSL`, `NORMAL_SHADER_LOCATION`, `litShaderSource`, `shadedVertexBufferLayouts`, `shadedVertexStageWgsl`, `litFragmentStageWgsl`, `RENDER_TARGET_COLOR_FORMAT`, `RENDER_TARGET_DEPTH_FORMAT`, `RENDER_TARGET_DEPTH_STENCIL_FORMAT`, `RENDER_TARGET_DEPTH_TEXTURE_FORMAT`, `WgpuRenderTargetCache`, `WgpuTransientTargetPool`, `renderTargetDepthFormat`, `transientUsageOf`, `EFFECT_BIND_GROUP_INDEX`, `EFFECT_GRADE_OFFSET`, `EFFECT_PASS_VERTEX_COUNT`, `EFFECT_UNIFORM_BYTES`, `EFFECT_UNIFORM_WGSL`, `createEffectBindGroupLayout`, `effectShaderSource`, `READBACK_ROW_ALIGNMENT`, `readTexturePixels`, `readbackBytesPerRow`, `COMPUTE_ENTRY_POINT`, `PARTICLE_DEPTH_COLLIDE_SHADER_SOURCE`, `PARTICLE_FIELD_KIND`, `PARTICLE_INTEGRATOR_SHADER_SOURCE`, `PARTICLE_INTEGRATOR_WORKGROUP_SIZE`, `PARTICLE_SIMULATION_FIELD_FLOATS`, `PARTICLE_SIMULATION_HEADER_FLOATS`, `PARTICLE_SIMULATION_MAX_FIELDS`, `PARTICLE_SIMULATION_PARAMS_FLOATS`, `WgpuComputeBuffer`, `WgpuComputeCache`, `createComputeBuffer`, `particleIntegratorWorkgroups`, `readComputeBufferBytes`, `writeComputeBuffer`, `writeParticleSimulationParams`, `PARTICLE_GPU_INSTANCE_BUFFER_LAYOUT`, `PARTICLE_GPU_POSITION_BUFFER_LAYOUT`, `PARTICLE_GPU_VERTEX_BUFFER_LAYOUTS`, `PARTICLE_APPEARANCE_SHADER_SOURCE`, `PARTICLE_INSTANCE_BUFFER_LAYOUT`, `PARTICLE_INSTANCE_STRIDE_BYTES`, `PARTICLE_MODEL_OFFSET`, `PARTICLE_PROJECTION_OFFSET`, `PARTICLE_SHADER_SOURCE`, `PARTICLE_WIDE_INSTANCE_BUFFER_LAYOUT`, `PARTICLE_WIDE_INSTANCE_STRIDE_BYTES`, `PARTICLE_UNIFORM_BYTES`, `PARTICLE_UNIFORM_WGSL`, `PARTICLE_VERTEX_BUFFER_LAYOUTS`, `PARTICLE_VIEW_OFFSET`, `WgpuParticleCache`, `createParticleBindGroupLayout`, `DEFAULT_DEPTH_BIAS`, `PARTICLE_SIMULATION_SCRATCH_BYTES`, `PARTICLE_SIMULATION_VECTOR_BYTES`, `WgpuParticleSimulation`, `SHADOW_ATLAS_OFFSET`, `SHADOW_CASCADE_MATRIX_OFFSET`, `SHADOW_CASCADE_SPLITS_OFFSET`, `SHADOW_FACTOR_WGSL`, `SHADOW_INFO_OFFSET`, `SHADOW_LEGACY_UNIFORM_BYTES`, `SHADOW_PUNCTUAL_PARAMS_OFFSET`, `SHADOW_PUNCTUAL_RANGE_OFFSET`, `SHADOW_PUNCTUAL_SLOT_OFFSET`, `SHADOW_SPOT_MATRIX_OFFSET`, `SHADOW_VIEW_DEPTH_OFFSET`, `SHADOW_LIGHT_UNIFORM_BYTES`, `SHADOW_LIGHT_UNIFORM_WGSL`, `SHADOW_MAP_BINDING`, `SHADOW_MATRIX_OFFSET`, `SHADOW_PARAMS_OFFSET`, `SHADOW_SAMPLER_BINDING`, `SHADOW_SHADER_SOURCE`, `SHADOW_UNIFORM_SPARE_BYTES`, `createShadowLightsBindGroupLayout`, `createShadowSampler`, `writeShadowUniforms`, `CLEAR_STENCIL`, `STENCIL_ALL_BITS`, `applyStencilReference`, `frameWantsStencil`, `stencilDescriptor`, `MORPH_N_STANDARD_UNIFORM_WGSL`, `MORPH_STANDARD_UNIFORM_WGSL`, `STANDARD_MORPH_WEIGHTS_OFFSET`, `NO_SURFACE_MAPS`, `SURFACE_DEFAULT_TEXELS`, `STANDARD_BASE_COLOR_OFFSET`, `STANDARD_EMISSIVE_OFFSET`, `STANDARD_MODEL_OFFSET`, `STANDARD_NORMAL_OFFSET`, `STANDARD_SURFACE_OFFSET`, `STANDARD_DIRECT_LOBE_WGSL`, `STANDARD_SURFACE_TANGENT_WGSL`, `MAPPED_NORMAL_WGSL`, `STANDARD_UNIFORM_BYTES`, `STANDARD_UV_UNIFORM_BYTES`, `STANDARD_UNIFORM_WGSL`, `STANDARD_VIEW_PROJECTION_OFFSET`, `createStandardBindGroupLayout`, `standardShaderSource`, `clearRegisteredWebgpuNodeMaterialPipeline`, `resolveWebgpuNodeMaterialPipelineFactory`, `setWebgpuNodeMaterialPipelineFactory`, `NODE_SCREEN_BLOCK_BASE_BYTES`, `NODE_SCREEN_TEXTURE_GROUP`, `NODE_SURFACE_BLOCK_BASE_BYTES`, `NODE_SURFACE_BLOCK_GROUP`, `NODE_SURFACE_TEXTURE_GROUP`, `WgpuNodePipelineStore`, `emitShaderGraphWgsl`, `registerWebgpuNodeMaterialPipeline`, `clearRegisteredPickingPipeline`, `resolvePickingServiceFactory`, `ID_MODEL_OFFSET`, `ID_PICK_OFFSET`, `ID_SHADER_SOURCE`, `ID_UNIFORM_BYTES`, `ID_VIEW_PROJECTION_OFFSET`, `PARTICLE_ID_MODEL_OFFSET`, `PARTICLE_ID_PICK_OFFSET`, `PARTICLE_ID_PROJECTION_OFFSET`, `PARTICLE_ID_SHADER_SOURCE`, `PARTICLE_ID_UNIFORM_BYTES`, `PARTICLE_ID_VIEW_OFFSET`, `SKINNED_ID_PALETTE_BYTES`, `SKINNED_ID_SHADER_SOURCE`, `WebgpuPickingService`, `registerPickingPipeline`, `clearRegisteredSkinningPipeline`, `resolveSkinningPipelineFactory`, `JOINTS_BUFFER_LAYOUT`, `JOINTS_SHADER_LOCATION`, `JOINT_PALETTE_BINDING`, `JOINT_PALETTE_BYTES`, `JOINT_PALETTE_FLOATS`, `WEIGHTS_BUFFER_LAYOUT`, `WEIGHTS_SHADER_LOCATION`, `createJointPaletteBindGroupLayout`, `registerSkinningPipeline`, `SKINNED_SHADOW_SHADER_SOURCE`, `SKINNED_SHADOW_VERTEX_BUFFER_LAYOUTS`, `skinnedLitShaderSource`, `skinnedLitVertexBufferLayouts`, `skinnedPaletteBindGroupIndex`, `skinnedShadowShaderSource`, `skinnedUnlitShaderSource`, `skinnedUnlitVertexBufferLayouts`, `skinningWgsl`, `queryWebgpuBoundsVisibility`, `registerWebgpuIesLights`, `WebgpuColorAttachmentPass`, `copyWebgpuTextureSlice`, `renderWebgpuTextureSlice`, `readWebgpuTextureSlice`, `registerWebgpuVarianceShadows`, `registerWebgpuStandardLightClusters`, `registerWebgpuLightProbeGrids`, `biasState`, `importWebgpuTexture`, `WebgpuScalarVolumePass`, `WebgpuBitonicSort`, `WebgpuCountingSort`, `countingSortIndices`, `WebgpuDepthCube`, `copyWebgpuTextureRegion`, `copyWebgpuFramebufferToTexture`, `clearWebgpuTarget`, `WebgpuSkinningCompute`, `ShaderAtomicFunctionNode`, `ShaderBarrierNode`, `ShaderComputeElement`, `ShaderWorkgroupInfoNode`, `shaderComputeLiteral`, `MAX_COMPUTE_WORKGROUPS_PER_DIMENSION`, `ShaderComputeBuiltinNode`, `ShaderComputeNode`, `ShaderSubgroupFunctionNode`, `Gpu`, `GpuAdapter`, `GpuStencilFaceState`, `GpuBindGroup`, `GpuBindGroupEntry`, `GpuBindGroupLayout`, `GpuBindGroupLayoutEntry`, `GpuBlendComponent`, `GpuBlendState`, `GpuBuffer`, `GpuBufferDescriptor`, `GpuCanvasContext`, `GpuCommandBuffer`, `GpuCommandEncoder`, `GpuComputePassEncoder`, `GpuComputePipeline`, `GpuComputePipelineDescriptor`, `GpuDevice`, `GpuDeviceLostInfo`, `GpuPipelineLayout`, `GpuQuerySet`, `GpuQueue`, `GpuRenderPassDescriptor`, `GpuRenderPassEncoder`, `GpuRenderPipeline`, `GpuBufferBinding`, `GpuRenderPipelineDescriptor`, `GpuSampler`, `GpuSamplerDescriptor`, `GpuShaderModule`, `GpuTexture`, `GpuTextureDescriptor`, `GpuTextureView`, `GpuTextureViewDescriptor`, `GpuVertexBufferLayout`, `WebgpuCanvas`, `SurfaceSources`, `CacheableGeometry`, `WgpuGeometryRecord`, `WgpuBatchStream`, `WgpuPipelineDescriptor`, `WgpuPipelineKind`, `WgpuStencilDescriptor`, `WgpuRenderBatching`, `ResolvedSamplerState`, `WgpuCacheableTexture`, `WgpuTextureRecord`, `WgpuCacheableRenderTarget`, `WgpuRenderTargetRecord`, `WgpuEffectKind`, `CountedComputeKernel`, `CountedComputeKernelOptions`, `StorageTextureFormat`, `StorageTextureOptions`, `WgpuStorageTexture`, `ComputeBinding`, `ComputeBindingAccess`, `ComputeBufferOptions`, `ComputePassDescriptor`, `ParticleSimulationField`, `ParticleSimulationFieldParams`, `ComputeReadbackOptions`, `WgpuReadbackBuffer`, `WgpuParticleRecord`, `ParticleDepthSource`, `WgpuParticleSimulationOptions`, `WgpuStencilSource`, `SurfaceMaps`, `WgpuNodeFrameState`, `WgpuNodeItemMaterial`, `WgpuNodeMaterialPipelineFactory`, `WgpuNodeMaterialPipelines`, `WgpuNodePipelineHost`, `EmittedWgslNodeShader`, `PickingRendererHost`, `PickingServiceFactory`, `SkinningPipelineFactory`, `SkinningPipelineHost`, `SkinnedLitPipeline`, `SkinnedPrograms`, `SkinnedUnlitPipeline`, `WgpuSkinnedDrawDescriptor`, `WgpuSkinnedShadowDescriptor`, `ShaderBarrierScope`, `ShaderComputeElementType`, `ShaderComputeBuiltinName`, `ShaderComputeBuiltinNodeType`, `ShaderComputeSize`

---

### `packages/render-webgpu/src/wgpu-unlit.ts` - The unlit pipeline in hand-written WGSL (§64, §120's MVP tier), plus the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-depth.js` | `forwardClipZ` | Import |
| `./wgpu-bindings.js` | `DRAW_NORMAL_OFFSET, DRAW_UNIFORM_WGSL, MAP_BINDING_WGSL` | Import |
| `./webgpu-device.js` | `GpuVertexBufferLayout` | Import (type-only) |

**Exports:**
- Types: `WgpuMorph`
- Functions: `morphTargetCount`, `morphHasNormals`, `morphVariant`, `morphPositionShaderLocation`, `morphNormalShaderLocation`, `morphVertexBufferLayouts`, `morphInputWgsl`, `morphSumWgsl`, `drawUniformWgslFor`, `unlitVertexBufferLayouts`, `unlitShaderSource`, `unlitFragmentStageWgsl`, `clearShaderSource`
- Constants: `POSITION_SHADER_LOCATION`, `COLOR_SHADER_LOCATION`, `POSITION_BUFFER_LAYOUT`, `COLOR_BUFFER_LAYOUT`, `UV_SHADER_LOCATION`, `UV_BUFFER_LAYOUT`, `POSITION1_SHADER_LOCATION`, `NORMAL1_SHADER_LOCATION`, `POSITION1_BUFFER_LAYOUT`, `NORMAL1_BUFFER_LAYOUT`, `DRAW_MORPH_WEIGHT_OFFSET`, `MORPH_DRAW_UNIFORM_WGSL`, `DRAW_MORPH_WEIGHTS_OFFSET`, `MORPH_N_DRAW_UNIFORM_WGSL`, `MORPH_WEIGHT_WGSL`, `VERTEX_ENTRY_POINT`, `FRAGMENT_ENTRY_POINT`, `CLEAR_VERTEX_COUNT`, `CLEAR_SHADER_SOURCE`

---

### `packages/render-webgpu/src/wgpu-node-program.ts` - The node-material pipeline for WebGPU (§60, §62; RFC 0001 — WP-R1.9): a

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `materialXNoiseSource, materialXNoiseCall` |
| `@fourjs/render` | `isShaderComparison, isShaderIntegerType, shaderIntegerLiteral, shaderPackingExpression, resolveNodeEnvironment, writeEffectViewport` |
| `@fourjs/render` | `effectColorAttachments, effectAttachmentFeedback, EffectRenderPass` |
| `@fourjs/scene` | `Node` |
| `@fourjs/render` | `countDraw, resolveShaderVertexColor, resolveShaderAttributeReference` |
| `@fourjs/render` | `EffectDestinationRect` |
| `@fourjs/render` | `renderItemFace` |
| `@fourjs/core` | `DEV, FourError, devWarnOnce, Disposable` |
| `@fourjs/render` | `SHADER_VALUE_COMPONENTS, shaderStorageStride, createShaderComponentArray, analyzeShaderGraph, createShaderSourceMap, resolveShaderSelect, graphForTangentStream, SHADER_LIGHT_ARRAY_TYPES, MAX_LIGHT_SLOTS, ShaderStorageReflection, ShaderStorageBuffer, ShaderSourceMap, isRenderTargetTexture, GraphEffect, NodeRenderItem, RenderItem, RenderStatistics, ShaderAttributeName, ShaderCustomAttribute, ShaderDomain, ShaderGraph, ShaderGraphAnalysis, ShaderNode, ShaderUniformReflection, ShaderValueType, ShaderFloatType` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-compute-storage.js` | `nodeStorage` | Import |
| `./alpha-hash.js` | `ALPHA_HASH_WGSL` | Import |
| `./wgpu-material-face.js` | `wgpuPrimitive` | Import |
| `./wgpu-depth-bias.js` | `biasKey, biasState, polygonBias` | Import |
| `./wgpu-multisample.js` | `createTargetPipeline, targetColorAttachment, targetPipeline` | Import |
| `./camera-depth.js` | `forwardClipZ, cameraDepthShader` | Import |
| `./wgpu-geometry.js` | `submitMeshDraw` | Import |
| `./wgpu-fog.js` | `fogFragmentEntry` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBindGroup, GpuBindGroupEntry, GpuBindGroupLayout, GpuBuffer, GpuPipelineLayout, GpuRenderPassEncoder, GpuRenderPipeline, GpuShaderModule, GpuTextureView, GpuVertexBufferLayout` | Import |
| `./wgpu-shadow.js` | `createShadowLightsBindGroupLayout, SHADOW_FACTOR_WGSL, SHADOW_LIGHT_UNIFORM_WGSL` | Import |
| `./wgpu-effect.js` | `EFFECT_PASS_VERTEX_COUNT` | Import |
| `./wgpu-lit.js` | `NORMAL_BUFFER_LAYOUT` | Import |
| `./wgpu-pipeline-cache.js` | `blendStateFor, blendKey, materialBlend, depthCompareFor, depthKey, materialDepthTest, WgpuDepthTest, stencilStateFor, WgpuPipelineDescriptor, WgpuStencilDescriptor` | Import |
| `./wgpu-node-registry.js` | `setWebgpuNodeMaterialPipelineFactory, WgpuNodeFrameState, WgpuNodeItemMaterial, WgpuNodeMaterialPipelines, WgpuNodePipelineHost` | Import |
| `./wgpu-render-target.js` | `WgpuCacheableRenderTarget, WgpuRenderTargetRecord, WgpuRenderTargetCache` | Import (type-only) |
| `./wgpu-lights.js` | `LIGHT_UNIFORM_BYTES, LIGHT_UNIFORM_FLOATS, LIGHT_UNIFORM_MEMBERS_WGSL, LIGHT_UNIFORM_STRIDE_FLOATS, writeLightUniforms, PUNCTUAL_PROFILE_WGSL` | Import |
| `./wgpu-ies-registry.js` | `wgpuIes` | Import |
| `./wgpu-stencil.js` | `applyStencilReference, stencilDescriptor` | Import |
| `./wgpu-unlit.js` | `COLOR_BUFFER_LAYOUT, FRAGMENT_ENTRY_POINT, POSITION_BUFFER_LAYOUT, UV_BUFFER_LAYOUT, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Classes: `WgpuNodePipelineStore`
- Interfaces: `EmittedWgslNodeShader`
- Functions: `emitShaderGraphWgsl`, `registerWebgpuNodeMaterialPipeline`
- Constants: `NODE_SURFACE_BLOCK_BASE_BYTES`, `NODE_SCREEN_BLOCK_BASE_BYTES`, `NODE_SURFACE_BLOCK_GROUP`, `NODE_SURFACE_TEXTURE_GROUP`, `NODE_SCREEN_TEXTURE_GROUP`

---

### `packages/render-webgpu/src/clear-attachments.ts` - clear-attachments module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `validateAttachmentClear, AttachmentClear, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |

**Exports:**
- Functions: `clearWebgpuTarget`

---

### `packages/render-webgpu/src/wgpu-gpu-timer.ts` - WebGPU GPU-frame timer — `timestamp-query` ping-pong (A-1, §62, §84).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_MAP_MODE, GpuBuffer, GpuCommandEncoder, GpuDevice, GpuQuerySet` | Import |

**Exports:**
- Classes: `WgpuGpuTimer`

---

### `packages/render-webgpu/src/depth-cube.ts` - depth-cube module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_TEXTURE_USAGE, GpuTexture, GpuTextureView` | Import |
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |

**Exports:**
- Classes: `WebgpuDepthCube`

---

### `packages/render-webgpu/src/wgpu-ies.ts` - wgpu-ies module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `IesProfileBank, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBuffer, GpuDevice` | Import |
| `./wgpu-ies-registry.js` | `setWgpuIes` | Import |

**Exports:**
- Functions: `registerWebgpuIesLights`

---

### `packages/render-webgpu/src/alpha-hash.ts` - alpha-hash module

**Exports:**
- Constants: `ALPHA_HASH_WGSL`

---

### `packages/render-webgpu/src/wgpu-particles.ts` - The batched particle pipeline for the WebGPU backend (§36, §64 stage 6,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `PARTICLE_COLOR_OFFSET, PARTICLE_INSTANCE_FLOATS, PARTICLE_POSITION_OFFSET, PARTICLE_ROTATION_OFFSET, PARTICLE_SIZE_OFFSET, PARTICLE_SOFTNESS_OFFSET, PARTICLE_WIDE_INSTANCE_FLOATS, ParticleRenderItem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-depth.js` | `forwardClipZ` | Import |
| `./wgpu-fog.js` | `FOG_BINDING_BYTES` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBindGroupLayout, GpuBuffer, GpuDevice, GpuVertexBufferLayout` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, POSITION_BUFFER_LAYOUT, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Classes: `WgpuParticleCache`
- Interfaces: `WgpuParticleRecord`
- Functions: `createParticleBindGroupLayout`
- Constants: `PARTICLE_PROJECTION_OFFSET`, `PARTICLE_VIEW_OFFSET`, `PARTICLE_MODEL_OFFSET`, `PARTICLE_UNIFORM_BYTES`, `PARTICLE_INSTANCE_STRIDE_BYTES`, `PARTICLE_UNIFORM_WGSL`, `PARTICLE_INSTANCE_BUFFER_LAYOUT`, `PARTICLE_VERTEX_BUFFER_LAYOUTS`, `PARTICLE_GPU_POSITION_BUFFER_LAYOUT`, `PARTICLE_GPU_INSTANCE_BUFFER_LAYOUT`, `PARTICLE_GPU_VERTEX_BUFFER_LAYOUTS`, `PARTICLE_WIDE_INSTANCE_STRIDE_BYTES`, `PARTICLE_WIDE_INSTANCE_BUFFER_LAYOUT`, `PARTICLE_APPEARANCE_SHADER_SOURCE`, `PARTICLE_SHADER_SOURCE`

---

### `packages/render-webgpu/src/wgpu-compute-storage.ts` - wgpu-compute-storage module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterial` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuDevice, GpuBuffer` | Import (type-only) |

**Exports:**
- Functions: `bindNodeStorage`, `nodeStorage`

---

### `packages/render-webgpu/src/wgpu-effect.ts` - §70's full-screen effects in hand-written WGSL — the blit, the colour grade,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `filmicToneShader` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice` | Import |
| `./wgpu-bindings.js` | `MAP_SAMPLER_BINDING, MAP_TEXTURE_BINDING` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, VERTEX_ENTRY_POINT` | Import |
| `./fxaa-r187.wgsl.js` | `FXAA_R187_WGSL` | Import |

**Exports:**
- Types: `WgpuEffectKind`
- Functions: `createEffectBindGroupLayout`, `effectShaderSource`
- Constants: `EFFECT_PASS_VERTEX_COUNT`, `EFFECT_GRADE_OFFSET`, `EFFECT_UNIFORM_BYTES`, `EFFECT_BIND_GROUP_INDEX`, `EFFECT_UNIFORM_WGSL`

---

### `packages/render-webgpu/src/wgpu-iridescence.ts` - Thin-film Fresnel interference using the Fourier sensitivity fit of Belcour and Barla (2017).

**Exports:**
- Constants: `IRIDESCENCE_WGSL`

---

### `packages/render-webgpu/src/wgpu-material-face.ts` - wgpu-material-face module

**Exports:**
- Functions: `wgpuPrimitive`

---

### `packages/render-webgpu/src/wgpu-probe-grid.ts` - wgpu-probe-grid module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `packLightProbeGrids, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBuffer, GpuDevice` | Import |
| `./wgpu-ies-registry.js` | `setWgpuProbeGrid` | Import |
| `./wgpu-probe-grid-shader.js` | `probeGridWgsl` | Import |

**Exports:**
- Functions: `registerWebgpuLightProbeGrids`

---

### `packages/render-webgpu/src/wgpu-picking.ts` - The WebGPU picking service (§71, §62; RFC 0005) — the id-buffer pass and

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `isViewMirrored, renderItemFace` |
| `@fourjs/render` | `copyCameraProjection` |
| `@fourjs/core` | `DEV, FourError, devWarnOnce` |
| `@fourjs/math` | `Frustum, Matrix4, Rectangle2` |
| `@fourjs/render` | `MAX_SKINNING_JOINTS, PARTICLE_INSTANCE_FLOATS, RenderTarget, assertEncodableCandidateCount, buildRenderList, buildViewRenderList, collectPickCandidates, decodePickId, encodePickId, ParticleRenderItem, PickRequest, PickResult, PickingService, RenderItem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-material-face.js` | `wgpuPrimitive` | Import |
| `./wgpu-depth-bias.js` | `biasKey, biasState, polygonBias` | Import |
| `./camera-depth.js` | `forwardClipZ, cameraDepthShader` | Import |
| `./wgpu-pipeline-cache.js` | `depthCompareFor, materialDepthTest` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, UNIFORM_STRIDE_BYTES, GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuDevice, GpuRenderPipeline, GpuRenderPipelineDescriptor, GpuTextureView, GpuVertexBufferLayout` | Import |
| `./wgpu-cutout.js` | `writeCutoutUvRows, cutoutVertexLayouts, cutoutShaderSource` | Import |
| `./wgpu-geometry.js` | `submitMeshDraw, WgpuGeometryCache, WgpuGeometryRecord` | Import |
| `./wgpu-particles.js` | `PARTICLE_VERTEX_BUFFER_LAYOUTS, WgpuParticleCache, WgpuParticleRecord` | Import |
| `./wgpu-picking-registry.js` | `setPickingServiceFactory, PickingRendererHost` | Import |
| `./wgpu-readback.js` | `readTexturePixels` | Import |
| `./wgpu-render-target.js` | `RENDER_TARGET_COLOR_FORMAT, RENDER_TARGET_DEPTH_FORMAT, WgpuRenderTargetRecord` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, POSITION_BUFFER_LAYOUT, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Classes: `WebgpuPickingService`
- Functions: `registerPickingPipeline`
- Constants: `ID_VIEW_PROJECTION_OFFSET`, `ID_MODEL_OFFSET`, `ID_PICK_OFFSET`, `ID_UNIFORM_BYTES`, `PARTICLE_ID_PROJECTION_OFFSET`, `PARTICLE_ID_VIEW_OFFSET`, `PARTICLE_ID_MODEL_OFFSET`, `PARTICLE_ID_PICK_OFFSET`, `PARTICLE_ID_UNIFORM_BYTES`, `SKINNED_ID_PALETTE_BYTES`, `ID_SHADER_SOURCE`, `PARTICLE_ID_SHADER_SOURCE`, `SKINNED_ID_SHADER_SOURCE`

---

### `packages/render-webgpu/src/wgpu-particle-simulation.ts` - `WgpuParticleSimulation` — the device side of §36's `simulation: "gpu"`

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuBindGroup, GpuBuffer, GpuComputePipeline, GpuDevice, GpuTextureView` | Import |
| `./wgpu-compute.js` | `COMPUTE_ENTRY_POINT, PARTICLE_DEPTH_COLLIDE_SHADER_SOURCE, PARTICLE_INTEGRATOR_SHADER_SOURCE, PARTICLE_SIMULATION_PARAMS_FLOATS, WgpuComputeBuffer, WgpuComputeCache, createComputeBuffer, particleIntegratorWorkgroups, writeComputeBuffer, writeParticleSimulationParams, ParticleSimulationField, ParticleSimulationFieldParams` | Import |

**Exports:**
- Classes: `WgpuParticleSimulation`
- Interfaces: `WgpuParticleSimulationOptions`, `ParticleDepthSource`
- Constants: `PARTICLE_SIMULATION_VECTOR_BYTES`, `DEFAULT_DEPTH_BIAS`, `PARTICLE_SIMULATION_SCRATCH_BYTES`

---

### `packages/render-webgpu/src/register.ts` - This backend's opt-in to §62's renderer registry (R-2, A-8, WP-R1.1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `registerRenderer, RendererOptions, RendererRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-renderer.js` | `hostGpu` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import |

**Exports:**
- Functions: `isWebgpuSupported`, `registerWebgpuRenderer`, `probeWebgpuAdapter`

---

### `packages/render-webgpu/src/scalar-volume.ts` - scalar-volume module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `scalarVolumeParameters, ScalarVolume, RenderTarget` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color-attachments.js` | `WebgpuColorAttachmentPass` | Import |
| `./scalar-volume-shader.js` | `scalarVolumeWgsl` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GpuDevice, GpuBuffer, GpuBindGroupLayout` | Import |
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |

**Exports:**
- Classes: `WebgpuScalarVolumePass`

---

### `packages/render-webgpu/src/wgpu-sprite.ts` - The sprite pipeline in hand-written WGSL (§55, WP-R1.3), plus the uniform

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alpha-hash.js` | `ALPHA_HASH_WGSL` | Import |
| `./camera-depth.js` | `forwardClipZ` | Import |
| `./wgpu-fog.js` | `FOG_BINDING_BYTES` | Import |
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice` | Import |
| `./wgpu-bindings.js` | `MAP_BINDING_WGSL` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, UV_SHADER_LOCATION, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Functions: `createSpriteBindGroupLayout`
- Constants: `SPRITE_VIEW_PROJECTION_OFFSET`, `SPRITE_MODEL_OFFSET`, `SPRITE_TINT_OFFSET`, `SPRITE_UNIFORM_BYTES`, `SPRITE_UNIFORM_WGSL`, `SPRITE_SHADER_SOURCE`

---

### `packages/render-webgpu/src/scalar-volume-shader.ts` - scalar-volume-shader module

**Exports:**
- Constants: `scalarVolumeWgsl`

---

### `packages/render-webgpu/src/wgpu-readback-buffer.ts` - Copies a validated source range into a single outstanding mapping.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_MAP_MODE, GpuBuffer, GpuDevice` | Import |

**Exports:**
- Classes: `WgpuReadbackBuffer`
- Interfaces: `ComputeReadbackOptions`

---

### `packages/render-webgpu/src/wgpu-bindings.ts` - This backend's binding layout, **declared as data** (§7 of the R-1 plan).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-fog.js` | `FOG_BINDING_BYTES` | Import |
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice` | Import |

**Exports:**
- Functions: `createDrawBindGroupLayout`, `createTextureBindGroupLayout`, `createSurfaceBindGroupLayout`
- Constants: `DRAW_VIEW_PROJECTION_OFFSET`, `DRAW_MODEL_OFFSET`, `DRAW_COLOR_OFFSET`, `DRAW_NORMAL_OFFSET`, `DRAW_UNIFORM_BYTES`, `DRAW_UNIFORM_FLOATS`, `DRAW_UNIFORM_WGSL`, `MAP_BIND_GROUP_INDEX`, `MAP_TEXTURE_BINDING`, `MAP_SAMPLER_BINDING`, `MAP_BINDING_WGSL`, `SURFACE_MR_BINDING`, `SURFACE_SAMPLER_BINDING`, `SURFACE_NORMAL_BINDING`, `SURFACE_OCCLUSION_BINDING`, `SURFACE_EMISSIVE_BINDING`, `SURFACE_SPECULAR_INTENSITY_BINDING`, `SURFACE_SPECULAR_COLOR_BINDING`, `SURFACE_SPECULAR_INTENSITY_SAMPLER`, `SURFACE_SPECULAR_COLOR_SAMPLER`, `SURFACE_COAT_BINDING`, `SURFACE_COAT_SAMPLER`

---

### `packages/render-webgpu/src/wgpu-staging.ts` - Staging ring for dynamic buffer updates (§65) — WebGPU.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GpuBuffer, GpuDevice` | Import |

**Exports:**
- Classes: `WgpuStagingRing`
- Constants: `STAGING_DIRECT_THRESHOLD`, `STAGING_RING_FRAMES`

---

### `packages/render-webgpu/src/wgpu-pipeline-memo.ts` - A "same as the previous draw" fast path in front of {@link WgpuPipelineCache}

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuRenderPipeline` | Import (type-only) |
| `./wgpu-pipeline-cache.js` | `WgpuPipelineCache, WgpuPipelineDescriptor, WgpuPipelineKind` | Import (type-only) |
| `./wgpu-unlit.js` | `WgpuMorph` | Import (type-only) |
| `./wgpu-stencil.js` | `STENCIL_ALL_BITS, stencilDescriptor, WgpuStencilSource` | Import |

**Exports:**
- Classes: `WgpuPipelineMemo`
- Interfaces: `WgpuPipelineRequest`, `MutableWgpuPipelineRequest`
- Functions: `createPipelineRequest`

---

### `packages/render-webgpu/src/texture-region-copy.ts` - texture-region-copy module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `resolveTextureRegionCopy, Texture, RenderTarget, TextureRegionCopy` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |

**Exports:**
- Functions: `copyWebgpuTextureRegion`

---

### `packages/render-webgpu/src/wgpu-stencil.ts` - §57/§67 stencil parity for the WebGPU backend (WP-R1.7) — the per-frame

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderItem, RenderItemStencil` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuRenderPassEncoder` | Import (type-only) |
| `./wgpu-pipeline-cache.js` | `WgpuStencilDescriptor` | Import (type-only) |

**Exports:**
- Types: `WgpuStencilSource`
- Functions: `stencilDescriptor`, `applyStencilReference`, `frameWantsStencil`
- Constants: `STENCIL_ALL_BITS`, `CLEAR_STENCIL`

---

### `packages/render-webgpu/src/bounds-visibility.ts` - bounds-visibility module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Box3, Matrix4` |
| `@fourjs/render` | `projectVisibilityBounds, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-multisample.js` | `createTargetPipeline, targetPipeline` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_MAP_MODE, GpuDevice, GpuRenderPipeline` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |
| `./visibility-target.js` | `webgpuVisibilityTarget` | Import |

**Exports:**
- Functions: `queryWebgpuBoundsVisibility`

---

### `packages/render-webgpu/src/wgpu-lit.ts` - The Lambert-lit pipeline in hand-written WGSL (§57 `LitMaterial`, §68,

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-depth.js` | `forwardClipZ` | Import |
| `./wgpu-ies-registry.js` | `wgpuIes, wgpuProbeGrid` | Import |
| `./webgpu-device.js` | `GpuVertexBufferLayout` | Import (type-only) |
| `./wgpu-lights.js` | `HEMISPHERE_IRRADIANCE_WGSL, LIGHT_UNIFORM_WGSL, PUNCTUAL_LIGHT_WGSL, SHADED_MAP_BINDING_WGSL` | Import |
| `./wgpu-shadow.js` | `SHADOW_FACTOR_WGSL, SHADOW_LIGHT_UNIFORM_WGSL` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, MORPH_WEIGHT_WGSL, MORPH_DRAW_UNIFORM_WGSL, drawUniformWgslFor, morphHasNormals, morphInputWgsl, morphSumWgsl, morphTargetCount, morphVertexBufferLayouts, COLOR_BUFFER_LAYOUT, COLOR_SHADER_LOCATION, POSITION_BUFFER_LAYOUT, POSITION_SHADER_LOCATION, UV_BUFFER_LAYOUT, UV_SHADER_LOCATION, VERTEX_ENTRY_POINT, WgpuMorph` | Import |

**Exports:**
- Functions: `shadedVertexBufferLayouts`, `shadedVertexStageWgsl`, `litShaderSource`, `litFragmentStageWgsl`
- Constants: `NORMAL_SHADER_LOCATION`, `NORMAL_BUFFER_LAYOUT`, `INSTANCE_SHADER_LOCATION_BASE`, `INSTANCE_STRIDE_BYTES`, `INSTANCE_BUFFER_LAYOUT`, `NORMAL_MATRIX_WGSL`

---

### `packages/render-webgpu/src/wgpu-skinning.ts` - The skinned colour pipelines (§54, §62; RFC 0003) — a skinned variant of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `MAX_SKINNING_JOINTS, SKIN_PALETTE_FLOATS_PER_ROW, SKIN_PALETTE_TEXTURE_FORMAT, SKIN_PALETTE_TEXTURE_WIDTH` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-material-face.js` | `wgpuPrimitive` | Import |
| `./wgpu-depth-bias.js` | `biasKey, biasState` | Import |
| `./wgpu-multisample.js` | `createTargetPipeline` | Import |
| `./camera-depth.js` | `forwardClipZ, cameraDepthShader` | Import |
| `./wgpu-fog.js` | `withSceneFog` | Import |
| `./wgpu-ies-registry.js` | `wgpuIes, wgpuProbeGrid` | Import |
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE, GpuBindGroup, GpuBindGroupLayout, GpuBuffer, GpuDevice, GpuPipelineLayout, GpuRenderPipeline, GpuShaderModule, GpuTexture, GpuVertexBufferLayout` | Import |
| `./wgpu-bindings.js` | `DRAW_UNIFORM_WGSL, MAP_BINDING_WGSL` | Import |
| `./wgpu-lights.js` | `HEMISPHERE_IRRADIANCE_WGSL, LIGHT_UNIFORM_WGSL, PUNCTUAL_LIGHT_WGSL, SHADED_MAP_BINDING_WGSL` | Import |
| `./wgpu-lit.js` | `NORMAL_MATRIX_WGSL, litFragmentStageWgsl, shadedVertexBufferLayouts` | Import |
| `./wgpu-pipeline-cache.js` | `blendStateFor, blendKey, stencilStateFor, depthKey, depthCompareFor` | Import |
| `./wgpu-shadow.js` | `SHADOW_FACTOR_WGSL, SHADOW_LIGHT_UNIFORM_WGSL` | Import |
| `./wgpu-skinning-registry.js` | `setSkinningPipelineFactory, SkinnedLitPipeline, SkinnedPrograms, SkinnedUnlitPipeline, SkinningPipelineHost, WgpuSkinnedDrawDescriptor, WgpuSkinnedShadowDescriptor` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, POSITION_BUFFER_LAYOUT, POSITION_SHADER_LOCATION, VERTEX_ENTRY_POINT, unlitFragmentStageWgsl, unlitVertexBufferLayouts, MORPH_DRAW_UNIFORM_WGSL` | Import |

**Exports:**
- Functions: `skinnedPaletteBindGroupIndex`, `createJointPaletteBindGroupLayout`, `createJointPaletteTextureBindGroupLayout`, `skinningWgsl`, `skinnedUnlitVertexBufferLayouts`, `skinnedLitVertexBufferLayouts`, `skinnedShadowShaderSource`, `skinnedUnlitShaderSource`, `skinnedLitShaderSource`, `registerSkinningPipeline`
- Constants: `JOINTS_SHADER_LOCATION`, `WEIGHTS_SHADER_LOCATION`, `JOINTS_BUFFER_LAYOUT`, `WEIGHTS_BUFFER_LAYOUT`, `JOINT_PALETTE_BYTES`, `JOINT_PALETTE_FLOATS`, `JOINT_PALETTE_BINDING`, `JOINT_TEXTURE_BINDING`, `JOINT_TEXTURE_INFO_BINDING`, `JOINT_TEXTURE_INFO_STRIDE`, `SKINNED_SHADOW_VERTEX_BUFFER_LAYOUTS`, `SKINNED_SHADOW_SHADER_SOURCE`

---

### `packages/render-webgpu/src/wgpu-node-registry.ts` - The WebGPU node-material pipeline's registration slot (§60, §62; RFC 0001;

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node` |
| `@fourjs/render` | `EffectRenderPass` |
| `@fourjs/render` | `EffectDestinationRect` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `GraphEffect, NodeRenderItem, RenderItem, RenderStatistics, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GpuBindGroup, GpuDevice, GpuRenderPassEncoder, GpuTextureView` | Import (type-only) |
| `./wgpu-geometry.js` | `WgpuGeometryCache` | Import (type-only) |
| `./wgpu-render-target.js` | `WgpuCacheableRenderTarget, WgpuRenderTargetCache` | Import (type-only) |
| `./wgpu-texture.js` | `WgpuTextureCache` | Import (type-only) |

**Exports:**
- Interfaces: `WgpuNodePipelineHost`, `WgpuNodeFrameState`, `WgpuNodeMaterialPipelines`, `WgpuNodeMaterialPipelineFactory`
- Types: `WgpuNodeItemMaterial`
- Functions: `setWebgpuNodeMaterialPipelineFactory`, `resolveWebgpuNodeMaterialPipelineFactory`, `clearRegisteredWebgpuNodeMaterialPipeline`

---

### `packages/render-webgpu/src/skinning-compute.ts` - skinning-compute module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/render` | `ComputeBuffer, Mesh` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |
| `./wgpu-compute.js` | `WgpuComputeBuffer` | Import (type-only) |

**Exports:**
- Classes: `WebgpuSkinningCompute`

---

### `packages/render-webgpu/src/wgpu-cube-background.ts` - wgpu-cube-background module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-multisample.js` | `createTargetPipeline` | Import |
| `./webgpu-device.js` | `GpuBindGroupLayout, GpuDevice, GpuRenderPipeline` | Import (type-only) |

**Exports:**
- Classes: `WgpuCubeBackground`
- Constants: `textureBackgroundSource`

---

### `packages/render-webgpu/src/wgpu-render-target.ts` - GPU-side render targets for the WebGPU backend: one colour (and optional

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderTarget` |
| `@fourjs/render` | `RenderTargetPool, renderTargetByteLength, warnDisposedInUse, PassUsageRecord, TransientTargetKey, TransientTargetUsage` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_TEXTURE_USAGE, GpuBindGroup, GpuBindGroupLayout, GpuDevice, GpuSampler, GpuTexture, GpuTextureView` | Import |
| `./wgpu-bindings.js` | `MAP_SAMPLER_BINDING, MAP_TEXTURE_BINDING` | Import |

**Exports:**
- Classes: `WgpuRenderTargetCache`, `WgpuTransientTargetPool`
- Interfaces: `WgpuRenderTargetRecord`
- Types: `WgpuCacheableRenderTarget`
- Functions: `renderTargetDepthFormat`, `transientUsageOf`
- Constants: `RENDER_TARGET_COLOR_FORMAT`, `RENDER_TARGET_DEPTH_FORMAT`, `RENDER_TARGET_DEPTH_TEXTURE_FORMAT`, `RENDER_TARGET_DEPTH_STENCIL_FORMAT`

---

### `packages/render-webgpu/src/wgpu-storage-texture.ts` - wgpu-storage-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/materials` | `integerSampleType` |
| `@fourjs/render` | `ExternalTexture, ComputeTextureBinding` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-bindings.js` | `createTextureBindGroupLayout, MAP_TEXTURE_BINDING, MAP_SAMPLER_BINDING` | Import |
| `./webgpu-device.js` | `GPU_TEXTURE_USAGE, GpuDevice, GpuTexture, GpuTextureView` | Import |

**Exports:**
- Classes: `WgpuStorageTexture`
- Interfaces: `StorageTextureOptions`
- Types: `StorageTextureFormat`

---

### `packages/render-webgpu/src/color-attachments.ts` - color-attachments module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/render` | `validateColorAttachments, RenderTarget, AttachmentShader` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wgpu-multisample.js` | `targetColorAttachment` | Import |
| `./wgpu-geometry.js` | `submitMeshDraw` | Import |
| `./webgpu-device.js` | `GpuDevice, GpuBindGroup, GpuBindGroupLayout, GpuRenderPipeline` | Import (type-only) |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |
| `./target-resources.js` | `webgpuTargetResources` | Import |

**Exports:**
- Classes: `WebgpuColorAttachmentPass`

---

### `packages/render-webgpu/src/framebuffer-copy.ts` - framebuffer-copy module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `resolveFramebufferCopy, FramebufferCopyRegion, RenderTarget, Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |

**Exports:**
- Functions: `copyWebgpuFramebufferToTexture`

---

### `packages/render-webgpu/src/wgpu-geometry.ts` - Per-device store of uploaded geometry (§61, §64 stage 7) — the WebGPU twin of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `countDraw` |
| `@fourjs/render` | `RenderItem, RenderStatistics` |
| `@fourjs/render` | `warnDisposedInUse` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_BUFFER_USAGE, GpuBuffer, GpuDevice, GpuRenderPassEncoder` | Import |
| `./wgpu-compute.js` | `WgpuComputeBuffer` | Import (type-only) |
| `./wgpu-staging.js` | `WgpuStagingRing` | Import |

**Exports:**
- Classes: `WgpuGeometryCache`
- Interfaces: `WgpuGeometryRecord`
- Types: `CacheableGeometry`
- Functions: `geometryTopology`, `submitMeshDraw`

---

### `packages/render-webgpu/src/texture-slice.ts` - texture-slice module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Rectangle2` |
| `@fourjs/render` | `textureSliceSize, validateReadbackRegion, validateTextureSliceCopy, Renderer, RenderTarget, TextureSlice, TextureSliceTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_SHADER_STAGE, GpuBindGroupLayout, GpuDevice, GpuRenderPipeline, GpuTexture, GpuTextureView` | Import |
| `./target-resources.js` | `webgpuTargetResources` | Import |
| `./wgpu-readback.js` | `readTexturePixels` | Import |
| `./webgpu-renderer.js` | `WebgpuRenderer` | Import (type-only) |

**Exports:**
- Functions: `copyWebgpuTextureSlice`, `renderWebgpuTextureSlice`, `readWebgpuTextureSlice`

---

### `packages/render-webgpu/src/fxaa-r187.wgsl.ts` - fxaa-r187.wgsl module

**Exports:**
- Constants: `FXAA_R187_WGSL`

---

### `packages/render-webgpu/src/wgpu-texture.ts` - GPU-side textures and samplers for the WebGPU backend: one `GPUTexture` per

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `integerSampleType` |
| `@fourjs/core` | `textureBlockLayouts, TextureBlockFormat` |
| `@fourjs/math` | `linearToSrgb, srgbToLinear` |
| `@fourjs/render` | `textureTexelBytes, float16Words, encodeFloat16, decodeFloat16` |
| `@fourjs/core` | `DEV, FourError, devWarnOnce` |
| `@fourjs/render` | `RenderItem` |
| `@fourjs/render` | `warnDisposedInUse` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgpu-device.js` | `GPU_TEXTURE_USAGE, GpuBindGroup, GpuBindGroupLayout, GpuDevice, GpuPipelineLayout, GpuRenderPipeline, GpuSampler, GpuShaderModule, GpuTexture, GpuTextureView` | Import |
| `./wgpu-bindings.js` | `MAP_SAMPLER_BINDING, MAP_TEXTURE_BINDING, createTextureBindGroupLayout` | Import |
| `./wgpu-unlit.js` | `FRAGMENT_ENTRY_POINT, VERTEX_ENTRY_POINT` | Import |

**Exports:**
- Classes: `WgpuTextureCache`
- Interfaces: `ResolvedSamplerState`, `WgpuTextureRecord`
- Types: `WgpuCacheableTexture`
- Functions: `compressedFeature`, `supportedCompressedFormats`, `mipLevelCount`, `textureByteLength`, `downsampleVolume`, `samplerKey`
- Constants: `MIPMAP_SHADER_SOURCE`

---

<a id="packages-text-dependencies"></a>

## Packages/text Dependencies

### `packages/text/src/line-break.ts` - UAX #14-lite line breaking for {@link layoutText}'s `wrapWidth` packet

**Exports:**
- Interfaces: `Wrappable`
- Types: `LineBreakOpportunity`
- Functions: `lineBreakOpportunity`, `canBreakAfter`, `canBreakBefore`, `wrapToWidth`

---

### `packages/text/src/typeface.ts` - typeface module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, projectedExtrusionGeometry, applyExtrusionUVs, ExtrudeGeometryOptions, ExtrusionUVMapper, extractPathShapes, isContourClockwise, Path, extrudeGeometry, mergeGeometries, polygonGeometry2D` |

**Exports:**
- Classes: `TypefaceFont`
- Interfaces: `TypefaceLayoutOptions`, `TypefaceGeometryOptions`
- Functions: `textGeometry`, `geometryFromGlyphPaths`

---

### `packages/text/src/index.ts` - `@fourjs/text` — bitmap text at §56's MVP tier.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bitmap-font.js` | `BUILTIN_FONT, createBitmapFont, glyphFor, glyphPixel, glyphToAscii` | Re-export |
| `./glyph-atlas.js` | `buildGlyphAtlas` | Re-export |
| `./text-layout.js` | `layoutText` | Re-export |
| `./line-break.js` | `canBreakAfter, canBreakBefore, lineBreakOpportunity, wrapToWidth` | Re-export |
| `./shaping.js` | `IdentityShapingEngine, DEFAULT_MAXIMUM_FONT_BYTES, validateFontBytes` | Re-export |
| `./typeface.js` | `TypefaceFont, textGeometry, TypefaceLayoutOptions, TypefaceGeometryOptions` | Re-export |
| `./sdf-atlas.js` | `createSdfGlyphAtlas, SdfGlyphAtlas` | Re-export |
| `./msdf-atlas.js` | `createMsdfGlyphAtlas, medianOfThree, MsdfGlyphAtlas` | Re-export |
| `./bitmap-font.js` | `BitmapFont, BitmapFontOptions, BitmapGlyph` | Re-export (type-only) |
| `./glyph-atlas.js` | `GlyphAtlas, GlyphAtlasEntry, GlyphAtlasOptions` | Re-export (type-only) |
| `./text-layout.js` | `TextAlign, TextLayout, TextLayoutOptions, TextQuad` | Re-export (type-only) |
| `./line-break.js` | `LineBreakOpportunity, Wrappable` | Re-export (type-only) |
| `./shaping.js` | `ShapingDirection, ShapedGlyph, ShapedRun, ShapeQuery, ShapingEngine` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `BUILTIN_FONT`, `createBitmapFont`, `glyphFor`, `glyphPixel`, `glyphToAscii`, `buildGlyphAtlas`, `layoutText`, `canBreakAfter`, `canBreakBefore`, `lineBreakOpportunity`, `wrapToWidth`, `IdentityShapingEngine`, `DEFAULT_MAXIMUM_FONT_BYTES`, `validateFontBytes`, `TypefaceFont`, `textGeometry`, `TypefaceLayoutOptions`, `TypefaceGeometryOptions`, `createSdfGlyphAtlas`, `SdfGlyphAtlas`, `createMsdfGlyphAtlas`, `medianOfThree`, `MsdfGlyphAtlas`, `BitmapFont`, `BitmapFontOptions`, `BitmapGlyph`, `GlyphAtlas`, `GlyphAtlasEntry`, `GlyphAtlasOptions`, `TextAlign`, `TextLayout`, `TextLayoutOptions`, `TextQuad`, `LineBreakOpportunity`, `Wrappable`, `ShapingDirection`, `ShapedGlyph`, `ShapedRun`, `ShapeQuery`, `ShapingEngine`

---

### `packages/text/src/glyph-atlas.ts` - `buildGlyphAtlas` (§56 MVP tier) — every glyph of a {@link BitmapFont} packed

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bitmap-font.js` | `BitmapFont, BitmapGlyph` | Import (type-only) |
| `./bitmap-font.js` | `BUILTIN_FONT, glyphPixel` | Import |

**Exports:**
- Interfaces: `GlyphAtlasEntry`, `GlyphAtlas`, `GlyphAtlasOptions`
- Functions: `buildGlyphAtlas`

---

### `packages/text/src/sdf-atlas.ts` - Maps one signed distance in atlas texels to an 8-bit encoded channel value

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./glyph-atlas.js` | `GlyphAtlas` | Import (type-only) |

**Exports:**
- Interfaces: `SdfGlyphAtlas`
- Functions: `encodeSignedDistanceByte`, `createSdfGlyphAtlas`

---

### `packages/text/src/bitmap-font.ts` - A built-in, dependency-free monospace bitmap font (§56 MVP tier).

**Exports:**
- Interfaces: `BitmapGlyph`, `BitmapFont`, `BitmapFontOptions`
- Functions: `createBitmapFont`, `glyphFor`, `glyphPixel`, `glyphToAscii`
- Constants: `BUILTIN_FONT`

---

### `packages/text/src/opentype.ts` - Arguments of {@link createOpenTypeMsdfAtlas}.

**External Dependencies:**
| Package | Import |
|---------|--------|
| `opentype.js/dist/opentype.mjs` | `parse, OpenTypeFont, OpenTypePathCommand` |

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./msdf-atlas.js` | `createMsdfGlyphAtlas, medianOfThree, MsdfGlyphAtlas` | Import |
| `./glyph-atlas.js` | `GlyphAtlas, GlyphAtlasEntry` | Import (type-only) |
| `./shaping.js` | `validateFontBytes` | Import |
| `./typeface.js` | `TypefaceFont` | Import |

**Exports:**
- Interfaces: `OpenTypeTypefaceOptions`, `OpenTypeMsdfAtlasOptions`, `OpenTypeGlyphOutline`
- Functions: `curveSubdivisionsForPixelsPerEm`, `parseOpenTypeTypeface`, `edgeSubsets`, `openTypeGlyphOutline`, `createOpenTypeMsdfAtlas`

---

### `packages/text/src/msdf-atlas.ts` - The middle of three values — MSDF's channel combiner.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./glyph-atlas.js` | `GlyphAtlas` | Import (type-only) |
| `./sdf-atlas.js` | `encodeSignedDistanceByte` | Import |

**Exports:**
- Interfaces: `MsdfGlyphAtlas`
- Functions: `medianOfThree`, `createMsdfGlyphAtlas`

---

### `packages/text/src/shaping.ts` - The writing direction of a run. The engines in this package support only

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Disposable` |

**Exports:**
- Classes: `IdentityShapingEngine`
- Interfaces: `ShapedGlyph`, `ShapedRun`, `ShapeQuery`, `ShapingEngine`
- Types: `ShapingDirection`
- Functions: `validateFontBytes`, `validateShapingDirection`
- Constants: `DEFAULT_MAXIMUM_FONT_BYTES`

---

### `packages/text/src/text-layout.ts` - `layoutText` (§56 MVP tier) — a string plus a {@link GlyphAtlas} becomes a

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shaping.js` | `IdentityShapingEngine, ShapeQuery, ShapedRun, ShapingEngine, ShapingDirection` | Import |
| `./glyph-atlas.js` | `GlyphAtlas, GlyphAtlasEntry` | Import (type-only) |
| `./line-break.js` | `canBreakAfter, canBreakBefore, wrapToWidth, Wrappable` | Import |

**Exports:**
- Interfaces: `TextQuad`, `TextLayoutOptions`, `TextLayout`
- Types: `TextAlign`, `ParagraphBidiShape`
- Functions: `registerDefaultParagraphBidi`, `layoutText`

---

<a id="packages-math-dependencies"></a>

## Packages/math Dependencies

### `packages/math/src/color-interchange.ts` - color-interchange module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color.js` | `hslToRGB, rgbToHSL, ColorRGB` | Import |
| `./color-management.js` | `ColorManagement` | Import |

**Exports:**
- Functions: `unpackRgbHex`, `packRgbHex`, `formatRgbStyle`, `offsetRgbHSL`, `lerpRgbHSL`

---

### `packages/math/src/matrix3.ts` - Default tolerance for {@link Matrix3.equalsApprox}. See `vector2.ts` for the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vector3.js` | `Vector3` | Import (type-only) |
| `./vector2.js` | `Vector2` | Import (type-only) |
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |

**Exports:**
- Classes: `Matrix3`
- Functions: `writeNormalMatrixOrIdentity`

---

### `packages/math/src/triangle.ts` - triangle module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./plane.js` | `Plane` | Import |
| `./vector2.js` | `Vector2` | Import (type-only) |
| `./vector4.js` | `Vector4` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Triangle`

---

### `packages/math/src/vector3.ts` - Default tolerance for {@link Vector3.equalsApprox}. See `vector2.ts` for the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./quaternion.js` | `Quaternion` | Import (type-only) |
| `./matrix3.js` | `Matrix3` | Import (type-only) |
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |

**Exports:**
- Classes: `Vector3`
- Functions: `axisLengthSquared`
- Constants: `lookRight`, `lookUp`, `lookBack`

---

### `packages/math/src/convert-rgba-pixels.ts` - convert-rgba-pixels module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color-management.js` | `ColorManagement` | Import (type-only) |
| `./color.js` | `ColorRGB` | Import (type-only) |

**Exports:**
- Types: `RgbaPixelBuffer`
- Functions: `convertRgbaPixels`

---

### `packages/math/src/ray-triangle.ts` - ray-triangle module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Functions: `rayTriangleParameter`

---

### `packages/math/src/hsv.ts` - hsv module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color.js` | `ColorRGB` | Import (type-only) |

**Exports:**
- Types: `ColorHSV`
- Functions: `hsvToRGB`, `rgbToHSV`

---

### `packages/math/src/rectangle2.ts` - Default tolerance for {@link Rectangle2.equalsApprox}. See `vector2.ts` for

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |

**Exports:**
- Classes: `Rectangle2`

---

### `packages/math/src/ray.ts` - A forward half-line with parameterization origin + t * direction. Directions

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./ray-triangle.js` | `rayTriangleParameter` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./ray-box.js` | `rayBoxParameter` | Import |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Ray`

---

### `packages/math/src/proper-euler.ts` - proper-euler module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./quaternion.js` | `Quaternion` | Import (type-only) |

**Exports:**
- Types: `ProperEulerOrder`
- Functions: `setQuaternionFromProperEuler`

---

### `packages/math/src/plane.ts` - plane module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./line3.js` | `Line3` | Import (type-only) |
| `./matrix3.js` | `Matrix3` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Plane`

---

### `packages/math/src/euler.ts` - euler module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./matrix4.js` | `Matrix4` | Import |
| `./quaternion.js` | `Quaternion, EulerOrder` | Import |
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Classes: `Euler`

---

### `packages/math/src/index.ts` - Package entry point for @fourjs/math (re-exports 85 symbols)

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./convert-rgba-pixels.js` | `convertRgbaPixels, RgbaPixelBuffer` | Re-export |
| `./color-management.js` | `ColorManagement, RgbSpaceDefinition` | Re-export |
| `./temperature-color.js` | `kelvinToLinearRGB` | Re-export |
| `./alloc-counter.js` | `constructionCount, resetConstructionCount` | Re-export |
| `./box2.js` | `Box2` | Re-export |
| `./box3.js` | `Box3` | Re-export |
| `./box-triangle.js` | `boxIntersectsTriangle` | Re-export |
| `./sphere.js` | `Sphere` | Re-export |
| `./hsv.js` | `hsvToRGB, rgbToHSV, ColorHSV` | Re-export |
| `./color.js` | `ColorHSL, hslToRGB, rgbToHSL, linearToSrgb, linearToSrgbRGB, linearToSrgbRGBA, parseColor, parseColorRGB, srgbToLinear, srgbToLinearRGB, srgbToLinearRGBA` | Re-export |
| `./cylindrical.js` | `Cylindrical` | Re-export |
| `./frustum.js` | `Frustum` | Re-export |
| `./gradient-noise.js` | `improvedNoise, SimplexNoise` | Re-export |
| `./math-utils.js` | `MathUtils` | Re-export |
| `./curve-interpolations.js` | `quadraticBezier, cubicBezier, catmullRom` | Re-export |
| `./capsule-triangle.js` | `capsuleTriangleContact, CapsuleTriangleContact` | Re-export |
| `./capsule.js` | `Capsule` | Re-export |
| `./line3.js` | `Line3` | Re-export |
| `./matrix2.js` | `Matrix2` | Re-export |
| `./matrix3.js` | `Matrix3, writeNormalMatrixOrIdentity` | Re-export |
| `./plane.js` | `Plane` | Re-export |
| `./triangle.js` | `Triangle` | Re-export |
| `./matrix4.js` | `Matrix4, WebGLCoordinateSystem, WebGPUCoordinateSystem` | Re-export |
| `./quaternion.js` | `Quaternion` | Re-export |
| `./proper-euler.js` | `setQuaternionFromProperEuler, ProperEulerOrder` | Re-export |
| `./euler.js` | `Euler` | Re-export |
| `./obb.js` | `OBB` | Re-export |
| `./ray.js` | `Ray` | Re-export |
| `./ray-box.js` | `rayBoxParameter` | Re-export |
| `./rectangle2.js` | `Rectangle2` | Re-export |
| `./scalar-color-map.js` | `ScalarColorMap, ScalarColorPalette, ScalarColorStop` | Re-export |
| `./spherical.js` | `Spherical` | Re-export |
| `./spherical-harmonics3.js` | `SphericalHarmonics3` | Re-export |
| `./vector2.js` | `Vector2` | Re-export |
| `./vector3.js` | `Vector3` | Re-export |
| `./vector4.js` | `Vector4` | Re-export |
| `./rgb-spaces.js` | `convertRgbColor, rgbLuminance, RgbColorSpace` | Re-export |
| `./random-spatial.js` | `sampleRotation, sampleUnitDirection, sampleVectorComponents, UniformRandomSource` | Re-export |
| `./random-scalar.js` | `createMulberry32, sampleUuid` | Re-export |
| `./color-interchange.js` | `unpackRgbHex, packRgbHex, formatRgbStyle, offsetRgbHSL, lerpRgbHSL` | Re-export |
| `./path-frames.js` | `computePathFrames, PathFrames` | Re-export |
| `./ray-triangle.js` | `rayTriangleParameter` | Re-export |
| `./color.js` | `ColorRGB, ColorRGBA, ColorSpace` | Re-export (type-only) |
| `./math-utils.js` | `ComponentArray` | Re-export (type-only) |
| `./matrix4.js` | `DepthRange` | Re-export (type-only) |
| `./quaternion.js` | `EulerOrder, QuaternionArray` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `convertRgbaPixels`, `RgbaPixelBuffer`, `ColorManagement`, `RgbSpaceDefinition`, `kelvinToLinearRGB`, `constructionCount`, `resetConstructionCount`, `Box2`, `Box3`, `boxIntersectsTriangle`, `Sphere`, `hsvToRGB`, `rgbToHSV`, `ColorHSV`, `ColorHSL`, `hslToRGB`, `rgbToHSL`, `linearToSrgb`, `linearToSrgbRGB`, `linearToSrgbRGBA`, `parseColor`, `parseColorRGB`, `srgbToLinear`, `srgbToLinearRGB`, `srgbToLinearRGBA`, `Cylindrical`, `Frustum`, `improvedNoise`, `SimplexNoise`, `MathUtils`, `quadraticBezier`, `cubicBezier`, `catmullRom`, `capsuleTriangleContact`, `CapsuleTriangleContact`, `Capsule`, `Line3`, `Matrix2`, `Matrix3`, `writeNormalMatrixOrIdentity`, `Plane`, `Triangle`, `Matrix4`, `WebGLCoordinateSystem`, `WebGPUCoordinateSystem`, `Quaternion`, `setQuaternionFromProperEuler`, `ProperEulerOrder`, `Euler`, `OBB`, `Ray`, `rayBoxParameter`, `Rectangle2`, `ScalarColorMap`, `ScalarColorPalette`, `ScalarColorStop`, `Spherical`, `SphericalHarmonics3`, `Vector2`, `Vector3`, `Vector4`, `convertRgbColor`, `rgbLuminance`, `RgbColorSpace`, `sampleRotation`, `sampleUnitDirection`, `sampleVectorComponents`, `UniformRandomSource`, `createMulberry32`, `sampleUuid`, `unpackRgbHex`, `packRgbHex`, `formatRgbStyle`, `offsetRgbHSL`, `lerpRgbHSL`, `computePathFrames`, `PathFrames`, `rayTriangleParameter`, `ColorRGB`, `ColorRGBA`, `ColorSpace`, `ComponentArray`, `DepthRange`, `EulerOrder`, `QuaternionArray`

---

### `packages/math/src/random-scalar.ts` - random-scalar module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./random-spatial.js` | `UniformRandomSource` | Import (type-only) |

**Exports:**
- Functions: `createMulberry32`, `sampleUuid`

---

### `packages/math/src/vector4.ts` - Default tolerance for {@link Vector4.equalsApprox}. See `vector2.ts` for the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./quaternion.js` | `Quaternion` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./alloc-counter.js` | `noteConstruction` | Import |

**Exports:**
- Classes: `Vector4`

---

### `packages/math/src/path-frames.ts` - path-frames module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./quaternion.js` | `Quaternion` | Import |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Interfaces: `PathFrames`
- Functions: `computePathFrames`

---

### `packages/math/src/spherical.ts` - spherical module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Classes: `Spherical`

---

### `packages/math/src/gradient-noise.ts` - Ken Perlin’s reference permutation for improved noise.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./math-utils.js` | `MathUtils` | Import |

**Exports:**
- Classes: `SimplexNoise`
- Functions: `improvedNoise`

---

### `packages/math/src/capsule.ts` - capsule module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./box3.js` | `Box3` | Import (type-only) |
| `./line3.js` | `Line3` | Import |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Capsule`

---

### `packages/math/src/line3.ts` - line3 module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./project-point.js` | `transformHomogeneousPoint` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Line3`

---

### `packages/math/src/temperature-color.ts` - Approximates the linear RGB of a light with a given correlated color

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color.js` | `srgbToLinearRGB, ColorRGB` | Import |

**Exports:**
- Functions: `kelvinToLinearRGB`

---

### `packages/math/src/project-point.ts` - project-point module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Functions: `transformHomogeneousPoint`

---

### `packages/math/src/color.ts` - Colour value types, the sRGB transfer functions, and CSS colour-string

**Exports:**
- Types: `ColorRGB`, `ColorRGBA`, `ColorSpace`, `ColorHSL`
- Functions: `srgbToLinear`, `linearToSrgb`, `srgbToLinearRGB`, `linearToSrgbRGB`, `srgbToLinearRGBA`, `linearToSrgbRGBA`, `hslToRGB`, `rgbToHSL`, `parseColor`, `parseColorRGB`

---

### `packages/math/src/box3.ts` - box3 module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./project-point.js` | `transformHomogeneousPoint` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Box3`

---

### `packages/math/src/math-utils.ts` - math-utils module

**Exports:**
- Types: `ComponentArray`
- Constants: `MathUtils`

---

### `packages/math/src/random-spatial.ts` - random-spatial module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./quaternion.js` | `Quaternion` | Import |
| `./vector2.js` | `Vector2` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |
| `./vector4.js` | `Vector4` | Import (type-only) |

**Exports:**
- Interfaces: `UniformRandomSource`
- Functions: `sampleVectorComponents`, `sampleUnitDirection`, `sampleRotation`

---

### `packages/math/src/box2.ts` - box2 module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./vector2.js` | `Vector2` | Import |

**Exports:**
- Classes: `Box2`

---

### `packages/math/src/vector2.ts` - Default tolerance for {@link Vector2.equalsApprox}. Chosen to sit a little

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./matrix3.js` | `Matrix3` | Import (type-only) |
| `./alloc-counter.js` | `noteConstruction` | Import |

**Exports:**
- Classes: `Vector2`

---

### `packages/math/src/cylindrical.ts` - cylindrical module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Classes: `Cylindrical`

---

### `packages/math/src/frustum.ts` - The six clip planes of a view-projection matrix (§87) — the primitive a

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./matrix4.js` | `DepthRange, Matrix4` | Import (type-only) |
| `./plane.js` | `Plane` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Classes: `Frustum`

---

### `packages/math/src/matrix2.ts` - matrix2 module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |

**Exports:**
- Classes: `Matrix2`

---

### `packages/math/src/box-triangle.ts` - box-triangle module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./box3.js` | `Box3` | Import (type-only) |
| `./triangle.js` | `Triangle` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Functions: `boxIntersectsTriangle`

---

### `packages/math/src/spherical-harmonics3.ts` - spherical-harmonics3 module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `SphericalHarmonics3`

---

### `packages/math/src/curve-interpolations.ts` - curve-interpolations module

**Exports:**
- Functions: `quadraticBezier`, `cubicBezier`, `catmullRom`

---

### `packages/math/src/matrix4.ts` - Default tolerance for {@link Matrix4.equalsApprox}. See `vector2.ts` for the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./matrix3.js` | `Matrix3` | Import (type-only) |
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./quaternion.js` | `setQuaternionFromBasis, Quaternion` | Import |
| `./vector3.js` | `axisLengthSquared, lookBack, lookRight, lookUp, Vector3` | Import |

**Exports:**
- Classes: `Matrix4`
- Types: `DepthRange`
- Constants: `WebGLCoordinateSystem`, `WebGPUCoordinateSystem`

---

### `packages/math/src/capsule-triangle.ts` - Finds two-sided contact with a filled triangle, including tangencies,

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./capsule.js` | `Capsule` | Import (type-only) |
| `./triangle.js` | `Triangle` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `CapsuleTriangleContact`
- Functions: `capsuleTriangleContact`

---

### `packages/math/src/color-management.ts` - color-management module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color.js` | `ColorRGB, ColorRGBA` | Import (type-only) |
| `./matrix3.js` | `Matrix3` | Import |
| `./rgb-spaces.js` | `toXyz, fromXyz, transform` | Import |

**Exports:**
- Classes: `ColorManagement`
- Interfaces: `RgbSpaceDefinition`

---

### `packages/math/src/sphere.ts` - sphere module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./box3.js` | `Box3` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `Sphere`

---

### `packages/math/src/obb.ts` - Transforms the center and refits the eight transformed corners in an

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./box3.js` | `Box3` | Import (type-only) |
| `./matrix3.js` | `Matrix3` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./ray-box.js` | `rayBoxParameter` | Import |
| `./ray.js` | `Ray` | Import (type-only) |
| `./vector3.js` | `Vector3` | Import |

**Exports:**
- Classes: `OBB`

---

### `packages/math/src/scalar-color-map.ts` - scalar-color-map module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color.js` | `ColorRGB` | Import (type-only) |

**Exports:**
- Classes: `ScalarColorMap`
- Types: `ScalarColorStop`, `ScalarColorPalette`

---

### `packages/math/src/quaternion.ts` - Above this dot product the two ends of a {@link Quaternion.slerp} are treated

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alloc-counter.js` | `noteConstruction` | Import |
| `./matrix4.js` | `Matrix4` | Import (type-only) |
| `./vector3.js` | `lookBack, lookRight, lookUp, Vector3` | Import |

**Exports:**
- Classes: `Quaternion`
- Types: `EulerOrder`, `QuaternionArray`
- Functions: `setQuaternionFromBasis`

---

### `packages/math/src/rgb-spaces.ts` - Row-major D65 transforms derived from the CIE xy primaries of IEC sRGB,

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color.js` | `linearToSrgb, srgbToLinear, ColorRGB, ColorRGBA` | Import |

**Exports:**
- Types: `RgbColorSpace`
- Functions: `transform`, `convertRgbColor`, `rgbLuminance`
- Constants: `toXyz`, `fromXyz`

---

### `packages/math/src/alloc-counter.ts` - Allocation instrumentation for the math types (§7b, §83).

**Exports:**
- Functions: `noteConstruction`, `constructionCount`, `resetConstructionCount`

---

### `packages/math/src/ray-box.ts` - Finds the first forward parameter of an axis-aligned box, or -1 on a miss.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vector3.js` | `Vector3` | Import (type-only) |

**Exports:**
- Functions: `rayBoxParameter`

---

<a id="packages-ui-dependencies"></a>

## Packages/ui Dependencies

### `packages/ui/src/progress.ts` - `ProgressIndicator` (§73) — a value shown, never edited (2026-08-07, A-12).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./numbers.js` | `fractionOf, requireFinite` | Import |
| `./panel.js` | `Panel, PanelOptions` | Import |

**Exports:**
- Classes: `ProgressIndicator`
- Interfaces: `ProgressIndicatorOptions`

---

### `packages/ui/src/canvas-view.ts` - `CanvasViewWidget` (§73's "canvas view"; RFC 0004, accepted 2026-08-21) — a

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./numbers.js` | `requireFinite` | Import |
| `./widget.js` | `UIWidget, UIWidgetOptions` | Import |

**Exports:**
- Classes: `CanvasViewWidget`
- Interfaces: `CanvasViewWidgetOptions`

---

### `packages/ui/src/capabilities.ts` - This package's §81 capability token (RFC 0002).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./control-registry.js` | `UIControlRegistry` | Import (type-only) |

**Exports:**
- Constants: `UI_CONTROLS`

---

### `packages/ui/src/image.ts` - `ImageWidget` (§73's "image") — a box, a source key, and an intrinsic size

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./numbers.js` | `requireNonNegative` | Import |
| `./widget.js` | `UIWidget, UIWidgetOptions` | Import |

**Exports:**
- Classes: `ImageWidget`
- Interfaces: `ImageWidgetOptions`

---

### `packages/ui/src/control-registry.ts` - The §81 UI-control registry — a named map of widget constructors a host

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./widget.js` | `UIWidget` | Import (type-only) |

**Exports:**
- Classes: `UIControlRegistry`
- Types: `UIControlConstructor`

---

### `packages/ui/src/numbers.ts` - Numeric guards and range arithmetic shared by the §73 controls that carry a

**Exports:**
- Functions: `requireFinite`, `requireNonNegative`, `resolveValue`, `fractionOf`

---

### `packages/ui/src/index.ts` - `@fourjs/ui` — retained-mode UI at §113a's MVP tier (§73–§75).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./capabilities.js` | `UI_CONTROLS` | Re-export |
| `./control-registry.js` | `UIControlRegistry` | Re-export |
| `./accessibility.js` | `accessibilityElementId, installAccessibilityMirror, prefersReducedMotion` | Re-export |
| `./button.js` | `Button` | Re-export |
| `./canvas-view.js` | `CanvasViewWidget` | Re-export |
| `./checkable.js` | `CheckableWidget, Checkbox, Toggle` | Re-export |
| `./image.js` | `ImageWidget` | Re-export |
| `./keyboard.js` | `collectFocusOrder, installKeyboardTraversal, keyboardFocusTarget` | Re-export |
| `./label.js` | `Label` | Re-export |
| `./panel.js` | `Panel` | Re-export |
| `./progress.js` | `ProgressIndicator` | Re-export |
| `./radio.js` | `RadioButton, checkedRadio, collectRadioGroup` | Re-export |
| `./slider.js` | `Slider` | Re-export |
| `./widget.js` | `Insets, UIWidget, UI_LAYOUT_AUTHORITY, UI_STAGED, applyInsets, collectPickables, focusedWidget, isUIWidget, registerAccessibilitySync` | Re-export |
| `./control-registry.js` | `UIControlConstructor` | Re-export (type-only) |
| `./accessibility.js` | `AccessibilityMirror, AccessibilityMirrorOptions, AccessibilityMirrorRoot, DocumentLike, ElementLike, ElementStyleLike` | Re-export (type-only) |
| `./button.js` | `ButtonOptions` | Re-export (type-only) |
| `./canvas-view.js` | `CanvasViewWidgetOptions` | Re-export (type-only) |
| `./checkable.js` | `CheckableWidgetOptions, CheckboxOptions, ToggleOptions` | Re-export (type-only) |
| `./image.js` | `ImageWidgetOptions` | Re-export (type-only) |
| `./keyboard.js` | `KeyboardTraversalOptions` | Re-export (type-only) |
| `./label.js` | `LabelOptions` | Re-export (type-only) |
| `./panel.js` | `LayoutAlign, LayoutDirection, LayoutJustify, LayoutType, PanelLayout, PanelOptions` | Re-export (type-only) |
| `./progress.js` | `ProgressIndicatorOptions` | Re-export (type-only) |
| `./radio.js` | `RadioButtonOptions` | Re-export (type-only) |
| `./slider.js` | `SliderOptions, SliderOrientation` | Re-export (type-only) |
| `./widget.js` | `AccessibilitySync, InsetsInit, UIFocusEvent, UIWidgetOptions, WidgetAccessibility, WidgetActivateEvent, WidgetActivationSource, WidgetSkin, WidgetStateChangeEvent, WidgetStateSnapshot, WidgetValueChangeEvent` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `UI_CONTROLS`, `UIControlRegistry`, `accessibilityElementId`, `installAccessibilityMirror`, `prefersReducedMotion`, `Button`, `CanvasViewWidget`, `CheckableWidget`, `Checkbox`, `Toggle`, `ImageWidget`, `collectFocusOrder`, `installKeyboardTraversal`, `keyboardFocusTarget`, `Label`, `Panel`, `ProgressIndicator`, `RadioButton`, `checkedRadio`, `collectRadioGroup`, `Slider`, `Insets`, `UIWidget`, `UI_LAYOUT_AUTHORITY`, `UI_STAGED`, `applyInsets`, `collectPickables`, `focusedWidget`, `isUIWidget`, `registerAccessibilitySync`, `UIControlConstructor`, `AccessibilityMirror`, `AccessibilityMirrorOptions`, `AccessibilityMirrorRoot`, `DocumentLike`, `ElementLike`, `ElementStyleLike`, `ButtonOptions`, `CanvasViewWidgetOptions`, `CheckableWidgetOptions`, `CheckboxOptions`, `ToggleOptions`, `ImageWidgetOptions`, `KeyboardTraversalOptions`, `LabelOptions`, `LayoutAlign`, `LayoutDirection`, `LayoutJustify`, `LayoutType`, `PanelLayout`, `PanelOptions`, `ProgressIndicatorOptions`, `RadioButtonOptions`, `SliderOptions`, `SliderOrientation`, `AccessibilitySync`, `InsetsInit`, `UIFocusEvent`, `UIWidgetOptions`, `WidgetAccessibility`, `WidgetActivateEvent`, `WidgetActivationSource`, `WidgetSkin`, `WidgetStateChangeEvent`, `WidgetStateSnapshot`, `WidgetValueChangeEvent`

---

### `packages/ui/src/slider.ts` - `Slider` (§73) — a value dragged along a track (§72) or stepped with the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `ScenePointerEvent, SceneKeyEvent` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `resolveWorldTransform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./numbers.js` | `fractionOf, requireFinite, resolveValue` | Import |
| `./panel.js` | `Panel, PanelOptions` | Import |

**Exports:**
- Classes: `Slider`
- Interfaces: `SliderOptions`
- Types: `SliderOrientation`

---

### `packages/ui/src/accessibility.ts` - §75's hidden DOM accessibility mirror (2026-09-06, A-13 remainder).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable, Unsubscribe` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./button.js` | `Button` | Import |
| `./checkable.js` | `Checkbox, Toggle` | Import |
| `./progress.js` | `ProgressIndicator` | Import |
| `./radio.js` | `RadioButton` | Import |
| `./slider.js` | `Slider` | Import |
| `./widget.js` | `registerAccessibilitySync, UIWidget, WidgetAccessibility` | Import |

**Exports:**
- Interfaces: `DocumentLike`, `ElementStyleLike`, `ElementLike`, `AccessibilityMirrorOptions`, `AccessibilityMirror`
- Types: `AccessibilityMirrorRoot`
- Functions: `prefersReducedMotion`, `installAccessibilityMirror`, `accessibilityElementId`

---

### `packages/ui/src/button.ts` - `Button` (§73) — the one control in this MVP that *does* something: a §72

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `ScenePointerEvent, SceneKeyEvent` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./panel.js` | `Panel, PanelOptions` | Import |
| `./widget.js` | `WidgetActivationSource` | Import (type-only) |

**Exports:**
- Classes: `Button`
- Types: `ButtonOptions`

---

### `packages/ui/src/keyboard.ts` - §75's keyboard navigation: Tab traversal over a widget tree (2026-08-07,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Unsubscribe` |
| `@fourjs/input` | `SceneKeyEvent` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./widget.js` | `UIWidget, focusedWidget` | Import |

**Exports:**
- Interfaces: `KeyboardTraversalOptions`
- Functions: `collectFocusOrder`, `keyboardFocusTarget`, `installKeyboardTraversal`

---

### `packages/ui/src/panel.ts` - `Panel` (§73) and the layout engine (§74) — the container widget, and the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./widget.js` | `UIWidget, applyInsets, InsetsInit, UIWidgetOptions` | Import |

**Exports:**
- Classes: `Panel`
- Interfaces: `PanelLayout`, `PanelOptions`
- Types: `LayoutType`, `LayoutDirection`, `LayoutJustify`, `LayoutAlign`

---

### `packages/ui/src/checkable.ts` - `Toggle` and `Checkbox` (§73), over the checkable base they share

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./button.js` | `Button, ButtonOptions` | Import |

**Exports:**
- Classes: `Toggle`, `Checkbox`
- Interfaces: `CheckableWidgetOptions`
- Types: `ToggleOptions`, `CheckboxOptions`

---

### `packages/ui/src/radio.ts` - `RadioButton` (§73's "radio control") and its group mechanism (2026-08-07,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `SceneKeyEvent` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./checkable.js` | `CheckableWidget, CheckableWidgetOptions` | Import |

**Exports:**
- Classes: `RadioButton`
- Interfaces: `RadioButtonOptions`
- Functions: `collectRadioGroup`, `checkedRadio`

---

### `packages/ui/src/widget.ts` - `UIWidget` (§73–§75) — the retained-mode UI layer's base class: a scene node

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable, Unsubscribe` |
| `@fourjs/input` | `Pickable, ScenePointerEvent` |
| `@fourjs/math` | `Vector2, Vector3` |
| `@fourjs/scene` | `Node, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict, NodeOptions` |

**Exports:**
- Classes: `Insets`
- Interfaces: `WidgetStateSnapshot`, `WidgetStateChangeEvent`, `WidgetActivateEvent`, `WidgetValueChangeEvent`, `UIFocusEvent`, `WidgetAccessibility`, `WidgetSkin`, `UIWidgetOptions`
- Types: `InsetsInit`, `WidgetActivationSource`, `AccessibilitySync`
- Functions: `applyInsets`, `registerAccessibilitySync`, `focusedWidget`, `isUIWidget`, `collectPickables`
- Constants: `UI_LAYOUT_AUTHORITY`, `UI_STAGED`

---

### `packages/ui/src/label.ts` - `Label` (§73) — a widget whose intrinsic size is its text (§74, §56).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/text` | `TextLayoutOptions` |
| `@fourjs/math` | `Vector2` |
| `@fourjs/text` | `layoutText, GlyphAtlas, TextLayout` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./widget.js` | `UIWidget, UIWidgetOptions` | Import |

**Exports:**
- Classes: `Label`
- Interfaces: `LabelOptions`

---

<a id="packages-serialization-dependencies"></a>

## Packages/serialization Dependencies

### `packages/serialization/src/migration.ts` - Scene migration (§80) — the registry of upgrade steps and the chain runner

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./format.js` | `SCENE_FORMAT_VERSION, asJsonObject, validateSceneDocument, JsonObject, SceneDocument` | Import |

**Exports:**
- Classes: `SceneMigrationRegistry`
- Interfaces: `SceneMigrationContext`, `SceneMigrationWarning`, `MigrateSceneDocumentOptions`
- Types: `SceneMigration`
- Functions: `runSceneMigrations`, `migrateSceneDocument`

---

### `packages/serialization/src/capabilities.ts` - This package's §81 capability tokens (RFC 0002; declared here since

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./migration.js` | `SceneMigrationRegistry` | Import (type-only) |
| `./serializer.js` | `ComponentSerializerRegistry` | Import (type-only) |

**Exports:**
- Constants: `COMPONENT_SERIALIZERS`, `SCENE_MIGRATIONS`

---

### `packages/serialization/src/four-binary-writer.ts` - The §79 `.four` binary package's writer — one scene document, its asset

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binary.js` | `FOUR_BINARY_CHUNK_HEADER_BYTES, FOUR_BINARY_FORMAT_VERSION, FOUR_BINARY_HEADER_BYTES, FOUR_BINARY_MAGIC_BYTES, FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES, FOUR_BINARY_MAXIMUM_BYTES, FOUR_BINARY_MAXIMUM_CHUNKS, FOUR_BINARY_RULES, FOUR_BINARY_SECTION_ORDER, FourBinaryPreservedChunk` | Import |
| `./format.js` | `encodeSceneDocument, SceneDocument` | Import |

**Exports:**
- Interfaces: `FourBinaryAssetEntry`, `FourBinaryBlob`, `FourBinaryPackageInput`
- Types: `FourBinaryAssetManifest`
- Functions: `assertWellFormedKey`, `assertPackageKey`, `prepareEntry`, `encodeFourBinaryPackage`

---

### `packages/serialization/src/serializer.ts` - Scene ⇄ document (§79) — the component-serializer registry, the writer, and

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Component, ComponentType` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `ALL_LAYERS, Camera, DEFAULT_LAYER_MASK, LAYER_COUNT, defineLayer, layerMask, layerMaskNames, layerNames, Group, LOD, Node, PoseTarget, Scene, restoreNodeId, Transform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./format.js` | `SCENE_FORMAT_VERSION, asJsonObject, isJsonArray, isJsonObject, validateQuaternionDocument, validateSceneDocument, validateVector3Document, ComponentDocument, JsonObject, JsonValue, SceneDocument, SceneNodeDocument, TransformDocument` | Import |

**Exports:**
- Classes: `ComponentSerializerRegistry`
- Interfaces: `ComponentSerializer`, `SerializeSceneOptions`, `InstantiateSceneOptions`
- Types: `UnknownComponentPolicy`
- Functions: `createDefaultComponentSerializers`, `applyTransformDocument`, `serializeScene`, `instantiateSceneNodes`, `instantiateScene`
- Constants: `SCENE_NODE_TYPE`, `GROUP_NODE_TYPE`, `LOD_NODE_TYPE`, `POSE_TARGET_SERIALIZER`

---

### `packages/serialization/src/binary.ts` - The §79 `.four` binary package — its declared layout, and the constants the

**Exports:**
- Interfaces: `FourBinaryPreservedChunk`, `FourBinaryFormatStatus`
- Types: `FourBinarySectionId`
- Functions: `isFourBinarySectionId`
- Constants: `FOUR_BINARY_MAGIC`, `FOUR_BINARY_FORMAT_VERSION`, `FOUR_BINARY_HEADER_BYTES`, `FOUR_BINARY_CHUNK_HEADER_BYTES`, `FOUR_BINARY_MAXIMUM_BYTES`, `FOUR_BINARY_MAXIMUM_CHUNKS`, `FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES`, `FOUR_BINARY_SECTION_ORDER`, `FOUR_BINARY_RESERVED_SECTION_IDS`, `FOUR_BINARY_SECTION_IDS`, `FOUR_BINARY_MAGIC_BYTES`, `FOUR_BINARY_RULES`, `FOUR_BINARY_STATUS`

---

### `packages/serialization/src/index.ts` - `@fourjs/serialization` — the §79 scene document, its §80 migrations, and the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./capabilities.js` | `COMPONENT_SERIALIZERS, SCENE_MIGRATIONS` | Re-export |
| `./binary.js` | `FOUR_BINARY_CHUNK_HEADER_BYTES, FOUR_BINARY_FORMAT_VERSION, FOUR_BINARY_HEADER_BYTES, FOUR_BINARY_MAGIC, FOUR_BINARY_MAGIC_BYTES, FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES, FOUR_BINARY_MAXIMUM_BYTES, FOUR_BINARY_MAXIMUM_CHUNKS, FOUR_BINARY_RESERVED_SECTION_IDS, FOUR_BINARY_RULES, FOUR_BINARY_SECTION_IDS, FOUR_BINARY_SECTION_ORDER, FOUR_BINARY_STATUS, isFourBinarySectionId` | Re-export |
| `./four-binary-writer.js` | `encodeFourBinaryPackage` | Re-export |
| `./four-binary-reader.js` | `decodeFourBinaryPackage` | Re-export |
| `./format.js` | `SCENE_FORMAT_VERSION, asJsonObject, cloneJsonValue, decodeSceneDocument, encodeSceneDocument, isJsonArray, isJsonObject, validateQuaternionDocument, validateSceneDocument, validateVector3Document` | Re-export |
| `./migration.js` | `SceneMigrationRegistry, migrateSceneDocument, runSceneMigrations` | Re-export |
| `./serializer.js` | `ComponentSerializerRegistry, GROUP_NODE_TYPE, LOD_NODE_TYPE, POSE_TARGET_SERIALIZER, SCENE_NODE_TYPE, applyTransformDocument, createDefaultComponentSerializers, instantiateScene, instantiateSceneNodes, serializeScene` | Re-export |
| `./binary.js` | `FourBinaryFormatStatus, FourBinaryPreservedChunk, FourBinarySectionId` | Re-export (type-only) |
| `./four-binary-writer.js` | `FourBinaryAssetEntry, FourBinaryAssetManifest, FourBinaryBlob, FourBinaryPackageInput` | Re-export (type-only) |
| `./four-binary-reader.js` | `FourBinaryDecodedPackage` | Re-export (type-only) |
| `./format.js` | `ComponentDocument, JsonObject, JsonValue, QuaternionDocument, SceneDocument, SceneNodeDocument, TransformDocument, UntrustedJsonLimits, Vector3Document` | Re-export (type-only) |
| `./migration.js` | `MigrateSceneDocumentOptions, SceneMigration, SceneMigrationContext, SceneMigrationWarning` | Re-export (type-only) |
| `./serializer.js` | `ComponentSerializer, InstantiateSceneOptions, SerializeSceneOptions, UnknownComponentPolicy` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `COMPONENT_SERIALIZERS`, `SCENE_MIGRATIONS`, `FOUR_BINARY_CHUNK_HEADER_BYTES`, `FOUR_BINARY_FORMAT_VERSION`, `FOUR_BINARY_HEADER_BYTES`, `FOUR_BINARY_MAGIC`, `FOUR_BINARY_MAGIC_BYTES`, `FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES`, `FOUR_BINARY_MAXIMUM_BYTES`, `FOUR_BINARY_MAXIMUM_CHUNKS`, `FOUR_BINARY_RESERVED_SECTION_IDS`, `FOUR_BINARY_RULES`, `FOUR_BINARY_SECTION_IDS`, `FOUR_BINARY_SECTION_ORDER`, `FOUR_BINARY_STATUS`, `isFourBinarySectionId`, `encodeFourBinaryPackage`, `decodeFourBinaryPackage`, `SCENE_FORMAT_VERSION`, `asJsonObject`, `cloneJsonValue`, `decodeSceneDocument`, `encodeSceneDocument`, `isJsonArray`, `isJsonObject`, `validateQuaternionDocument`, `validateSceneDocument`, `validateVector3Document`, `SceneMigrationRegistry`, `migrateSceneDocument`, `runSceneMigrations`, `ComponentSerializerRegistry`, `GROUP_NODE_TYPE`, `LOD_NODE_TYPE`, `POSE_TARGET_SERIALIZER`, `SCENE_NODE_TYPE`, `applyTransformDocument`, `createDefaultComponentSerializers`, `instantiateScene`, `instantiateSceneNodes`, `serializeScene`, `FourBinaryFormatStatus`, `FourBinaryPreservedChunk`, `FourBinarySectionId`, `FourBinaryAssetEntry`, `FourBinaryAssetManifest`, `FourBinaryBlob`, `FourBinaryPackageInput`, `FourBinaryDecodedPackage`, `ComponentDocument`, `JsonObject`, `JsonValue`, `QuaternionDocument`, `SceneDocument`, `SceneNodeDocument`, `TransformDocument`, `UntrustedJsonLimits`, `Vector3Document`, `MigrateSceneDocumentOptions`, `SceneMigration`, `SceneMigrationContext`, `SceneMigrationWarning`, `ComponentSerializer`, `InstantiateSceneOptions`, `SerializeSceneOptions`, `UnknownComponentPolicy`

---

### `packages/serialization/src/format.ts` - The §79 scene document — its types, its JSON encoding, and its canonical

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, cloneJsonValue, parseUntrustedJson, JsonValue, UntrustedJsonLimits` |
| `@fourjs/scene` | `DEFAULT_TRANSFORM_AUTHORITY, LAYER_COUNT, TRANSFORM_AUTHORITIES, TransformAuthority, HitTestMode` |
| `@fourjs/core` | `cloneJsonValue` |
| `@fourjs/core` | `JsonValue` |
| `@fourjs/core` | `UntrustedJsonLimits` |

**Exports:**
- Interfaces: `Vector3Document`, `QuaternionDocument`, `TransformDocument`, `ComponentDocument`, `SceneNodeDocument`, `SceneDocument`
- Types: `JsonObject`
- Functions: `validateVector3Document`, `validateQuaternionDocument`, `isJsonArray`, `isJsonObject`, `asJsonObject`, `validateSceneDocument`, `encodeSceneDocument`, `decodeSceneDocument`
- Constants: `SCENE_FORMAT_VERSION`
- Re-exports: `cloneJsonValue`, `JsonValue`, `UntrustedJsonLimits`

---

### `packages/serialization/src/four-binary-manifest-payload.ts` - Shared checks for a `.four` package's `MANI` payload text — duplicate top-level

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Functions: `assertManifestTextHasNoDuplicateKeys`

---

### `packages/serialization/src/four-binary-reader.ts` - The §79 `.four` binary package's reader — bounded decoding of one scene

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, parseUntrustedJson` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binary.js` | `FOUR_BINARY_CHUNK_HEADER_BYTES, FOUR_BINARY_FORMAT_VERSION, FOUR_BINARY_HEADER_BYTES, FOUR_BINARY_MAGIC, FOUR_BINARY_MAGIC_BYTES, FOUR_BINARY_MAXIMUM_BYTES, FOUR_BINARY_MAXIMUM_CHUNKS, FOUR_BINARY_RULES, FOUR_BINARY_SECTION_ORDER, FourBinaryPreservedChunk` | Import |
| `./format.js` | `decodeSceneDocument, SceneDocument` | Import |
| `./four-binary-manifest-payload.js` | `assertManifestTextHasNoDuplicateKeys` | Import |
| `./four-binary-writer.js` | `FourBinaryAssetEntry, FourBinaryAssetManifest, FourBinaryBlob, assertPackageKey, prepareEntry` | Import |

**Exports:**
- Interfaces: `FourBinaryDecodedPackage`
- Functions: `decodeFourBinaryPackage`

---

<a id="packages-render-webgl-dependencies"></a>

## Packages/render webgl Dependencies

### `packages/render-webgl/src/gl-material-face.ts` - gl-material-face module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-constants.js` | `BACK, CCW, CULL_FACE, CW, FRONT` | Import |
| `./gl-program.js` | `WebglContext` | Import (type-only) |

**Exports:**
- Functions: `applyGlFace`

---

### `packages/render-webgl/src/gl-batch.ts` - §65 batching for the WebGL 2 backend — the GPU half of `@fourjs/render`'s

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `woodShaders` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `INSTANCE_FLOATS, RenderBatcher, BatchAtlasStatistics, InstancedRun, RenderBatch, RenderBatchOptions, RenderItem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `aliasFogContext` | Import |
| `./gl-geometry.js` | `glMode` | Import |
| `./gl-standard-registry.js` | `resolveStandardPipelineFactory, StandardPipeline` | Import |
| `./gl-program.js` | `COLOR_ATTRIBUTE_LOCATION, GL, POSITION_ATTRIBUTE_LOCATION, LitProgram, UV_ATTRIBUTE_LOCATION, GlBuffer, GlUniformLocation, GlVertexArray, UnlitProgram, WebglContext` | Import |

**Exports:**
- Classes: `GlBatching`
- Interfaces: `BatchGlContext`, `InstanceGlContext`, `InstancedGeometryRecord`, `RenderBatching`
- Functions: `instanceVertexSource`, `createInstanceGl`, `createGlBatching`
- Constants: `INSTANCE_MODEL_LOCATION`, `INSTANCE_NORMAL_LOCATION`

---

### `packages/render-webgl/src/gl-node-uniform-block.ts` - Opt-in std140 transport. Scalars and vectors occupy one vec4 lane; matrices

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/render` | `ShaderUniformReflection` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GlBuffer, GlProgramHandle, WebglContext` | Import (type-only) |

**Exports:**
- Classes: `GlNodeUniformBlock`

---

### `packages/render-webgl/src/external-texture.ts` - external-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `ExternalTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL` | Import |

**Exports:**
- Functions: `importWebglTexture`

---

### `packages/render-webgl/src/gl-gpu-timer.ts` - WebGL 2 GPU-frame timer — `EXT_disjoint_timer_query_webgl2` (A-1, §62, §84).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlQuery` | Import |

**Exports:**
- Classes: `GlGpuTimer`
- Functions: `hasDisjointTimerQuery`

---

### `packages/render-webgl/src/gl-color-framebuffer.ts` - gl-color-framebuffer module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, WebglContext, GlFramebuffer` | Import |
| `./gl-render-target.js` | `RenderTargetRecord` | Import (type-only) |

**Exports:**
- Functions: `bindColorFramebuffer`

---

### `packages/render-webgl/src/gl-morph-targets.ts` - Vertex shaders for 2..4-target GPU morphing (§54): `p + Σ wᵢ(pᵢ − p)` with

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `morphNormalLocation, morphPositionLocation` | Import |
| `./gl-morph-registry.js` | `setMorphSources` | Import |

**Exports:**
- Functions: `registerGlMorphTargets`

---

### `packages/render-webgl/src/gl-ies-shader.ts` - gl-ies-shader module

**Exports:**
- Functions: `setGlIesShader`
- Constants: `glIesShader`

---

### `packages/render-webgl/src/gl-texture.ts` - GPU-side textures for the WebGL 2 backend: one `WebGLTexture` per

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `integerSampleType` |
| `@fourjs/core` | `textureBlockLayouts, TextureBlockFormat` |
| `@fourjs/render` | `float16Words, textureTexelBytes` |
| `@fourjs/core` | `DEV, FourError, devWarnOnce` |
| `@fourjs/render` | `SpriteRenderItem` |
| `@fourjs/render` | `warnDisposedInUse` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlTexture, WebglContext` | Import |

**Exports:**
- Classes: `TextureCache`
- Interfaces: `TextureRecord`
- Types: `CacheableTexture`
- Functions: `glFilter`, `queryCompressedFormats`, `queryMaxAnisotropy`

---

### `packages/render-webgl/src/target-resources.ts` - target-resources module

**Exports:**
- Constants: `webglTargetResources`

---

### `packages/render-webgl/src/resolve-texture.ts` - Turns a texture a material points at into the GL texture to bind, whichever

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `isRenderTargetTexture, Renderer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GlTexture` | Import (type-only) |
| `./gl-render-target.js` | `RenderTargetCache` | Import (type-only) |
| `./gl-texture.js` | `TextureCache, CacheableTexture` | Import (type-only) |

**Exports:**
- Types: `TextureDrawTarget`
- Functions: `resolveTexture`

---

### `packages/render-webgl/src/gl-constants.ts` - The WebGL 2 / OpenGL ES 3.0 enumerants this package uses, by their normative

**Exports:**
- Constants: `POINTS`, `LINES`, `TRIANGLES`, `ZERO`, `ONE`, `SRC_COLOR`, `ONE_MINUS_SRC_COLOR`, `SRC_ALPHA`, `ONE_MINUS_SRC_ALPHA`, `DST_COLOR`, `DEPTH_BUFFER_BIT`, `COLOR_BUFFER_BIT`, `STENCIL_BUFFER_BIT`, `NEVER`, `LESS`, `EQUAL`, `LEQUAL`, `GREATER`, `NOTEQUAL`, `GEQUAL`, `ALWAYS`, `KEEP`, `REPLACE`, `INCR`, `DECR`, `INVERT`, `INCR_WRAP`, `DECR_WRAP`, `STENCIL_TEST`, `TEXTURE_MAG_FILTER`, `TEXTURE_MIN_FILTER`, `TEXTURE_WRAP_S`, `TEXTURE_WRAP_T`, `NEAREST`, `LINEAR`, `NEAREST_MIPMAP_NEAREST`, `LINEAR_MIPMAP_NEAREST`, `NEAREST_MIPMAP_LINEAR`, `LINEAR_MIPMAP_LINEAR`, `TEXTURE_MAX_ANISOTROPY_EXT`, `MAX_TEXTURE_MAX_ANISOTROPY_EXT`, `TIME_ELAPSED_EXT`, `GPU_DISJOINT_EXT`, `QUERY_RESULT`, `QUERY_RESULT_AVAILABLE`, `CW`, `FRONT`, `BACK`, `CCW`, `CULL_FACE`, `POLYGON_OFFSET_FILL`, `DEPTH_TEST`, `SAMPLE_ALPHA_TO_COVERAGE`, `BLEND`, `SCISSOR_TEST`, `TEXTURE_2D`, `TEXTURE_CUBE_MAP`, `TEXTURE_CUBE_MAP_POSITIVE_X`, `TEXTURE_2D_ARRAY`, `TEXTURE_3D`, `TEXTURE_WRAP_R`, `MAX_TEXTURE_SIZE`, `UNSIGNED_BYTE`, `UNSIGNED_SHORT`, `UNSIGNED_INT`, `FLOAT`, `DEPTH_COMPONENT`, `RGBA`, `CLAMP_TO_EDGE`, `REPEAT`, `MIRRORED_REPEAT`, `DEPTH_COMPONENT16`, `DEPTH_COMPONENT24`, `DEPTH_COMPONENT32F`, `DEPTH32F_STENCIL8`, `DEPTH24_STENCIL8`, `DEPTH_STENCIL_ATTACHMENT`, `TEXTURE0`, `RGBA8`, `RGBA16F`, `RGBA32F`, `HALF_FLOAT`, `SRGB8_ALPHA8`, `ARRAY_BUFFER`, `ELEMENT_ARRAY_BUFFER`, `STATIC_DRAW`, `FRAGMENT_SHADER`, `VERTEX_SHADER`, `COMPILE_STATUS`, `LINK_STATUS`, `FRAMEBUFFER_COMPLETE`, `COLOR_ATTACHMENT0`, `DEPTH_ATTACHMENT`, `FRAMEBUFFER`, `RENDERBUFFER`

---

### `packages/render-webgl/src/gl-skinning-registry.ts` - The skinning pipeline's registration slot (§54, §62; RFC 0003, 2026-08-28)

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `WebglContext` | Import (type-only) |

**Exports:**
- Interfaces: `SkinnedUnlitPipeline`, `SkinnedLitPipeline`, `SkinnedShadowPipeline`, `SkinnedPrograms`, `SkinningPipelineFactory`
- Functions: `setSkinningPipelineFactory`, `resolveSkinningPipelineFactory`, `clearRegisteredSkinningPipeline`

---

### `packages/render-webgl/src/gl-standard-registry.ts` - The standard pipeline's registration slot (§59, §62; 2026-09-11) — the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Camera, Node` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `SceneLights, StandardRenderItem, TransmissionCapture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-texture.js` | `TextureCache` | Import (type-only) |
| `./gl-program.js` | `WebglContext` | Import (type-only) |

**Exports:**
- Interfaces: `StandardPipeline`, `StandardPipelineFactory`, `StandardMaterialBindings`
- Types: `BindStandardTexture`
- Functions: `setStandardPipelineFactory`, `resolveStandardPipelineFactory`, `clearRegisteredStandardPipeline`
- Constants: `ENVIRONMENT_TEXTURE_UNIT`

---

### `packages/render-webgl/src/index.ts` - `@fourjs/render-webgl` — the WebGL 2 backend (§62 backend 2, §120's MVP tier).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-batch.js` | `GlBatching, createGlBatching, createInstanceGl, instanceVertexSource` | Re-export |
| `./gl-effect-registry.js` | `EFFECT_TEXTURE_UNIT, EFFECT_VERTEX_COUNT, clearRegisteredEffectPipeline, resolveEffectPipelineFactory` | Re-export |
| `./gl-effect.js` | `EffectProgram, registerEffectPipeline` | Re-export |
| `./gl-geometry.js` | `GeometryCache` | Re-export |
| `./gl-particles-registry.js` | `clearRegisteredParticlePipeline, particleItemFloats, resolveParticlePipelineFactory` | Re-export |
| `./gl-particles.js` | `PARTICLE_ATTRIBUTE_LOCATIONS, PARTICLE_DEPTH_TEXTURE_UNIT, PARTICLE_GL, PARTICLE_VERTEX_SHADER_SOURCE, ParticleAppearanceProgram, ParticleBatchCache, ParticleProgram, ParticleTrailBatchCache, ParticleTrailProgram, registerParticlePipeline` | Re-export |
| `./gl-program.js` | `COLOR_ATTRIBUTE_LOCATION, GL, LitProgram, MAP_TEXTURE_UNIT, METAL_ROUGHNESS_TEXTURE_UNIT, EMISSIVE_TEXTURE_UNIT, NORMAL_ATTRIBUTE_LOCATION, POSITION_ATTRIBUTE_LOCATION, POSITION1_ATTRIBUTE_LOCATION, NORMAL1_ATTRIBUTE_LOCATION, morphNormalLocation, morphPositionLocation, HEMISPHERE_LIGHT_GLSL, HemisphereLightUniforms, PUNCTUAL_LIGHT_GLSL, PunctualLightUniforms, SHADOW_GLSL, SHADOW_ATLAS_MARKER, SHADOW_ATLAS_BRANCH_MARKER, withShadowAtlas, SHADOW_TEXTURE_UNIT, ShadowUniforms, SpriteProgram, UV_ATTRIBUTE_LOCATION, UnlitProgram, createStereoUnlitProgram` | Re-export |
| `./gl-picking-registry.js` | `clearRegisteredPickingPipeline, resolvePickingServiceFactory` | Re-export |
| `./gl-picking.js` | `IdPassProgram, PICKING_GL, ParticleIdProgram, SkinnedIdProgram, WebglPickingService, registerPickingPipeline` | Re-export |
| `./gl-render-target.js` | `GlTransientTargetPool, RenderTargetCache` | Re-export |
| `./gl-program.js` | `JOINTS_ATTRIBUTE_LOCATION, WEIGHTS_ATTRIBUTE_LOCATION` | Re-export |
| `./gl-skinning-registry.js` | `clearRegisteredSkinningPipeline, resolveSkinningPipelineFactory` | Re-export |
| `./gl-skinning.js` | `SKINNING_GLSL, SkinnedLitProgram, SkinnedShadowProgram, SkinnedUnlitProgram, registerSkinningPipeline` | Re-export |
| `./node-pipeline-registry.js` | `NODE_SURFACE_TEXTURE_UNIT_BASE, clearRegisteredNodeMaterialPipeline, resolveNodeMaterialPipelineFactory` | Re-export |
| `./gl-node-program.js` | `GlNodeProgram, GlNodeProgramCache, emitShaderGraphGlsl, registerNodeMaterialPipeline` | Re-export |
| `./gl-shadow-registry.js` | `clearRegisteredShadowPipeline, resolveShadowPipelineFactory` | Re-export |
| `./gl-shadow.js` | `ShadowProgram, registerShadowPipeline` | Re-export |
| `./gl-shadow-atlas-registry.js` | `clearRegisteredShadowAtlas, resolveShadowAtlasGlsl` | Re-export |
| `./gl-shadow-atlas.js` | `registerGlShadowAtlas` | Re-export |
| `./gl-morph-registry.js` | `clearRegisteredMorphTargets, resolveMorphSources` | Re-export |
| `./gl-morph-targets.js` | `registerGlMorphTargets` | Re-export |
| `./gl-standard-registry.js` | `clearRegisteredStandardPipeline, resolveStandardPipelineFactory` | Re-export |
| `./gl-standard.js` | `StandardProgram, registerStandardPipeline` | Re-export |
| `./gl-texture.js` | `TextureCache` | Re-export |
| `./register.js` | `isWebgl2Supported, probeWebgl2Context, registerWebglRenderer` | Re-export |
| `./webgl-renderer.js` | `WebglRenderer` | Re-export |
| `./bounds-visibility.js` | `queryWebglBoundsVisibility` | Re-export |
| `./gl-ies.js` | `registerGlIesLights, registerGlIesLights` | Re-export |
| `./color-attachments.js` | `WebglColorAttachmentPass` | Re-export |
| `./texture-slice.js` | `copyWebglTextureSlice, renderWebglTextureSlice, readWebglTextureSlice` | Re-export |
| `./gl-variance-shadows.js` | `registerGlVarianceShadows` | Re-export |
| `./gl-standard-clusters.js` | `registerGlStandardLightClusters` | Re-export |
| `./gl-probe-grid.js` | `registerGlLightProbeGrids` | Re-export |
| `./external-texture.js` | `importWebglTexture` | Re-export |
| `./scalar-volume.js` | `WebglScalarVolumePass` | Re-export |
| `./external-buffer-attribute.js` | `bindWebglBufferAttribute, WebglBufferAttributeOptions, WebglBufferAttributeContext` | Re-export |
| `./depth-cube.js` | `WebglDepthCube` | Re-export |
| `./texture-region-copy.js` | `copyWebglTextureRegion` | Re-export |
| `./async-pixel-read.js` | `readWebglPixelsAsync, AsyncPixelReadOptions` | Re-export |
| `./framebuffer-copy.js` | `copyWebglFramebufferToTexture, WebglFramebufferCopyOptions` | Re-export |
| `./clear-attachments.js` | `clearWebglTarget` | Re-export |
| `./gl-batch.js` | `BatchGlContext, InstanceGlContext, InstancedGeometryRecord, RenderBatching` | Re-export (type-only) |
| `./gl-effect-registry.js` | `EffectPipeline, EffectPipelineFactory` | Re-export (type-only) |
| `./gl-geometry.js` | `CacheableGeometry, GeometryRecord` | Re-export (type-only) |
| `./gl-particles-registry.js` | `ParticleAppearancePipeline, ParticleBillboardPipeline, ParticlePipelineFactory, ParticlePrograms` | Re-export (type-only) |
| `./gl-particles.js` | `ParticleBatchRecord, ParticleGlContext, ParticleTrailBatchRecord` | Re-export (type-only) |
| `./gl-program.js` | `GlBuffer, GlProgramHandle, GlShader, GlQuery, GlSync, GlTexture, GlUniformLocation, GlVertexArray, WebglContext` | Re-export (type-only) |
| `./gl-program.js` | `GlFramebuffer, GlRenderbuffer` | Re-export (type-only) |
| `./gl-picking-registry.js` | `PickingRendererHost, PickingServiceFactory` | Re-export (type-only) |
| `./gl-render-target.js` | `CacheableRenderTarget, RenderTargetRecord` | Re-export (type-only) |
| `./gl-skinning-registry.js` | `SkinnedLitPipeline, SkinnedPrograms, SkinnedShadowPipeline, SkinnedUnlitPipeline, SkinningPipelineFactory` | Re-export (type-only) |
| `./node-pipeline-registry.js` | `NodeItemMaterial, NodeMaterialPipelineFactory, NodeMaterialProgram, NodeMaterialPrograms` | Re-export (type-only) |
| `./gl-node-program.js` | `EmittedNodeShader` | Re-export (type-only) |
| `./gl-shadow-registry.js` | `ShadowCasterPipeline, ShadowPipelineFactory` | Re-export (type-only) |
| `./gl-shadow-atlas-registry.js` | `ShadowAtlasGlsl` | Re-export (type-only) |
| `./gl-morph-registry.js` | `MorphVertexSources` | Re-export (type-only) |
| `./gl-standard-registry.js` | `StandardPipeline, StandardPipelineFactory` | Re-export (type-only) |
| `./gl-texture.js` | `CacheableTexture, TextureRecord` | Re-export (type-only) |
| `./webgl-renderer.js` | `WebglCanvas, WebglContextAttributes, WebglContextEventLike` | Re-export (type-only) |
| `./webgl-renderer.js` | `WebglFramebufferSurface` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `GlBatching`, `createGlBatching`, `createInstanceGl`, `instanceVertexSource`, `EFFECT_TEXTURE_UNIT`, `EFFECT_VERTEX_COUNT`, `clearRegisteredEffectPipeline`, `resolveEffectPipelineFactory`, `EffectProgram`, `registerEffectPipeline`, `GeometryCache`, `clearRegisteredParticlePipeline`, `particleItemFloats`, `resolveParticlePipelineFactory`, `PARTICLE_ATTRIBUTE_LOCATIONS`, `PARTICLE_DEPTH_TEXTURE_UNIT`, `PARTICLE_GL`, `PARTICLE_VERTEX_SHADER_SOURCE`, `ParticleAppearanceProgram`, `ParticleBatchCache`, `ParticleProgram`, `ParticleTrailBatchCache`, `ParticleTrailProgram`, `registerParticlePipeline`, `COLOR_ATTRIBUTE_LOCATION`, `GL`, `LitProgram`, `MAP_TEXTURE_UNIT`, `METAL_ROUGHNESS_TEXTURE_UNIT`, `EMISSIVE_TEXTURE_UNIT`, `NORMAL_ATTRIBUTE_LOCATION`, `POSITION_ATTRIBUTE_LOCATION`, `POSITION1_ATTRIBUTE_LOCATION`, `NORMAL1_ATTRIBUTE_LOCATION`, `morphNormalLocation`, `morphPositionLocation`, `HEMISPHERE_LIGHT_GLSL`, `HemisphereLightUniforms`, `PUNCTUAL_LIGHT_GLSL`, `PunctualLightUniforms`, `SHADOW_GLSL`, `SHADOW_ATLAS_MARKER`, `SHADOW_ATLAS_BRANCH_MARKER`, `withShadowAtlas`, `SHADOW_TEXTURE_UNIT`, `ShadowUniforms`, `SpriteProgram`, `UV_ATTRIBUTE_LOCATION`, `UnlitProgram`, `createStereoUnlitProgram`, `clearRegisteredPickingPipeline`, `resolvePickingServiceFactory`, `IdPassProgram`, `PICKING_GL`, `ParticleIdProgram`, `SkinnedIdProgram`, `WebglPickingService`, `registerPickingPipeline`, `GlTransientTargetPool`, `RenderTargetCache`, `JOINTS_ATTRIBUTE_LOCATION`, `WEIGHTS_ATTRIBUTE_LOCATION`, `clearRegisteredSkinningPipeline`, `resolveSkinningPipelineFactory`, `SKINNING_GLSL`, `SkinnedLitProgram`, `SkinnedShadowProgram`, `SkinnedUnlitProgram`, `registerSkinningPipeline`, `NODE_SURFACE_TEXTURE_UNIT_BASE`, `clearRegisteredNodeMaterialPipeline`, `resolveNodeMaterialPipelineFactory`, `GlNodeProgram`, `GlNodeProgramCache`, `emitShaderGraphGlsl`, `registerNodeMaterialPipeline`, `clearRegisteredShadowPipeline`, `resolveShadowPipelineFactory`, `ShadowProgram`, `registerShadowPipeline`, `clearRegisteredShadowAtlas`, `resolveShadowAtlasGlsl`, `registerGlShadowAtlas`, `clearRegisteredMorphTargets`, `resolveMorphSources`, `registerGlMorphTargets`, `clearRegisteredStandardPipeline`, `resolveStandardPipelineFactory`, `StandardProgram`, `registerStandardPipeline`, `TextureCache`, `isWebgl2Supported`, `probeWebgl2Context`, `registerWebglRenderer`, `WebglRenderer`, `queryWebglBoundsVisibility`, `registerGlIesLights`, `WebglColorAttachmentPass`, `copyWebglTextureSlice`, `renderWebglTextureSlice`, `readWebglTextureSlice`, `registerGlVarianceShadows`, `registerGlStandardLightClusters`, `registerGlLightProbeGrids`, `importWebglTexture`, `WebglScalarVolumePass`, `bindWebglBufferAttribute`, `WebglBufferAttributeOptions`, `WebglBufferAttributeContext`, `WebglDepthCube`, `copyWebglTextureRegion`, `readWebglPixelsAsync`, `AsyncPixelReadOptions`, `copyWebglFramebufferToTexture`, `WebglFramebufferCopyOptions`, `clearWebglTarget`, `BatchGlContext`, `InstanceGlContext`, `InstancedGeometryRecord`, `RenderBatching`, `EffectPipeline`, `EffectPipelineFactory`, `CacheableGeometry`, `GeometryRecord`, `ParticleAppearancePipeline`, `ParticleBillboardPipeline`, `ParticlePipelineFactory`, `ParticlePrograms`, `ParticleBatchRecord`, `ParticleGlContext`, `ParticleTrailBatchRecord`, `GlBuffer`, `GlProgramHandle`, `GlShader`, `GlQuery`, `GlSync`, `GlTexture`, `GlUniformLocation`, `GlVertexArray`, `WebglContext`, `GlFramebuffer`, `GlRenderbuffer`, `PickingRendererHost`, `PickingServiceFactory`, `CacheableRenderTarget`, `RenderTargetRecord`, `SkinnedLitPipeline`, `SkinnedPrograms`, `SkinnedShadowPipeline`, `SkinnedUnlitPipeline`, `SkinningPipelineFactory`, `NodeItemMaterial`, `NodeMaterialPipelineFactory`, `NodeMaterialProgram`, `NodeMaterialPrograms`, `EmittedNodeShader`, `ShadowCasterPipeline`, `ShadowPipelineFactory`, `ShadowAtlasGlsl`, `MorphVertexSources`, `StandardPipeline`, `StandardPipelineFactory`, `CacheableTexture`, `TextureRecord`, `WebglCanvas`, `WebglContextAttributes`, `WebglContextEventLike`, `WebglFramebufferSurface`

---

### `packages/render-webgl/src/gl-standard-clusters.ts` - gl-standard-clusters module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `packStandardLightClusters, StandardLightClusterOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GlBuffer, WebglContext` | Import (type-only) |
| `./gl-cluster-registry.js` | `setGlClusters` | Import |

**Exports:**
- Functions: `registerGlStandardLightClusters`

---

### `packages/render-webgl/src/clear-attachments.ts` - clear-attachments module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `validateAttachmentClear, AttachmentClear, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlFramebuffer, GlTexture, GlRenderbuffer` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Functions: `clearWebglTarget`

---

### `packages/render-webgl/src/gl-probe-grid-registry.ts` - gl-probe-grid-registry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GlProgramHandle, WebglContext` | Import (type-only) |

**Exports:**
- Interfaces: `GlProbeGridPipeline`
- Functions: `setGlProbeGrid`
- Constants: `glProbeGrid`

---

### `packages/render-webgl/src/gl-render-target.ts` - GPU-side render targets for the WebGL 2 backend: one framebuffer object per

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderTarget` |
| `@fourjs/render` | `RenderTargetPool, renderTargetByteLength, warnDisposedInUse, PassUsageRecord` |
| `@fourjs/core` | `DEV, devWarnOnce` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-multisample.js` | `validateGlSamples, createGlMultisample, GlMultisampleSurface` | Import |
| `./gl-texture.js` | `glFilter` | Import |
| `./gl-program.js` | `GL, GlFramebuffer, GlRenderbuffer, GlTexture, WebglContext` | Import |

**Exports:**
- Classes: `RenderTargetCache`, `GlTransientTargetPool`
- Interfaces: `RenderTargetRecord`
- Types: `CacheableRenderTarget`

---

### `packages/render-webgl/src/depth-cube.ts` - depth-cube module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-render-target.js` | `RenderTargetCache` | Import |
| `./gl-program.js` | `GL, GlTexture, GlFramebuffer` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Classes: `WebglDepthCube`

---

### `packages/render-webgl/src/gl-shadow-atlas.ts` - The shadow-atlas receiver GLSL (§69, W6.3): cascade selection over the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `SHADOW_CUBE_FACES, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `requireUniform, setAtlasUniformBinder, WebglContext, GlProgramHandle` | Import |
| `./gl-shadow-atlas-registry.js` | `setShadowAtlasGlsl` | Import |

**Exports:**
- Functions: `registerGlShadowAtlas`

---

### `packages/render-webgl/src/alpha-hash.ts` - alpha-hash module

**Exports:**
- Constants: `ALPHA_HASH_GLSL`

---

### `packages/render-webgl/src/gl-skinning-glsl.ts` - The vertex-stage skinning chunk both the colour/caster programs

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `MAX_SKINNING_JOINTS, SKIN_PALETTE_TEXTURE_WIDTH` |

**Exports:**
- Constants: `SKINNING_GLSL`, `JOINT_TEXTURE_UNIT`, `SKINNING_TEXTURE_GLSL`

---

### `packages/render-webgl/src/gl-picking-registry.ts` - The picking pipeline's registration slot (§71, §62; RFC 0005, 2026-08-28) —

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `PickingService` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-geometry.js` | `GeometryCache` | Import (type-only) |
| `./gl-particles.js` | `ParticleBatchCache` | Import (type-only) |
| `./gl-texture.js` | `CacheableTexture` | Import (type-only) |
| `./gl-program.js` | `GlTexture, WebglContext` | Import (type-only) |
| `./gl-render-target.js` | `RenderTargetCache` | Import (type-only) |
| `./gl-reversed-depth.js` | `` | Import (type-only) |

**Exports:**
- Interfaces: `PickingRendererHost`, `PickingServiceFactory`
- Functions: `setPickingServiceFactory`, `resolvePickingServiceFactory`, `clearRegisteredPickingPipeline`

---

### `packages/render-webgl/src/gl-effect.ts` - The full-screen effect pipeline for the WebGL 2 backend — §70's blit, colour

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `filmicToneShader, TONE_MAPPING_OPERATORS, OutputTransformEffect` |
| `@fourjs/core` | `Disposable` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `createLinkedProgram, requireUniform, GlProgramHandle, GlUniformLocation, WebglContext` | Import |
| `./gl-effect-registry.js` | `EFFECT_TEXTURE_UNIT, EFFECT_VERTEX_COUNT, setEffectPipelineFactory` | Import |
| `./fxaa-r187.glsl.js` | `FXAA_R187_GLSL` | Import |

**Exports:**
- Classes: `EffectProgram`
- Functions: `registerEffectPipeline`

---

### `packages/render-webgl/src/gl-geometry.ts` - GPU-side geometry for the WebGL 2 backend: one vertex array per

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `countDraw` |
| `@fourjs/render` | `RenderItem, RenderStatistics` |
| `@fourjs/render` | `warnDisposedInUse` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `COLOR_ATTRIBUTE_LOCATION, GL, JOINTS_ATTRIBUTE_LOCATION, NORMAL_ATTRIBUTE_LOCATION, TANGENT_ATTRIBUTE_LOCATION, NORMAL1_ATTRIBUTE_LOCATION, POSITION_ATTRIBUTE_LOCATION, POSITION1_ATTRIBUTE_LOCATION, UV_ATTRIBUTE_LOCATION, WEIGHTS_ATTRIBUTE_LOCATION, morphNormalLocation, morphPositionLocation, WebglContext` | Import |
| `./gl-program.js` | `GlBuffer, GlVertexArray` | Import (type-only) |

**Exports:**
- Classes: `GeometryCache`
- Interfaces: `GeometryRecord`
- Types: `CacheableGeometry`
- Functions: `glMode`, `drawGeometryRange`
- Constants: `GEOMETRY_RING_SLOTS`, `GEOMETRY_RING_PROMOTE_AFTER`

---

### `packages/render-webgl/src/gl-cutout.ts` - gl-cutout module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `requireUniform, GlProgramHandle, GlUniformLocation, WebglContext` | Import |

**Exports:**
- Classes: `GlCutoutUniforms`
- Constants: `CUTOUT_VERTEX_INPUT`, `CUTOUT_FRAGMENT`

---

### `packages/render-webgl/src/gl-multisample.ts` - gl-multisample module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlFramebuffer, GlRenderbuffer, WebglContext` | Import |

**Exports:**
- Interfaces: `GlMultisampleSurface`
- Functions: `validateGlSamples`, `createGlMultisample`

---

### `packages/render-webgl/src/gl-skinning.ts` - The skinned pipelines (§54, §62; RFC 0003 — gaps PH-10 + R-22, 2026-08-28):

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `SKIN_PALETTE_FLOATS_PER_ROW, SKIN_PALETTE_TEXTURE_WIDTH, skinPaletteRows, stageSkinPalette, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `useFogProgram` | Import |
| `./gl-skinning-glsl.js` | `JOINT_TEXTURE_UNIT, SKINNING_GLSL, SKINNING_TEXTURE_GLSL` | Import |
| `./gl-program.js` | `FRAGMENT_SHADER_SOURCE, LIT_FRAGMENT_SHADER_SOURCE, MAP_TEXTURE_UNIT, HemisphereLightUniforms, PunctualLightUniforms, ShadowUniforms, createLinkedProgram, uploadMatrix4, uploadMaterialColor, requireUniform, GL, GlProgramHandle, GlTexture, GlUniformLocation, WebglContext` | Import |
| `./gl-skinning-registry.js` | `setSkinningPipelineFactory, SkinnedLitPipeline, SkinnedPrograms, SkinnedShadowPipeline, SkinnedUnlitPipeline` | Import |

**Exports:**
- Classes: `JointPaletteTextures`, `SkinnedUnlitProgram`, `SkinnedLitProgram`, `SkinnedShadowProgram`
- Functions: `registerSkinningPipeline`

---

### `packages/render-webgl/src/gl-cluster-registry.ts` - gl-cluster-registry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `SceneLights, Renderer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `WebglContext, GlProgramHandle` | Import (type-only) |

**Exports:**
- Functions: `setGlClusters`
- Constants: `glClusters`

---

### `packages/render-webgl/src/gl-picking.ts` - The WebGL 2 picking service (§71, §62; RFC 0005, 2026-08-28) — the id-buffer

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `isViewMirrored, renderItemFace` |
| `@fourjs/core` | `DEV, FourError, devWarnOnce` |
| `@fourjs/math` | `Frustum, Matrix4` |
| `@fourjs/render` | `RenderTarget, MAX_SKINNING_JOINTS, assertEncodableCandidateCount, buildRenderList, buildViewRenderList, collectPickCandidates, decodePickId, encodePickId, PickRequest, PickResult, PickingService, RenderItem, RenderItemClip` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-material-face.js` | `applyGlFace` | Import |
| `./gl-polygon-offset.js` | `GlPolygonOffset` | Import |
| `./gl-reversed-depth.js` | `glDepthFunc, glProjection, setClipControl` | Import |
| `./gl-cutout.js` | `CUTOUT_VERTEX_INPUT, CUTOUT_FRAGMENT, GlCutoutUniforms` | Import |
| `./gl-geometry.js` | `drawGeometryRange, GeometryCache` | Import |
| `./gl-particles.js` | `PARTICLE_VERTEX_SHADER_SOURCE, ParticleBatchCache, ParticleGlContext` | Import |
| `./gl-picking-registry.js` | `setPickingServiceFactory, PickingRendererHost` | Import |
| `./gl-program.js` | `GL, GL_COMPARES, GL_STENCIL_OPS, createLinkedProgram, uploadMatrix4, requireUniform, GlProgramHandle, GlUniformLocation, WebglContext` | Import |
| `./gl-render-target.js` | `RenderTargetRecord` | Import (type-only) |
| `./gl-skinning-glsl.js` | `SKINNING_GLSL` | Import |

**Exports:**
- Classes: `IdPassProgram`, `ParticleIdProgram`, `SkinnedIdProgram`, `WebglPickingService`
- Functions: `nextPoll`, `registerPickingPipeline`
- Constants: `PICKING_GL`

---

### `packages/render-webgl/src/gl-particles.ts` - The batched particle pipeline for the WebGL 2 backend (§36, §64 stage 6,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `PARTICLE_COLOR_OFFSET, PARTICLE_POSITION_OFFSET, PARTICLE_ROTATION_OFFSET, PARTICLE_SIZE_OFFSET, PARTICLE_SOFTNESS_OFFSET, PARTICLE_WIDE_INSTANCE_FLOATS, TRAIL_COLOR_OFFSET, TRAIL_POSITION_OFFSET, TRAIL_VERTEX_FLOATS, ParticleRenderItem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `useFogProgram` | Import |
| `./gl-program.js` | `GL, POSITION_ATTRIBUTE_LOCATION, MAP_TEXTURE_UNIT, createLinkedProgram, uploadMatrix4, requireUniform, GlBuffer, GlProgramHandle, GlUniformLocation, GlVertexArray, WebglContext` | Import |
| `./gl-particles-registry.js` | `particleItemFloats, setParticlePipelineFactory, ParticlePrograms` | Import |

**Exports:**
- Classes: `ParticleProgram`, `ParticleAppearanceProgram`, `ParticleBatchCache`, `ParticleTrailProgram`, `ParticleTrailBatchCache`
- Interfaces: `ParticleGlContext`, `ParticleBatchRecord`, `ParticleTrailBatchRecord`
- Functions: `registerParticlePipeline`
- Constants: `PARTICLE_GL`, `PARTICLE_ATTRIBUTE_LOCATIONS`, `PARTICLE_VERTEX_SHADER_SOURCE`, `PARTICLE_DEPTH_TEXTURE_UNIT`

---

### `packages/render-webgl/src/gl-variance-shadows.ts` - gl-variance-shadows module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-variance-registry.js` | `setVarianceReceiver` | Import |

**Exports:**
- Functions: `registerGlVarianceShadows`

---

### `packages/render-webgl/src/register.ts` - This backend's opt-in to §62's renderer registry (R-2, A-8).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `registerRenderer, RendererOptions, RendererRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webgl-renderer.js` | `WebglRenderer` | Import |

**Exports:**
- Functions: `isWebgl2Supported`, `registerWebglRenderer`, `probeWebgl2Context`

---

### `packages/render-webgl/src/scalar-volume.ts` - scalar-volume module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `scalarVolumeParameters, ScalarVolume, RenderTarget` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color-attachments.js` | `WebglColorAttachmentPass` | Import |
| `./gl-program.js` | `GL, GlTexture, GlProgramHandle, requireUniform` | Import |
| `./scalar-volume-shader.js` | `scalarVolumeGlsl` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Classes: `WebglScalarVolumePass`

---

### `packages/render-webgl/src/gl-polygon-offset.ts` - gl-polygon-offset module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, WebglContext` | Import |

**Exports:**
- Classes: `GlPolygonOffset`

---

### `packages/render-webgl/src/fxaa-r187.glsl.ts` - GLSL ES 3.0 body of r187 `FXAAShader.js` `ApplyFXAA`, sampling `source` at `vUv`

**Exports:**
- Constants: `FXAA_R187_GLSL`

---

### `packages/render-webgl/src/scalar-volume-shader.ts` - scalar-volume-shader module

**Exports:**
- Constants: `scalarVolumeGlsl`

---

### `packages/render-webgl/src/gl-shadow-registry.ts` - The shadow pipeline's registration slot (§69, §62; 2026-09-11) — the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `collectSceneLights` |
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `WebglContext` | Import (type-only) |

**Exports:**
- Interfaces: `ShadowCasterPipeline`, `ShadowPipelineFactory`
- Functions: `setShadowPipelineFactory`, `resolveShadowPipelineFactory`, `clearRegisteredShadowPipeline`

---

### `packages/render-webgl/src/gl-shadow.ts` - The depth-only caster pipeline (§69) — this backend's seventh program (R-18,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `collectSceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-cutout.js` | `CUTOUT_VERTEX_INPUT, CUTOUT_FRAGMENT, GlCutoutUniforms` | Import |
| `./gl-program.js` | `createLinkedProgram, uploadMatrix4, requireUniform, GlProgramHandle, GlUniformLocation, WebglContext` | Import |
| `./gl-shadow-registry.js` | `setShadowPipelineFactory` | Import |

**Exports:**
- Classes: `ShadowProgram`
- Functions: `registerShadowPipeline`

---

### `packages/render-webgl/src/gl-texture-background.ts` - gl-texture-background module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, createLinkedProgram, requireUniform, GlTexture, WebglContext` | Import |

**Exports:**
- Classes: `GlTextureBackground`

---

### `packages/render-webgl/src/gl-effect-registry.ts` - The effect pipeline's registration slot (§70, §62; 2026-09-11) — the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `OutputTransformEffect` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `WebglContext` | Import (type-only) |

**Exports:**
- Interfaces: `EffectPipeline`, `EffectPipelineFactory`
- Functions: `setEffectPipelineFactory`, `resolveEffectPipelineFactory`, `clearRegisteredEffectPipeline`
- Constants: `EFFECT_TEXTURE_UNIT`, `EFFECT_VERTEX_COUNT`

---

### `packages/render-webgl/src/node-pipeline-registry.ts` - The node-material pipeline's registration slot (§60, §62; RFC 0001, gap

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `EffectDestinationRect, GraphEffect, EffectRenderPass, NodeRenderItem, SceneLights, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-texture.js` | `TextureCache` | Import (type-only) |
| `./gl-render-target.js` | `RenderTargetRecord, RenderTargetCache` | Import (type-only) |
| `./resolve-texture.js` | `TextureDrawTarget` | Import (type-only) |
| `./gl-program.js` | `WebglContext` | Import (type-only) |
| `./gl-geometry.js` | `` | Import (type-only) |

**Exports:**
- Interfaces: `NodeMaterialProgram`, `NodeMaterialPrograms`, `NodeMaterialPipelineFactory`
- Types: `NodeItemMaterial`
- Functions: `setNodeMaterialPipelineFactory`, `resolveNodeMaterialPipelineFactory`, `clearRegisteredNodeMaterialPipeline`
- Constants: `NODE_SURFACE_TEXTURE_UNIT_BASE`

---

### `packages/render-webgl/src/gl-program.ts` - The WebGL 2 surface this backend uses, and the pipelines it draws with

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Disposable` |
| `@fourjs/math` | `writeNormalMatrixOrIdentity, Matrix4, Vector3` |
| `@fourjs/render` | `MAX_LIGHT_SLOTS, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./alpha-hash.js` | `ALPHA_HASH_GLSL` | Import |
| `./gl-variance-registry.js` | `varianceReceiver` | Import |
| `./gl-probe-grid-registry.js` | `glProbeGrid` | Import |
| `./gl-ies-shader.js` | `glIesShader` | Import |
| `./gl-morph-registry.js` | `resolveMorphSources, MorphVertexSources` | Import |
| `./gl-shadow-atlas-registry.js` | `resolveShadowAtlasGlsl` | Import |
| `./gl-constants.js` | `* as GL` | Import |

**Exports:**
- Classes: `HemisphereLightUniforms`, `PunctualLightUniforms`, `ShadowUniforms`, `UnlitProgram`, `SpriteProgram`, `LitProgram`
- Interfaces: `WebglContext`
- Types: `GlShader`, `GlProgramHandle`, `GlBuffer`, `GlVertexArray`, `GlUniformLocation`, `GlTexture`, `GlFramebuffer`, `GlRenderbuffer`, `GlSync`, `GlQuery`
- Functions: `morphPositionLocation`, `morphNormalLocation`, `setAtlasUniformBinder`, `uploadMatrix4`, `uploadNormalMatrix`, `uploadMaterialColor`, `withShadowAtlas`, `createLinkedProgram`, `requireUniform`, `aliasFogContext`, `setGlViewFog`, `useFogProgram`, `fogFragment`, `createStereoUnlitProgram`
- Constants: `GL_COMPARES`, `GL_STENCIL_OPS`, `POSITION_ATTRIBUTE_LOCATION`, `NORMAL_ATTRIBUTE_LOCATION`, `TANGENT_ATTRIBUTE_LOCATION`, `UV_ATTRIBUTE_LOCATION`, `COLOR_ATTRIBUTE_LOCATION`, `JOINTS_ATTRIBUTE_LOCATION`, `WEIGHTS_ATTRIBUTE_LOCATION`, `POSITION1_ATTRIBUTE_LOCATION`, `NORMAL1_ATTRIBUTE_LOCATION`, `JOINTS1_ATTRIBUTE_LOCATION`, `WEIGHTS1_ATTRIBUTE_LOCATION`, `MAP_TEXTURE_UNIT`, `SHADOW_TEXTURE_UNIT`, `METAL_ROUGHNESS_TEXTURE_UNIT`, `EMISSIVE_TEXTURE_UNIT`, `FRAGMENT_SHADER_SOURCE`, `PUNCTUAL_PROFILE_GLSL`, `PUNCTUAL_LIGHT_GLSL`, `HEMISPHERE_LIGHT_GLSL`, `SHADOW_ATLAS_MARKER`, `SHADOW_ATLAS_BRANCH_MARKER`, `SHADOW_GLSL`, `LIT_FRAGMENT_SHADER_SOURCE`, `matrixScratch`

---

### `packages/render-webgl/src/gl-reversed-depth.ts` - gl-reversed-depth module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `copyCameraProjection, Renderer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, WebglContext` | Import |

**Exports:**
- Interfaces: `GlClipControl`
- Functions: `readClipControl`, `setClipControl`, `glDepthFunc`, `glProjection`

---

### `packages/render-webgl/src/async-pixel-read.ts` - async-pixel-read module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Rectangle2` |
| `@fourjs/render` | `validateReadbackRegion, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlBuffer, GlFramebuffer, GlRenderbuffer, GlSync, GlTexture` | Import |
| `./gl-picking.js` | `PICKING_GL, nextPoll` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Interfaces: `AsyncPixelReadOptions`
- Functions: `readWebglPixelsAsync`

---

### `packages/render-webgl/src/texture-region-copy.ts` - texture-region-copy module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `resolveTextureRegionCopy, Texture, RenderTarget, TextureRegionCopy` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlFramebuffer, GlTexture` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Functions: `copyWebglTextureRegion`

---

### `packages/render-webgl/src/gl-iridescence.ts` - Thin-film Fresnel interference using the Fourier sensitivity fit of Belcour and Barla (2017).

**Exports:**
- Constants: `IRIDESCENCE_GLSL`

---

### `packages/render-webgl/src/bounds-visibility.ts` - bounds-visibility module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Box3, Matrix4` |
| `@fourjs/render` | `projectVisibilityBounds, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, createLinkedProgram, requireUniform, GlQuery, GlProgramHandle, GlFramebuffer` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |
| `./target-resources.js` | `webglTargetResources` | Import |

**Exports:**
- Functions: `queryWebglBoundsVisibility`

---

### `packages/render-webgl/src/webgl-renderer.ts` - The WebGL 2 backend (§61, §62, §120) — the MVP's only renderer.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `woodShaders` |
| `@fourjs/render` | `getSceneBackgroundColor, countDraw` |
| `@fourjs/render` | `ShadowMapCapture` |
| `@fourjs/render` | `isViewMirrored, renderItemFace, orderedTransparentFaces` |
| `@fourjs/core` | `DEV, devWarnOnce, EventEmitter, FourError` |
| `@fourjs/math` | `Frustum, Matrix4, Rectangle2` |
| `@fourjs/render` | `MAX_SKINNING_JOINTS, MAX_TEXTURE_SKINNING_JOINTS, RenderTarget, TransmissionCapture, buildInterpolatedRenderList, buildRenderList, getCubeBackgroundSettings, getSceneTextureBackground, getSceneFog, packViewFog, buildViewRenderList, MAX_SHADOWED_PUNCTUAL_LIGHTS, MAX_SHADOW_CASCADES, collectUnshadowedSceneLights, unionViewLayerMask, ShadowAtlasRefresh, createSceneLights, isRenderTargetTexture, intersectScissor, validateReadbackRegion, COLOR_GRADE_DEFAULTS, EffectRenderPass, InstancedRun, GraphEffect, PickingService, RenderItem, RenderItemKind, RenderStatistics, Renderer, beginShaderDrawUpdates, RendererCapabilities, RendererResourceAllocations, ScissorRect, SceneLights, RendererEventMap, RendererOptions, ScreenEffectRenderer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-material-face.js` | `applyGlFace` | Import |
| `./gl-polygon-offset.js` | `GlPolygonOffset` | Import |
| `./resolve-texture.js` | `resolveTexture` | Import |
| `./gl-reversed-depth.js` | `glDepthFunc, glProjection, readClipControl, setClipControl, GlClipControl` | Import |
| `./gl-program.js` | `setGlViewFog` | Import |
| `./gl-cluster-registry.js` | `glClusters` | Import |
| `./gl-probe-grid-registry.js` | `glProbeGrid` | Import |
| `./gl-ies-registry.js` | `glIes, GlIesAtlas` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./gl-texture-background.js` | `GlTextureBackground` | Import |
| `./gl-cube-background.js` | `GlCubeBackground` | Import |
| `./gl-batch.js` | `InstanceGlContext, RenderBatching` | Import (type-only) |
| `./gl-effect-registry.js` | `EFFECT_TEXTURE_UNIT, EFFECT_VERTEX_COUNT, resolveEffectPipelineFactory, EffectPipeline` | Import |
| `./gl-geometry.js` | `drawGeometryRange, GeometryCache, glMode` | Import |
| `./gl-gpu-timer.js` | `GlGpuTimer, hasDisjointTimerQuery` | Import |
| `./gl-particles-registry.js` | `particleItemFloats, resolveParticlePipelineFactory, ParticleAppearancePipeline, ParticleBillboardPipeline, ParticlePrograms` | Import |
| `./gl-particles.js` | `ParticleGlContext` | Import (type-only) |
| `./gl-program.js` | `GL, GL_COMPARES, GL_STENCIL_OPS, LitProgram, MAP_TEXTURE_UNIT, SHADOW_TEXTURE_UNIT, SpriteProgram, UnlitProgram, GlTexture` | Import |
| `./gl-picking-registry.js` | `resolvePickingServiceFactory, PickingRendererHost` | Import |
| `./gl-render-target.js` | `GlTransientTargetPool, RenderTargetCache, RenderTargetRecord` | Import |
| `./gl-skinning-registry.js` | `resolveSkinningPipelineFactory, SkinnedPrograms, SkinnedShadowPipeline` | Import |
| `./node-pipeline-registry.js` | `NODE_SURFACE_TEXTURE_UNIT_BASE, resolveNodeMaterialPipelineFactory, NodeMaterialProgram, NodeMaterialPrograms` | Import |
| `./gl-morph-registry.js` | `resolveMorphSources` | Import |
| `./gl-shadow-atlas-registry.js` | `resolveShadowAtlasGlsl` | Import |
| `./gl-shadow-registry.js` | `resolveShadowPipelineFactory, ShadowCasterPipeline` | Import |
| `./gl-standard-registry.js` | `resolveStandardPipelineFactory, StandardPipeline, StandardMaterialBindings, BindStandardTexture` | Import |
| `./gl-texture.js` | `TextureCache, queryCompressedFormats, queryMaxAnisotropy, CacheableTexture` | Import |

**Exports:**
- Classes: `WebglRenderer`
- Interfaces: `WebglFramebufferSurface`, `WebglContextEventLike`, `WebglCanvas`, `WebglContextAttributes`

---

### `packages/render-webgl/src/gl-variance-registry.ts` - gl-variance-registry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `SceneLights` |

**Exports:**
- Functions: `setVarianceReceiver`
- Constants: `varianceReceiver`

---

### `packages/render-webgl/src/gl-particles-registry.ts` - The particle pipeline's registration slot (§36, §62; 2026-09-11) — the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `PARTICLE_INSTANCE_FLOATS, ParticleRenderItem` |
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-particles.js` | `ParticleBatchCache, ParticleGlContext, ParticleTrailBatchCache` | Import (type-only) |

**Exports:**
- Interfaces: `ParticleBillboardPipeline`, `ParticleAppearancePipeline`, `ParticlePrograms`, `ParticlePipelineFactory`
- Functions: `particleItemFloats`, `setParticlePipelineFactory`, `resolveParticlePipelineFactory`, `clearRegisteredParticlePipeline`

---

### `packages/render-webgl/src/gl-ies.ts` - gl-ies module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/render` | `IesProfileBank, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, SHADOW_TEXTURE_UNIT, WebglContext, GlFramebuffer, GlTexture` | Import |
| `./gl-render-target.js` | `RenderTargetRecord` | Import (type-only) |
| `./gl-ies-registry.js` | `setGlIes, GlIesAtlas` | Import |
| `./gl-ies-shader.js` | `setGlIesShader` | Import |

**Exports:**
- Functions: `registerGlIesLights`

---

### `packages/render-webgl/src/gl-standard.ts` - The metallic-roughness pipeline (§59, §68) — this backend's sixth program,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `GGX_ENERGY_WORDS, woodShaders` |
| `@fourjs/scene` | `Camera, Node` |
| `@fourjs/core` | `Disposable` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/render` | `TransmissionCapture, getEnvironmentLight, SceneLights, StandardRenderItem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-cluster-registry.js` | `glClusters` | Import |
| `./alpha-hash.js` | `ALPHA_HASH_GLSL` | Import |
| `./gl-iridescence.js` | `IRIDESCENCE_GLSL` | Import |
| `./gl-program.js` | `useFogProgram` | Import |
| `./gl-texture.js` | `TextureCache` | Import (type-only) |
| `./gl-program.js` | `GL, EMISSIVE_TEXTURE_UNIT, MAP_TEXTURE_UNIT, METAL_ROUGHNESS_TEXTURE_UNIT, HEMISPHERE_LIGHT_GLSL, HemisphereLightUniforms, PUNCTUAL_LIGHT_GLSL, PunctualLightUniforms, SHADOW_GLSL, ShadowUniforms, createLinkedProgram, uploadMatrix4, requireUniform, uploadNormalMatrix, GlProgramHandle, GlUniformLocation, WebglContext` | Import |
| `./gl-standard-registry.js` | `ENVIRONMENT_TEXTURE_UNIT, setStandardPipelineFactory, StandardPipeline, BindStandardTexture` | Import |

**Exports:**
- Classes: `StandardProgram`
- Functions: `registerStandardPipeline`
- Constants: `NORMAL_TEXTURE_UNIT`, `OCCLUSION_TEXTURE_UNIT`, `SPECULAR_TEXTURE_UNIT`

---

### `packages/render-webgl/src/gl-node-program.ts` - The node-material pipeline (§60, §62; RFC 0001 — gap R-14): a GLSL ES 3.00

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `materialXNoiseSource, materialXNoiseCall` |
| `@fourjs/render` | `isShaderComparison, isShaderIntegerType, shaderIntegerLiteral, shaderPackingExpression, resolveNodeEnvironment, writeEffectViewport, EffectDestinationRect` |
| `@fourjs/render` | `effectColorAttachments, effectAttachmentFeedback, EffectRenderPass` |
| `@fourjs/scene` | `Node` |
| `@fourjs/render` | `integerSampleType` |
| `@fourjs/render` | `NodeRenderItem, ShaderCustomAttribute` |
| `@fourjs/core` | `DEV, FourError, devWarnOnce, Disposable` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `analyzeShaderGraph, graphForTangentStream, MAX_PUNCTUAL_LIGHTS, resolveShaderSelect, SHADER_LIGHT_ARRAY_TYPES, SHADER_LIGHT_SLOTS, SceneLights, GraphEffect, ShaderLightMember, createShaderSourceMap, ShaderSourceMap, ShaderAttributeName, ShaderDomain, ShaderGraph, ShaderGraphAnalysis, ShaderNode, ShaderUniformReflection, ShaderValueType` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-color-framebuffer.js` | `bindColorFramebuffer` | Import |
| `./gl-render-target.js` | `RenderTargetRecord` | Import (type-only) |
| `./alpha-hash.js` | `ALPHA_HASH_GLSL` | Import |
| `./gl-named-attributes.js` | `GlNamedAttributes` | Import |
| `./gl-geometry.js` | `drawGeometryRange, GeometryRecord` | Import |
| `./resolve-texture.js` | `resolveTexture, TextureDrawTarget` | Import |
| `./gl-texture.js` | `TextureCache` | Import (type-only) |
| `./gl-render-target.js` | `RenderTargetCache` | Import (type-only) |
| `./gl-program.js` | `GL, GlTexture, useFogProgram` | Import |
| `./gl-program.js` | `createLinkedProgram, PUNCTUAL_PROFILE_GLSL, SHADOW_TEXTURE_UNIT, SHADOW_GLSL, ShadowUniforms, matrixScratch, uploadMatrix4, requireUniform, GlProgramHandle, GlUniformLocation, WebglContext` | Import |
| `./node-pipeline-registry.js` | `NODE_SURFACE_TEXTURE_UNIT_BASE, setNodeMaterialPipelineFactory, NodeItemMaterial, NodeMaterialProgram, NodeMaterialPrograms` | Import |
| `./gl-node-uniform-block.js` | `GlNodeUniformBlock` | Import |

**Exports:**
- Classes: `GlNodeProgram`, `GlNodeProgramCache`
- Interfaces: `EmittedNodeShader`
- Functions: `emitShaderGraphGlsl`, `registerNodeMaterialPipeline`

---

### `packages/render-webgl/src/gl-named-attributes.ts` - gl-named-attributes module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `resolveShaderVertexColor, resolveShaderAttributeReference` |
| `@fourjs/render` | `NodeRenderItem, ShaderCustomAttribute` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./external-buffer-attribute.js` | `borrowedWebglField` | Import |
| `./gl-geometry.js` | `GeometryRecord` | Import (type-only) |
| `./gl-program.js` | `GL, GlBuffer, GlVertexArray, WebglContext` | Import |
| `./gl-batch.js` | `InstanceGlContext` | Import (type-only) |

**Exports:**
- Classes: `GlNamedAttributes`

---

### `packages/render-webgl/src/color-attachments.ts` - color-attachments module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/render` | `validateColorAttachments, RenderTarget, AttachmentShader` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-color-framebuffer.js` | `bindColorFramebuffer` | Import |
| `./gl-program.js` | `GL, createLinkedProgram, GlFramebuffer, GlTexture, GlRenderbuffer, GlProgramHandle, WebglContext` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |
| `./target-resources.js` | `webglTargetResources` | Import |

**Exports:**
- Classes: `WebglColorAttachmentPass`

---

### `packages/render-webgl/src/framebuffer-copy.ts` - framebuffer-copy module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `resolveFramebufferCopy, FramebufferCopyRegion, RenderTarget, Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, GlFramebuffer, GlTexture, GlRenderbuffer` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Interfaces: `WebglFramebufferCopyOptions`
- Functions: `copyWebglFramebufferToTexture`

---

### `packages/render-webgl/src/gl-morph-registry.ts` - The 2..4-target morph programs' registration slot (§54, RFC 0003 WP-SK.4;

**Exports:**
- Interfaces: `MorphVertexSources`
- Functions: `setMorphSources`, `resolveMorphSources`, `clearRegisteredMorphTargets`

---

### `packages/render-webgl/src/external-buffer-attribute.ts` - Resolves a named field only for its owning GL context.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `NodeRenderItem` |

**Exports:**
- Interfaces: `WebglBufferAttributeContext`, `WebglBufferAttributeOptions`
- Functions: `bindWebglBufferAttribute`, `borrowedWebglField`

---

### `packages/render-webgl/src/gl-probe-grid.ts` - gl-probe-grid module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `packLightProbeGrids` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, WebglContext` | Import |
| `./gl-probe-grid-registry.js` | `setGlProbeGrid` | Import |
| `./gl-probe-grid-shader.js` | `probeGridGlsl` | Import |

**Exports:**
- Functions: `registerGlLightProbeGrids`

---

### `packages/render-webgl/src/gl-cube-background.ts` - gl-cube-background module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GL, createLinkedProgram, requireUniform, WebglContext, GlTexture` | Import |

**Exports:**
- Classes: `GlCubeBackground`

---

### `packages/render-webgl/src/texture-slice.ts` - texture-slice module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Rectangle2` |
| `@fourjs/render` | `textureSliceSize, validateReadbackRegion, validateTextureSliceCopy, RenderTarget, Renderer, TextureSlice, TextureSliceTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-effect.js` | `registerEffectPipeline` | Import |
| `./gl-program.js` | `GL, GlTexture, GlBuffer, GlFramebuffer` | Import |
| `./target-resources.js` | `webglTargetResources` | Import |
| `./webgl-renderer.js` | `WebglRenderer` | Import (type-only) |

**Exports:**
- Functions: `copyWebglTextureSlice`, `renderWebglTextureSlice`, `readWebglTextureSlice`

---

### `packages/render-webgl/src/gl-probe-grid-shader.ts` - gl-probe-grid-shader module

**Exports:**
- Constants: `probeGridGlsl`

---

### `packages/render-webgl/src/gl-shadow-atlas-registry.ts` - The shadow-atlas receiver's registration slot (§69, W6.3; wave 11, packet

**Exports:**
- Interfaces: `ShadowAtlasGlsl`
- Functions: `setShadowAtlasGlsl`, `resolveShadowAtlasGlsl`, `clearRegisteredShadowAtlas`

---

### `packages/render-webgl/src/gl-ies-registry.ts` - gl-ies-registry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gl-program.js` | `GlFramebuffer, WebglContext` | Import (type-only) |
| `./gl-render-target.js` | `RenderTargetRecord` | Import (type-only) |

**Exports:**
- Interfaces: `GlIesAtlas`
- Functions: `setGlIes`
- Constants: `glIes`

---

<a id="packages-physics-box2d-dependencies"></a>

## Packages/physics box2d Dependencies

### `packages/physics-box2d/src/box2d-adapter.ts` - `Box2dAdapter` — the 2D §37 solver adapter over `@box2d/core` 0.11.0 (W8.1).

**External Dependencies:**
| Package | Import |
|---------|--------|
| `@box2d/core` | `b2BodyType, b2CircleShape, b2ContactListener, b2DistanceJointDef, b2_maxFloat, b2PolygonShape, b2PrismaticJointDef, b2RevoluteJointDef, b2Vec2, b2WeldJointDef, b2World, b2WorldManifold, b2AABB, b2ShapeCast, b2Distance, b2DistanceInput, b2DistanceOutput, b2SimplexCache, b2ShapeCastInput, b2ShapeCastOutput, b2TestOverlap, b2Transform` |
| `@box2d/core` | `b2Body, b2Contact, b2Fixture, b2DistanceJoint, b2WeldJoint, b2PrismaticJoint, b2RevoluteJoint, b2Shape` |

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/physics` | `ALL_COLLISION_GROUPS, DEFAULT_FRICTION, DEFAULT_RESTITUTION, DETERMINISM_LEVELS, passesQueryFilter, rejectStalePhysicsHandle, resolveAngularVelocity, resolveQueryOptions, sortHitsByDistance, validateQueryShape, resolveDensity, resolveGravity, resolveRotation, resolveSleepingConfig, validateColliderDescriptor, validateJointDescriptor, validatePhysicsWorldOptions, validateRigidBodyDescriptor` |
| `@fourjs/physics` | `AngularVelocityInput, BodyType, CCDMode, ColliderDescriptor, ContactPoint, JointDescriptor, QueryCandidate, ResolvedQueryOptions, OverlapHit, OverlapQuery, PhysicsBodyHandle, PhysicsCapabilities, PhysicsColliderHandle, PhysicsEvent, PhysicsEventInterest, PhysicsJointHandle, PhysicsSolverAdapter, PhysicsWorldOptions, PointHit, PointQuery, RaycastHit, RaycastQuery, RigidBodyDescriptor, RotationInput, ShapeCastHit, ShapeCastQuery, ShippedJointType, SolverBodyAccess, SolverBodyTuningAccess, SolverJointAccess, SolverJointMotor, Vector3Input` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./snapshot-codec.js` | `SNAPSHOT_FORMAT_VERSION, SNAPSHOT_MAGIC, SnapshotReader, SnapshotWriter` | Import |

**Exports:**
- Classes: `Box2dAdapter`
- Constants: `BOX2D_CORE_VERSION`, `BOX2D_CAPABILITIES`

---

### `packages/physics-box2d/src/index.ts` - Package entry point for @fourjs/physics-box2d (re-exports 6 symbols)

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./box2d-adapter.js` | `Box2dAdapter, BOX2D_CAPABILITIES, BOX2D_CORE_VERSION` | Re-export |
| `./register.js` | `createBox2dAdapter, isBox2dSupported, registerBox2dSolver` | Re-export |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `Box2dAdapter`, `BOX2D_CAPABILITIES`, `BOX2D_CORE_VERSION`, `createBox2dAdapter`, `isBox2dSupported`, `registerBox2dSolver`

---

### `packages/physics-box2d/src/snapshot-codec.ts` - Byte codec for the Box2D adapter's §34 snapshot envelope (W8.3).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Classes: `SnapshotWriter`, `SnapshotReader`
- Constants: `SNAPSHOT_MAGIC`, `SNAPSHOT_FORMAT_VERSION`

---

### `packages/physics-box2d/src/register.ts` - This package's opt-in to §37's solver registry (W8.1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics` | `registerSolver, PhysicsWorldAdapter, PhysicsWorldOptions, SolverRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./box2d-adapter.js` | `Box2dAdapter` | Import |

**Exports:**
- Functions: `isBox2dSupported`, `createBox2dAdapter`, `registerBox2dSolver`

---

<a id="packages-physics-physjs-dependencies"></a>

## Packages/physics physjs Dependencies

### `packages/physics-physjs/src/index.ts` - `@fourjs/physics-physjs` — the PhysJS solver adapters (RFC 0010, §37, §102).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./physjs-adapter.js` | `PHYSJS_CAPABILITIES, PHYSJS_VERSION, PhysJSAdapter2D, PhysJSAdapter3D` | Re-export |
| `./register.js` | `createPhysJSAdapter, isPhysJSSupported, registerPhysJSSolver` | Re-export |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `PHYSJS_CAPABILITIES`, `PHYSJS_VERSION`, `PhysJSAdapter2D`, `PhysJSAdapter3D`, `createPhysJSAdapter`, `isPhysJSSupported`, `registerPhysJSSolver`

---

### `packages/physics-physjs/src/physjs-adapter.ts` - The PhysJS solver adapters (RFC 0010, §37, §102).

**External Dependencies:**
| Package | Import |
|---------|--------|
| `@danielsimonjr/physjs` | `* as pj` |

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/core` | `FourErrorCode` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/physics` | `ALL_COLLISION_GROUPS, DEFAULT_DENSITY, DEFAULT_FRICTION, DEFAULT_RESTITUTION, DETERMINISM_LEVELS, rejectStalePhysicsHandle, resolveAngularVelocity, resolveGravity, resolveRotation, resolveSleepingConfig, passesQueryFilter, resolveQueryOptions, validateColliderDescriptor, validateJointDescriptor, validateQueryShape, validatePhysicsWorldOptions, validateRigidBodyDescriptor, widenToVector3` |
| `@fourjs/physics` | `AngularVelocityInput, BodyType, CCDMode, ColliderDescriptor, CollisionShape, ContactPoint, JointDescriptor, OverlapHit, OverlapQuery, PhysicsBodyHandle, PhysicsCapabilities, PhysicsColliderHandle, PhysicsDimension, PhysicsEvent, PhysicsEventInterest, PhysicsJointHandle, PhysicsWorldAdapter, PhysicsWorldOptions, PointHit, PointQuery, RaycastHit, RaycastQuery, RigidBodyDescriptor, RotationInput, ShapeCastHit, ShapeCastQuery, ShippedJointType, SleepingConfig, SolverBodyAccess, SolverBodyTuningAccess, SolverJointAccess, SolverJointMotor, QueryCandidate, Vector3Input` |

**Exports:**
- Classes: `PhysJSAdapter2D`, `PhysJSAdapter3D`
- Constants: `PHYSJS_VERSION`, `PHYSJS_CAPABILITIES`

---

### `packages/physics-physjs/src/register.ts` - This package's opt-in to §37's solver registry (RFC 0010, decision 3).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics` | `registerSolver, PhysicsWorldAdapter, PhysicsWorldOptions, SolverRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./physjs-adapter.js` | `PhysJSAdapter2D, PhysJSAdapter3D` | Import |

**Exports:**
- Functions: `isPhysJSSupported`, `createPhysJSAdapter`, `registerPhysJSSolver`

---

<a id="packages-core-dependencies"></a>

## Packages/core Dependencies

### `packages/core/src/radix-sort.ts` - radix-sort module

**Exports:**
- Interfaces: `RadixSortOptions`
- Functions: `radixSort`, `radixSort`, `radixSort`

---

### `packages/core/src/disposable.ts` - Explicit disposal (§83).

**Exports:**
- Interfaces: `Disposable`
- Functions: `disposeAll`

---

### `packages/core/src/random.ts` - Seeded pseudo-random numbers for deterministic engine code (§33, plan P8-3).

**Exports:**
- Classes: `SeededRandom`

---

### `packages/core/src/index.ts` - §83 FinalizationRegistry leak bookkeeping (A-4 remainder, 2026-09-06).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./worker-pool.js` | `WorkerPool, PoolWorker` | Re-export |
| `./radix-sort.js` | `radixSort, RadixSortOptions` | Re-export |
| `./float16.js` | `encodeFloat16, decodeFloat16` | Re-export |
| `./conventions.js` | `DEFAULT_GRAVITY_Y` | Re-export |
| `./json.js` | `cloneJsonValue` | Re-export |
| `./random.js` | `SeededRandom` | Re-export |
| `./component.js` | `ComponentRegistry` | Re-export |
| `./disposable.js` | `disposeAll` | Re-export |
| `./leak-registry.js` | `auditFinalizedLeaks, disposeTracked, reportFinalized, resetLeakRegistry, trackDisposable, trackedDisposableId` | Re-export |
| `./dev.js` | `DEV, DEV_WARNING_PREFIX, devAssert, devWarn, devWarnOnce, resetDevWarnings` | Re-export |
| `./errors.js` | `FourError, isFourError` | Re-export |
| `./events.js` | `EventEmitter` | Re-export |
| `./plugin.js` | `PLUGIN_API_VERSION, PluginHost, bindCapability, defineCapability, installPlugins, satisfiesPluginRange` | Re-export |
| `./space.js` | `DEFAULT_SPACE_MODE, SPACE_MODES, isSimulationSpaceMode` | Re-export |
| `./units.js` | `SI_UNITS, angleFromDisplay, angleToDisplay, formatAngle, formatLength, formatMass, formatTime, kilogramsToWorldMass, lengthFromDisplay, lengthToDisplay, massFromDisplay, massToDisplay, metersToWorldLength, resolveUnitSystem, timeFromDisplay, timeToDisplay, unitSymbol, worldLengthToMeters, worldMassToKilograms` | Re-export |
| `./untrusted.js` | `DEFAULT_MAXIMUM_DEPTH, DEFAULT_MAXIMUM_TEXT_LENGTH, parseUntrustedJson` | Re-export |
| `./draw-indices.js` | `expandDrawIndices, ConnectedTopology` | Re-export |
| `./texture-blocks.js` | `textureBlockLayouts, TextureBlockFormat, TextureBlockLayout` | Re-export |
| `./extended-texture-blocks.js` | `registerExtendedTextureFormats` | Re-export |
| `./json.js` | `JsonValue` | Re-export (type-only) |
| `./component.js` | `Component, ComponentHost, ComponentHostBinding, ComponentType` | Re-export (type-only) |
| `./disposable.js` | `Disposable` | Re-export (type-only) |
| `./errors.js` | `FourErrorCode, FourErrorOptions` | Re-export (type-only) |
| `./events.js` | `EventListener, Unsubscribe` | Re-export (type-only) |
| `./plugin.js` | `DefineCapabilityOptions, FourPlugin, PluginCapability, PluginCapabilityBinding, PluginContext, PluginDependency` | Re-export (type-only) |
| `./space.js` | `SpaceMode` | Re-export (type-only) |
| `./units.js` | `AngleUnit, LengthUnit, MassUnit, TimeUnit, UnitQuantity, UnitScale, UnitSystem, UnitSystemInit` | Re-export (type-only) |
| `./untrusted.js` | `UntrustedJsonLimits` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `WorkerPool`, `PoolWorker`, `radixSort`, `RadixSortOptions`, `encodeFloat16`, `decodeFloat16`, `DEFAULT_GRAVITY_Y`, `cloneJsonValue`, `SeededRandom`, `ComponentRegistry`, `disposeAll`, `auditFinalizedLeaks`, `disposeTracked`, `reportFinalized`, `resetLeakRegistry`, `trackDisposable`, `trackedDisposableId`, `DEV`, `DEV_WARNING_PREFIX`, `devAssert`, `devWarn`, `devWarnOnce`, `resetDevWarnings`, `FourError`, `isFourError`, `EventEmitter`, `PLUGIN_API_VERSION`, `PluginHost`, `bindCapability`, `defineCapability`, `installPlugins`, `satisfiesPluginRange`, `DEFAULT_SPACE_MODE`, `SPACE_MODES`, `isSimulationSpaceMode`, `SI_UNITS`, `angleFromDisplay`, `angleToDisplay`, `formatAngle`, `formatLength`, `formatMass`, `formatTime`, `kilogramsToWorldMass`, `lengthFromDisplay`, `lengthToDisplay`, `massFromDisplay`, `massToDisplay`, `metersToWorldLength`, `resolveUnitSystem`, `timeFromDisplay`, `timeToDisplay`, `unitSymbol`, `worldLengthToMeters`, `worldMassToKilograms`, `DEFAULT_MAXIMUM_DEPTH`, `DEFAULT_MAXIMUM_TEXT_LENGTH`, `parseUntrustedJson`, `expandDrawIndices`, `ConnectedTopology`, `textureBlockLayouts`, `TextureBlockFormat`, `TextureBlockLayout`, `registerExtendedTextureFormats`, `JsonValue`, `Component`, `ComponentHost`, `ComponentHostBinding`, `ComponentType`, `Disposable`, `FourErrorCode`, `FourErrorOptions`, `EventListener`, `Unsubscribe`, `DefineCapabilityOptions`, `FourPlugin`, `PluginCapability`, `PluginCapabilityBinding`, `PluginContext`, `PluginDependency`, `SpaceMode`, `AngleUnit`, `LengthUnit`, `MassUnit`, `TimeUnit`, `UnitQuantity`, `UnitScale`, `UnitSystem`, `UnitSystemInit`, `UntrustedJsonLimits`

---

### `packages/core/src/plugin.ts` - The §81 plugin system (RFC 0002, accepted 2026-08-21; gap `A-3`).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./errors.js` | `FourError` | Import |

**Exports:**
- Classes: `PluginHost`
- Interfaces: `PluginDependency`, `FourPlugin`, `PluginCapability`, `DefineCapabilityOptions`, `PluginCapabilityBinding`, `PluginContext`
- Functions: `defineCapability`, `bindCapability`, `satisfiesPluginRange`, `installPlugins`
- Constants: `PLUGIN_API_VERSION`

---

### `packages/core/src/errors.ts` - Error model (§89).

**Exports:**
- Classes: `FourError`
- Interfaces: `FourErrorOptions`
- Types: `FourErrorCode`
- Functions: `isFourError`

---

### `packages/core/src/texture-blocks.ts` - texture-blocks module

**Exports:**
- Types: `TextureBlockLayout`, `TextureBlockFormat`
- Functions: `installTextureBlockLayouts`
- Constants: `textureBlockLayouts`

---

### `packages/core/src/extended-texture-blocks.ts` - extended-texture-blocks module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture-blocks.js` | `installTextureBlockLayouts` | Import |

**Exports:**
- Functions: `registerExtendedTextureFormats`

---

### `packages/core/src/dev.ts` - The build-mode flag (§85, A-4, 2026-08-07) — one place that answers "is this

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./errors.js` | `FourError` | Import |
| `./errors.js` | `FourErrorCode` | Import (type-only) |

**Exports:**
- Functions: `devWarn`, `devWarnOnce`, `resetDevWarnings`, `devAssert`
- Constants: `DEV`, `DEV_WARNING_PREFIX`

---

### `packages/core/src/events.ts` - Typed event emitter (§6b).

**Exports:**
- Classes: `EventEmitter`
- Types: `EventListener`, `Unsubscribe`

---

### `packages/core/src/float16.ts` - float16 module

**Exports:**
- Functions: `encodeFloat16`, `decodeFloat16`

---

### `packages/core/src/units.ts` - The §40 unit system — **display and authoring conversion only** (§40, §98).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./errors.js` | `FourError` | Import |

**Exports:**
- Interfaces: `UnitScale`, `UnitSystem`, `UnitSystemInit`
- Types: `LengthUnit`, `MassUnit`, `TimeUnit`, `AngleUnit`, `UnitQuantity`
- Functions: `resolveUnitSystem`, `angleToDisplay`, `angleFromDisplay`, `timeToDisplay`, `timeFromDisplay`, `lengthToDisplay`, `lengthFromDisplay`, `massToDisplay`, `massFromDisplay`, `worldLengthToMeters`, `metersToWorldLength`, `worldMassToKilograms`, `kilogramsToWorldMass`, `unitSymbol`, `formatLength`, `formatMass`, `formatTime`, `formatAngle`
- Constants: `SI_UNITS`

---

### `packages/core/src/component.ts` - Component model (§6a, plan D2).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./dev.js` | `DEV, devWarn` | Import |
| `./errors.js` | `FourError` | Import |

**Exports:**
- Classes: `ComponentRegistry`
- Interfaces: `ComponentHost`, `Component`, `ComponentHostBinding`
- Types: `ComponentType`

---

### `packages/core/src/untrusted.ts` - Untrusted-input guards for the document formats (§96).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./errors.js` | `FourError` | Import |

**Exports:**
- Interfaces: `UntrustedJsonLimits`
- Functions: `parseUntrustedJson`
- Constants: `DEFAULT_MAXIMUM_TEXT_LENGTH`, `DEFAULT_MAXIMUM_DEPTH`

---

### `packages/core/src/json.ts` - JSON value typing and validation shared by every document format (§34, §79).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./errors.js` | `FourError` | Import |

**Exports:**
- Types: `JsonValue`
- Functions: `cloneJsonValue`

---

### `packages/core/src/draw-indices.ts` - draw-indices module

**Exports:**
- Types: `ConnectedTopology`
- Functions: `expandDrawIndices`

---

### `packages/core/src/space.ts` - §8 *Space Modes* — the vocabulary, and the one rule §8 states (PH-12,

**Exports:**
- Types: `SpaceMode`
- Functions: `isSimulationSpaceMode`
- Constants: `DEFAULT_SPACE_MODE`, `SPACE_MODES`

---

### `packages/core/src/leak-registry.ts` - §83's **leaked-resource** development warning via `FinalizationRegistry`

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./dev.js` | `DEV, devWarnOnce` | Import |

**Exports:**
- Functions: `trackDisposable`, `disposeTracked`, `trackedDisposableId`, `reportFinalized`, `auditFinalizedLeaks`, `resetLeakRegistry`

---

### `packages/core/src/conventions.ts` - Normative default constants shared across pillars (Appendix A, §7a).

**Exports:**
- Constants: `DEFAULT_GRAVITY_Y`

---

### `packages/core/src/worker-pool.ts` - worker-pool module

**Exports:**
- Classes: `WorkerPool`
- Interfaces: `PoolWorker`

---

<a id="packages-scene-dependencies"></a>

## Packages/scene Dependencies

### `packages/scene/src/screen-camera.ts` - §47's `ScreenCamera` — the pixel-rectangle camera (R-37, 2026-08-21).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `DepthRange` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `Camera` | Import |

**Exports:**
- Classes: `ScreenCamera`
- Interfaces: `SurfaceSizedCamera`, `ScreenCameraOptions`
- Types: `ScreenOrigin`, `ScreenUnits`
- Constants: `SCREEN_ORIGINS`, `SCREEN_UNITS`, `DEFAULT_SCREEN_ORIGIN`, `DEFAULT_SCREEN_UNITS`, `DEFAULT_SCREEN_NEAR`, `DEFAULT_SCREEN_FAR`

---

### `packages/scene/src/group.ts` - group module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import |

**Exports:**
- Classes: `Group`
- Functions: `getGroupRenderOrder`

---

### `packages/scene/src/bind-pose.ts` - bind-pose module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |
| `./skeleton.js` | `Skeleton, Bone` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Functions: `captureSkeletonBindPose`, `restoreSkeletonBindPose`

---

### `packages/scene/src/scene.ts` - `Scene` (§6, §46, §104) — the root node, plus the indexed lookups of §46.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Component, ComponentType` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./light.js` | `ColorRGB` | Import (type-only) |
| `./node.js` | `Node, NodeType` | Import |

**Exports:**
- Classes: `Scene`
- Interfaces: `SceneMaterial`

---

### `packages/scene/src/gyroscope.ts` - gyroscope module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./group.js` | `Group` | Import |

**Exports:**
- Classes: `Gyroscope`

---

### `packages/scene/src/spot-shadow-projection.ts` - spot-shadow-projection module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./light.js` | `SpotLight` | Import (type-only) |

**Exports:**
- Functions: `setSpotShadowProjection`

---

### `packages/scene/src/child-operations.ts` - child-operations module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |

**Exports:**
- Functions: `appendNodeChild`, `clearNodeChildren`

---

### `packages/scene/src/camera-framing.ts` - camera-framing module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector2, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `Camera, PerspectiveCamera, OrthographicCamera` | Import (type-only) |

**Exports:**
- Functions: `getCameraViewBounds`, `getCameraViewSize`, `projectWorldToNdc`, `unprojectNdcToWorld`

---

### `packages/scene/src/node-space.ts` - §8's node-level space declaration — {@link NodeSpace} (PH-12 remainder).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEFAULT_SPACE_MODE, SPACE_MODES, Component, ComponentHost, JsonValue, SpaceMode` |
| `@fourjs/math` | `Vector3` |

**Exports:**
- Classes: `NodeSpace`
- Interfaces: `NodeSpaceSerializerShape`, `NodeSpaceOptions`
- Constants: `NODE_SPACE_SERIALIZER`

---

### `packages/scene/src/window-camera.ts` - window-camera module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `PerspectiveCamera` | Import |

**Exports:**
- Functions: `frameCameraWindow`, `estimateCameraWindowFieldOfView`

---

### `packages/scene/src/transform.ts` - Local/world transform of a scene node (§7).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./authority.js` | `warnApplicationTransformWrite, AuthorityNode` | Import |

**Exports:**
- Classes: `Transform`

---

### `packages/scene/src/light-power.ts` - light-power module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./light.js` | `PointLight, RectAreaLight, SpotLight` | Import (type-only) |

**Exports:**
- Functions: `getLightPower`, `setLightPower`

---

### `packages/scene/src/node.ts` - The unified node model (§6), its component delegation (§6a), and its event

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `ComponentRegistry, DEV_WARNING_PREFIX, EventEmitter, FourError, Component, ComponentHost, ComponentType` |
| `@fourjs/math` | `Quaternion, Vector3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./authority.js` | `DEFAULT_TRANSFORM_AUTHORITY, TransformAuthority` | Import |
| `./layers.js` | `DEFAULT_LAYER_MASK, LayerMask` | Import |
| `./transform.js` | `Transform` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Interfaces: `NodeHierarchyEvent`, `NodeEventMap`, `NodeOptions`
- Types: `NodeType`, `HitTestMode`
- Functions: `restoreNodeId`

---

### `packages/scene/src/skeleton.ts` - Bones, skeletons, and morph weights (§54, §14, §17; RFC 0003 — gaps PH-10 +

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Component, ComponentHost, JsonValue` |
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `Bone`, `Skeleton`, `MorphWeights`
- Interfaces: `MorphWeightsSerializerShape`
- Constants: `MORPH_WEIGHTS_SERIALIZER`

---

### `packages/scene/src/camera.ts` - Cameras (§47).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4, Quaternion, Vector3, DepthRange` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./layers.js` | `ALL_LAYERS, LayerMask` | Import |
| `./node.js` | `Node` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `PerspectiveCamera`, `OrthographicCamera`
- Interfaces: `CameraViewOffset`, `PerspectiveCameraOptions`, `OrthographicCameraOptions`
- Functions: `copyCameraProjection`

---

### `packages/scene/src/index.ts` - Package entry point for @fourjs/scene (re-exports 143 symbols)

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./sun-light.js` | `SunLight` | Re-export |
| `./spot-shadow-projection.js` | `setSpotShadowProjection` | Re-export |
| `./light-power.js` | `getLightPower, setLightPower` | Re-export |
| `./light-probe-grid.js` | `LightProbeGrid` | Re-export |
| `./authority.js` | `DEFAULT_TRANSFORM_AUTHORITY, TRANSFORM_AUTHORITIES, beginOwnedTransformWrite, endOwnedTransformWrite, isOwnedTransformWrite, runOwnedTransformWrite, warnApplicationTransformWrite, warnAuthorityConflict` | Re-export |
| `./window-camera.js` | `estimateCameraWindowFieldOfView, frameCameraWindow` | Re-export |
| `./camera-framing.js` | `getCameraViewBounds, projectWorldToNdc, unprojectNdcToWorld, getCameraViewSize` | Re-export |
| `./camera.js` | `Camera, copyCameraProjection, OrthographicCamera, PerspectiveCamera` | Re-export |
| `./screen-camera.js` | `DEFAULT_SCREEN_FAR, DEFAULT_SCREEN_NEAR, DEFAULT_SCREEN_ORIGIN, DEFAULT_SCREEN_UNITS, SCREEN_ORIGINS, SCREEN_UNITS, ScreenCamera` | Re-export |
| `./trackball.js` | `DEFAULT_TRACKBALL_RADIUS, TrackballRig` | Re-export |
| `./gyroscope.js` | `Gyroscope` | Re-export |
| `./group.js` | `Group, getGroupRenderOrder` | Re-export |
| `./lod.js` | `LOD, isLODGroup, isLODVisible, LODLevel` | Re-export |
| `./node-space.js` | `NODE_SPACE_SERIALIZER, NodeSpace` | Re-export |
| `./layers.js` | `ALL_LAYERS, DEFAULT_LAYER, DEFAULT_LAYER_MASK, DEFAULT_LAYER_NAME, LAYER_COUNT, NO_LAYERS, applyLayers, assertLayerMask, defineLayer, isLayerMask, layerIndex, layerMask, layerMaskNames, layerName, layerNames, layersMatch, resetLayers` | Re-export |
| `./light.js` | `DirectionalLight, DirectionalLightShadow, HemisphereLight, RectAreaLight, LightProbe, PointLight, PunctualLight, PunctualLightShadow, SpotLight` | Re-export |
| `./interpolation.js` | `POSE_SNAPSHOT_PRIORITY, PoseBuffer, createSnapshotSystem` | Re-export |
| `./node.js` | `Node, restoreNodeId` | Re-export |
| `./pose-target.js` | `PoseTarget` | Re-export |
| `./retarget.js` | `SkeletonRetarget, RetargetOptions` | Re-export |
| `./bind-pose.js` | `captureSkeletonBindPose, restoreSkeletonBindPose` | Re-export |
| `./skeleton.js` | `Bone, MORPH_WEIGHTS_SERIALIZER, MorphWeights, Skeleton` | Re-export |
| `./scene.js` | `Scene, SceneMaterial` | Re-export |
| `./transform.js` | `Transform` | Re-export |
| `./viewport.js` | `createFullscreenViewport` | Re-export |
| `./world-transforms.js` | `resolveWorldTransform, resolveWorldTransforms` | Re-export |
| `./planar-reflection.js` | `PlanarReflectionCamera, PlanarRefractionCamera` | Re-export |
| `./stereo-camera.js` | `StereoCamera, StereoCameraOptions` | Re-export |
| `./traversal.js` | `findNodeByProperty, findNodesByProperty, walkAncestors, walkSubtree` | Re-export |
| `./reparent.js` | `localToWorld, worldToLocal, reparentPreservingWorld` | Re-export |
| `./camera-copy.js` | `copyCamera` | Re-export |
| `./node-transform-operations.js` | `applyNodeMatrix4, rotateNodeOnAxis, translateNodeOnAxis, setNodeWorldMatrix, getNodeWorldPosition, getNodeWorldQuaternion, getNodeWorldScale` | Re-export |
| `./child-operations.js` | `appendNodeChild, clearNodeChildren` | Re-export |
| `./authority.js` | `AuthorityNode, TransformAuthority` | Re-export (type-only) |
| `./camera.js` | `CameraViewOffset, OrthographicCameraOptions, PerspectiveCameraOptions` | Re-export (type-only) |
| `./screen-camera.js` | `ScreenCameraOptions, ScreenOrigin, ScreenUnits, SurfaceSizedCamera` | Re-export (type-only) |
| `./trackball.js` | `TrackballRigOptions` | Re-export (type-only) |
| `./node-space.js` | `NodeSpaceOptions, NodeSpaceSerializerShape` | Re-export (type-only) |
| `./layers.js` | `LayerMask, LayeredNode` | Re-export (type-only) |
| `./light.js` | `ColorRGB, DirectionalLightOptions, HemisphereLightOptions, RectAreaLightOptions, LightColorInput, DirectionalLightShadowOptions, PunctualLightOptions, PunctualLightShadowOptions, SpotLightOptions, IesAngularTexture, LightImageTexture` | Re-export (type-only) |
| `./interpolation.js` | `PoseSnapshotSystem, SnapshotSystemOptions` | Re-export (type-only) |
| `./node.js` | `HitTestMode, NodeEventMap, NodeHierarchyEvent, NodeOptions, NodeType` | Re-export (type-only) |
| `./skeleton.js` | `MorphWeightsSerializerShape` | Re-export (type-only) |
| `./viewport.js` | `Viewport` | Re-export (type-only) |
| `./world-transforms.js` | `WorldTransformStats` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `SunLight`, `setSpotShadowProjection`, `getLightPower`, `setLightPower`, `LightProbeGrid`, `DEFAULT_TRANSFORM_AUTHORITY`, `TRANSFORM_AUTHORITIES`, `beginOwnedTransformWrite`, `endOwnedTransformWrite`, `isOwnedTransformWrite`, `runOwnedTransformWrite`, `warnApplicationTransformWrite`, `warnAuthorityConflict`, `estimateCameraWindowFieldOfView`, `frameCameraWindow`, `getCameraViewBounds`, `projectWorldToNdc`, `unprojectNdcToWorld`, `getCameraViewSize`, `Camera`, `copyCameraProjection`, `OrthographicCamera`, `PerspectiveCamera`, `DEFAULT_SCREEN_FAR`, `DEFAULT_SCREEN_NEAR`, `DEFAULT_SCREEN_ORIGIN`, `DEFAULT_SCREEN_UNITS`, `SCREEN_ORIGINS`, `SCREEN_UNITS`, `ScreenCamera`, `DEFAULT_TRACKBALL_RADIUS`, `TrackballRig`, `Gyroscope`, `Group`, `getGroupRenderOrder`, `LOD`, `isLODGroup`, `isLODVisible`, `LODLevel`, `NODE_SPACE_SERIALIZER`, `NodeSpace`, `ALL_LAYERS`, `DEFAULT_LAYER`, `DEFAULT_LAYER_MASK`, `DEFAULT_LAYER_NAME`, `LAYER_COUNT`, `NO_LAYERS`, `applyLayers`, `assertLayerMask`, `defineLayer`, `isLayerMask`, `layerIndex`, `layerMask`, `layerMaskNames`, `layerName`, `layerNames`, `layersMatch`, `resetLayers`, `DirectionalLight`, `DirectionalLightShadow`, `HemisphereLight`, `RectAreaLight`, `LightProbe`, `PointLight`, `PunctualLight`, `PunctualLightShadow`, `SpotLight`, `POSE_SNAPSHOT_PRIORITY`, `PoseBuffer`, `createSnapshotSystem`, `Node`, `restoreNodeId`, `PoseTarget`, `SkeletonRetarget`, `RetargetOptions`, `captureSkeletonBindPose`, `restoreSkeletonBindPose`, `Bone`, `MORPH_WEIGHTS_SERIALIZER`, `MorphWeights`, `Skeleton`, `Scene`, `SceneMaterial`, `Transform`, `createFullscreenViewport`, `resolveWorldTransform`, `resolveWorldTransforms`, `PlanarReflectionCamera`, `PlanarRefractionCamera`, `StereoCamera`, `StereoCameraOptions`, `findNodeByProperty`, `findNodesByProperty`, `walkAncestors`, `walkSubtree`, `localToWorld`, `worldToLocal`, `reparentPreservingWorld`, `copyCamera`, `applyNodeMatrix4`, `rotateNodeOnAxis`, `translateNodeOnAxis`, `setNodeWorldMatrix`, `getNodeWorldPosition`, `getNodeWorldQuaternion`, `getNodeWorldScale`, `appendNodeChild`, `clearNodeChildren`, `AuthorityNode`, `TransformAuthority`, `CameraViewOffset`, `OrthographicCameraOptions`, `PerspectiveCameraOptions`, `ScreenCameraOptions`, `ScreenOrigin`, `ScreenUnits`, `SurfaceSizedCamera`, `TrackballRigOptions`, `NodeSpaceOptions`, `NodeSpaceSerializerShape`, `LayerMask`, `LayeredNode`, `ColorRGB`, `DirectionalLightOptions`, `HemisphereLightOptions`, `RectAreaLightOptions`, `LightColorInput`, `DirectionalLightShadowOptions`, `PunctualLightOptions`, `PunctualLightShadowOptions`, `SpotLightOptions`, `IesAngularTexture`, `LightImageTexture`, `PoseSnapshotSystem`, `SnapshotSystemOptions`, `HitTestMode`, `NodeEventMap`, `NodeHierarchyEvent`, `NodeOptions`, `NodeType`, `MorphWeightsSerializerShape`, `Viewport`, `WorldTransformStats`

---

### `packages/scene/src/world-transforms.ts` - World-transform resolution (§7) — the single writer of every

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |
| `./transform.js` | `Transform` | Import (type-only) |

**Exports:**
- Interfaces: `WorldTransformStats`
- Functions: `resolveWorldTransforms`, `resolveWorldTransform`

---

### `packages/scene/src/viewport.ts` - Viewports (§48).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Frustum` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `Camera` | Import (type-only) |
| `./layers.js` | `LayerMask` | Import (type-only) |

**Exports:**
- Interfaces: `Viewport`
- Functions: `createFullscreenViewport`

---

### `packages/scene/src/planar-reflection.ts` - planar-reflection module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector4, DepthRange, Plane` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `Camera, copyCameraProjection` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `PlanarReflectionCamera`, `PlanarRefractionCamera`

---

### `packages/scene/src/authority.ts` - Transform authority (§42).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV_WARNING_PREFIX` |

**Exports:**
- Interfaces: `AuthorityNode`
- Types: `TransformAuthority`
- Functions: `isOwnedTransformWrite`, `beginOwnedTransformWrite`, `endOwnedTransformWrite`, `runOwnedTransformWrite`, `warnApplicationTransformWrite`, `warnAuthorityConflict`
- Constants: `TRANSFORM_AUTHORITIES`, `DEFAULT_TRANSFORM_AUTHORITY`

---

### `packages/scene/src/stereo-camera.ts` - stereo-camera module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, WebGLCoordinateSystem, WebGPUCoordinateSystem, DepthRange` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `Camera, PerspectiveCamera` | Import |

**Exports:**
- Classes: `StereoCamera`
- Interfaces: `StereoCameraOptions`

---

### `packages/scene/src/sun-light.ts` - sun-light module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./light.js` | `DirectionalLight, DirectionalLightOptions` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `SunLight`

---

### `packages/scene/src/node-transform-operations.ts` - node-transform-operations module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Functions: `applyNodeMatrix4`, `rotateNodeOnAxis`, `translateNodeOnAxis`, `getNodeWorldPosition`, `getNodeWorldQuaternion`, `getNodeWorldScale`, `setNodeWorldMatrix`

---

### `packages/scene/src/layers.ts` - Symbolic layers and their compiled masks (§46).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Interfaces: `LayeredNode`
- Types: `LayerMask`
- Functions: `defineLayer`, `layerIndex`, `layerName`, `layerNames`, `layerMask`, `layerMaskNames`, `layersMatch`, `isLayerMask`, `assertLayerMask`, `applyLayers`, `resetLayers`
- Constants: `LAYER_COUNT`, `DEFAULT_LAYER_NAME`, `DEFAULT_LAYER`, `DEFAULT_LAYER_MASK`, `ALL_LAYERS`, `NO_LAYERS`

---

### `packages/scene/src/light.ts` - Lights (§68) — the multi-light tier: directional, point, and spot nodes.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, SphericalHarmonics3, parseColorRGB, srgbToLinearRGB, ColorRGB, Vector3` |
| `@fourjs/math` | `ColorRGB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `DirectionalLightShadow`, `DirectionalLight`, `HemisphereLight`, `RectAreaLight`, `LightProbe`, `PunctualLightShadow`, `PointLight`, `SpotLight`
- Interfaces: `DirectionalLightShadowOptions`, `DirectionalLightOptions`, `HemisphereLightOptions`, `RectAreaLightOptions`, `PunctualLightOptions`, `PunctualLightShadowOptions`, `LightImageTexture`, `SpotLightOptions`
- Types: `LightColorInput`, `IesAngularTexture`
- Re-exports: `ColorRGB`

---

### `packages/scene/src/lod.ts` - Groups alternate representations of an object. Distance is measured between

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./group.js` | `Group` | Import |
| `./node.js` | `Node` | Import (type-only) |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `LOD`
- Interfaces: `LODLevel`
- Functions: `isLODGroup`, `isLODVisible`

---

### `packages/scene/src/interpolation.ts` - Previous/current pose storage and render interpolation (§43).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |

**Exports:**
- Classes: `PoseBuffer`
- Interfaces: `SnapshotSystemOptions`, `PoseSnapshotSystem`
- Functions: `createSnapshotSystem`
- Constants: `POSE_SNAPSHOT_PRIORITY`

---

### `packages/scene/src/camera-copy.ts` - camera-copy module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera.js` | `PerspectiveCamera, OrthographicCamera` | Import |

**Exports:**
- Functions: `copyCamera`, `copyCamera`, `copyCamera`

---

### `packages/scene/src/reparent.ts` - Moves a node to a parent (or the root) while preserving its world transform.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Functions: `localToWorld`, `worldToLocal`, `reparentPreservingWorld`

---

### `packages/scene/src/light-probe-grid.ts` - light-probe-grid module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, SphericalHarmonics3, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `LightProbeGrid`

---

### `packages/scene/src/pose-target.ts` - The `PoseTarget` component (§6a, §19, §42) — the pose animation *asks* for,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Component, ComponentHost` |
| `@fourjs/math` | `Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./transform.js` | `Transform` | Import (type-only) |

**Exports:**
- Classes: `PoseTarget`

---

### `packages/scene/src/retarget.ts` - retarget module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |
| `./skeleton.js` | `Skeleton, Bone` | Import (type-only) |
| `./world-transforms.js` | `resolveWorldTransform` | Import |

**Exports:**
- Classes: `SkeletonRetarget`
- Interfaces: `RetargetOptions`

---

### `packages/scene/src/trackball.ts` - §44/§47's **trackball** rig (R-37, 2026-08-21) — the last of the seven camera

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./authority.js` | `beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict` | Import |
| `./node.js` | `Node` | Import (type-only) |
| `./screen-camera.js` | `DEFAULT_SCREEN_ORIGIN, ScreenOrigin` | Import |

**Exports:**
- Classes: `TrackballRig`
- Interfaces: `TrackballRigOptions`
- Constants: `DEFAULT_TRACKBALL_RADIUS`

---

### `packages/scene/src/traversal.ts` - Iterates a subtree in depth-first insertion order, including the root.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node.js` | `Node` | Import (type-only) |

**Exports:**
- Functions: `findNodeByProperty`, `findNodesByProperty`

---

<a id="packages-assets-dependencies"></a>

## Packages/assets Dependencies

### `packages/assets/src/bvh.ts` - bvh module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |

**Exports:**
- Interfaces: `BvhJoint`, `BvhAsset`
- Types: `BvhChannel`
- Functions: `parseBvh`, `createBvhLoader`

---

### `packages/assets/src/spz.ts` - spz module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./gzip.js` | `createGzipLoader` | Import |
| `./gaussian-splat.js` | `writeGaussianCovariance, GaussianSplatAsset` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `SpzAsset`, `SpzOptions`
- Functions: `createSpzLoader`

---

### `packages/assets/src/ply.ts` - ply module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `PlyAsset`
- Types: `PlyPropertyArray`, `PlyLoaderOptions`
- Functions: `invalidPly`, `plyHeader`, `plyReader`, `plyFloat`, `createPlyLoader`

---

### `packages/assets/src/materialx-routing.ts` - Each entry gives the number of indices and the number of components returned per index.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Functions: `materialXChannel`, `materialXRouting`

---

### `packages/assets/src/vox.ts` - vox module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `modelError, ModelBudget` | Import |
| `./vox-mesh.js` | `defaultVoxPalette, meshVox, voxGrid, VoxModel` | Import |
| `./vox-mesh.js` | `VoxModel` | Re-export (type-only) |

**Exports:**
- Interfaces: `VoxNode`, `VoxAsset`, `VoxLoaderOptions`, `VoxVolume`
- Functions: `createVoxLoader`, `createVoxVolumeLoader`
- Re-exports: `VoxModel`

---

### `packages/assets/src/asset-manager.ts` - The asset manager (§76) — one cache, one refcount, one fetch per asset.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, FourError, devWarnOnce, disposeAll, isFourError, Disposable` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./loading-lifecycle.js` | `AssetLoadingLifecycle` | Import (type-only) |
| `./bounded-body.js` | `ReadableBodyLike` | Import (type-only) |
| `./bounded-body.js` | `boundBody, collectBody, concatChunks` | Import |
| `./content-hash.js` | `resolveGlobalDigest, resolveGlobalTextDecoder, DigestLike, TextDecodeLike` | Import |
| `./bounded-body.js` | `ReadableBodyLike, ByteReaderLike` | Re-export (type-only) |

**Exports:**
- Classes: `AssetManager`
- Interfaces: `FetchResponse`, `AssetProgressEvent`, `WorkerLike`, `AssetWithDependencies`, `AssetGraph`, `AssetGraphLoadOptions`, `ResponseHeadersLike`, `TimerLike`, `AssetLoadContext`, `AssetRequestOptions`, `FetchInit`, `AbortHandle`, `AbortSignalLike`, `AssetLoadOptions`, `AssetLoader`, `AssetManagerOptions`
- Types: `AssetWatchLike`, `FetchLike`
- Functions: `resolveGlobalFetch`
- Constants: `DEFAULT_MAXIMUM_BYTES`, `DEFAULT_TIMEOUT_SECONDS`
- Re-exports: `ReadableBodyLike`, `ByteReaderLike`

---

### `packages/assets/src/bounded-basis.ts` - Bounded Basis Universal transcoder (§77, §96; R-30c). Mirrors the wave-4

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Import |
| `./image-memory.js` | `registerBoundedImageDecoder` | Import |
| `./ktx2.js` | `parseKtx2` | Import |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES` | Import |
| `./wasm-memory.js` | `limitWasmMemory` | Import |
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Re-export |

**Exports:**
- Interfaces: `BoundedBasisTranscoderOptions`, `BasisTranscodeRequest`, `BasisTextureSource`
- Types: `BasisTextureFormat`, `BasisTranscoder`
- Functions: `createBoundedBasisTranscoder`
- Constants: `BASIS_TARGET_CODES`
- Re-exports: `DEFAULT_IMAGE_WORKING_BYTES`

---

### `packages/assets/src/fbx-model.ts` - fbx-model module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./fbx-animation.js` | `FbxAnimationTable` | Import |
| `./fbx-skin.js` | `FbxSkinTable` | Import |
| `./fbx-texture.js` | `FbxTextureTable` | Import |
| `./fbx-shape.js` | `FbxShapes` | Import |
| `./fbx-material.js` | `fbxMaterial, isFbxMaterialProperty, FbxMaterial` | Import |
| `./model-package.js` | `modelError, ModelBudget` | Import |

**Exports:**
- Classes: `FbxModelTable`
- Interfaces: `FbxTransform`, `FbxModel`

---

### `packages/assets/src/tiff-strip.ts` - tiff-strip module

**Exports:**
- Functions: `unpackTiffStrip`

---

### `packages/assets/src/fbx-animation.ts` - fbx-animation module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `modelError, ModelBudget` | Import |

**Exports:**
- Classes: `FbxAnimationTable`
- Interfaces: `FbxCurve`, `FbxAnimationTrack`, `FbxAnimationStack`

---

### `packages/assets/src/materialx.ts` - materialx module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-coordinates.js` | `materialXCoordinates` | Import |
| `./materialx-expression.js` | `materialXSampleOperation, MaterialXExpression, MaterialXImage` | Import |
| `./materialx-routing.js` | `materialXChannel, materialXRouting` | Import |
| `./materialx-numeric.js` | `materialXNumeric` | Import |
| `./materialx-vector.js` | `materialXVector` | Import |
| `./materialx-archive.js` | `readMaterialXArchive` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-uri.js` | `resolveAssetUri` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError, visitModelXml` | Import |
| `./materialx-expression.js` | `MaterialXImage` | Re-export (type-only) |

**Exports:**
- Interfaces: `MaterialXSurface`
- Functions: `createMaterialXLoader`
- Re-exports: `MaterialXImage`

---

### `packages/assets/src/vrml-pixels.ts` - vrml-pixels module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget` | Import (type-only) |
| `./vrml-fields.js` | `invalidVrml, vrmlNumbers, VrmlNode` | Import |

**Exports:**
- Interfaces: `VrmlPixelImage`
- Functions: `readVrmlPixelImage`

---

### `packages/assets/src/ktx2-level.ts` - ktx2-level module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./ktx2.js` | `Ktx2Level, Ktx2Supercompression` | Import (type-only) |

**Exports:**
- Functions: `readKtx2Level`

---

### `packages/assets/src/collada-skin-pose.ts` - Normalize the inverse-transpose of the blended linear transform. Its scalar weight normalization cancels.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-draw.js` | `ColladaMeshDraw` | Import (type-only) |
| `./collada-morph.js` | `sampleColladaMorph` | Import |
| `./collada-visual.js` | `ColladaScene, ColladaSceneNode` | Import (type-only) |
| `./collada-skin.js` | `ColladaSkinInstance` | Import (type-only) |
| `./collada-xml.js` | `reject` | Import |
| `./model-matrix.js` | `multiplyModelMatrices` | Import |

**Exports:**
- Functions: `sampleColladaSkin`, `sampleColladaSkinGeometry`

---

### `packages/assets/src/pvr.ts` - pvr module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES` | Import |

**Exports:**
- Interfaces: `PvrMip`, `PvrTexture`
- Functions: `createPvrLoader`

---

### `packages/assets/src/model-package.ts` - model-package module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Classes: `ModelBudget`
- Interfaces: `ModelXmlTag`
- Functions: `modelError`, `modelDecimal`, `decodeModelXml`, `partPath`, `packageReader`, `visitModelXml`

---

### `packages/assets/src/three-mf-implicit.ts` - three-mf-implicit module

**Exports:**
- Interfaces: `ThreeMfFunctionElement`, `ThreeMfImplicitFunction`
- Constants: `implicitNamespace`

---

### `packages/assets/src/collada-material.ts` - collada-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-xml.js` | `children, local, one, numbers, reject, Element` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `ColladaTextureBinding`, `ColladaMaterial`
- Functions: `readColladaMaterials`

---

### `packages/assets/src/materialx-coordinates.ts` - materialx-coordinates module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-expression.js` | `MaterialXExpression` | Import (type-only) |
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Functions: `materialXCoordinates`

---

### `packages/assets/src/loading-lifecycle.ts` - loading-lifecycle module

**Exports:**
- Classes: `AssetLoadingLifecycle`
- Interfaces: `AssetLoadingCallbacks`

---

### `packages/assets/src/tiff.ts` - tiff module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, createTextureLoader, TextureLoaderOptions, TexelDecodeLike` | Import |
| `./tiff-fax.js` | `decodeTiffFax` | Import |
| `./tiff-old-jpeg.js` | `oldTiffJpegBlocks, oldTiffInterchange` | Import |
| `./tiff-thunder.js` | `decodeTiffThunder` | Import |
| `./tiff-jpeg.js` | `decodeTiffJpeg, tiffJpegColorTransform` | Import |
| `./tiff-float.js` | `tiffFloatByte, undoTiffFloatPredictor` | Import |
| `./tiff-strip.js` | `unpackTiffStrip` | Import |

**Exports:**
- Interfaces: `TiffTextureOptions`
- Functions: `createTiffTextureLoader`

---

### `packages/assets/src/pcd.ts` - pcd module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, linearMeshChannel, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `PcdAsset`, `PcdLoaderOptions`
- Functions: `createPcdLoader`

---

### `packages/assets/src/vox-mesh.ts` - vox-mesh module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-loader-support.js` | `linearMeshChannel` | Import |
| `./model-package.js` | `modelError, ModelBudget` | Import |

**Exports:**
- Interfaces: `VoxModel`
- Functions: `defaultVoxPalette`, `voxGrid`, `meshVox`

---

### `packages/assets/src/usdc.ts` - usdc module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-list.js` | `UsdListEdit` | Import (type-only) |
| `./model-package.js` | `ModelBudget` | Import (type-only) |
| `./usdc-reader.js` | `CrateReader, crateError` | Import |
| `./usdc-values.js` | `crateValues, tableItem` | Import |
| `./usda.js` | `UsdLayer, UsdPrim, UsdProperty, UsdValue` | Import (type-only) |

**Exports:**
- Functions: `decodeUsdc`

---

### `packages/assets/src/ldraw.ts` - ldraw module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `LdrawColor`, `LdrawBatch`, `LdrawPart`, `LdrawAsset`, `LdrawOptions`
- Functions: `createLdrawLoader`

---

### `packages/assets/src/capabilities.ts` - This package's §81 capability token (RFC 0002).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./loader-registry.js` | `AssetLoaderRegistry` | Import (type-only) |

**Exports:**
- Constants: `ASSET_LOADERS`

---

### `packages/assets/src/materialx-vector.ts` - materialx-vector module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Functions: `materialXVector`

---

### `packages/assets/src/cube-lut.ts` - cube-lut module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `CubeLut`
- Functions: `createCubeLutLoader`, `parseCubeLut`, `create3dlLutLoader`, `parse3dlLut`, `sampleCubeLut`, `cubeLutTextureSource`

---

### `packages/assets/src/ies.ts` - ies module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `IesProfile`
- Functions: `createIesLoader`

---

### `packages/assets/src/nrrd.ts` - nrrd module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./gzip.js` | `createGzipLoader` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `NrrdVolume`
- Functions: `nrrdWorldPoint`, `nrrdVoxelIndex`, `nrrdVoxelCoordinates`, `nrrdValueRange`, `nrrdSlicePlane`, `sliceNrrd`, `renderNrrdSlice`, `createNrrdLoader`

---

### `packages/assets/src/fbx-skin.ts` - fbx-skin module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Classes: `FbxSkinTable`
- Interfaces: `FbxSkin`

---

### `packages/assets/src/collada-draw.ts` - Type definitions (1 interfaces, 0 type aliases)

**Exports:**
- Interfaces: `ColladaMeshDraw`

---

### `packages/assets/src/kmz.ts` - kmz module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./collada-visual.js` | `ColladaScene` | Import (type-only) |
| `./collada-mesh.js` | `parsePackagedCollada` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, decodeModelXml, modelError, packageReader, partPath, visitModelXml` | Import |

**Exports:**
- Interfaces: `KmzAsset`
- Functions: `createKmzLoader`

---

### `packages/assets/src/ktx2.ts` - Bounded KTX2 container parser (§77, §96; R-30c). Reads the header, level

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Import |

**Exports:**
- Interfaces: `Ktx2Level`, `Ktx2Dfd`, `Ktx2Info`, `Ktx2ParseOptions`
- Types: `Ktx2Supercompression`, `Ktx2BasisCodec`
- Functions: `parseKtx2`
- Constants: `KTX2_IDENTIFIER`, `KTX2_HEADER_BYTES`

---

### `packages/assets/src/amf.ts` - Match r187's unpainted AMF tint (#aaaaff supplied as an sRGB color).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `modelError, ModelBudget, packageReader, visitModelXml` | Import |

**Exports:**
- Interfaces: `AmfMaterial`, `AmfVolume`, `AmfObject`, `AmfAsset`
- Types: `AmfColor`, `AmfLoaderOptions`
- Functions: `createAmfLoader`

---

### `packages/assets/src/ktx2-block.ts` - ktx2-block module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `registerExtendedTextureFormats, textureBlockLayouts, TextureBlockFormat` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./ktx2.js` | `parseKtx2` | Import |
| `./ktx2-level.js` | `readKtx2Level` | Import |
| `./ktx2-image.js` | `Ktx2ImageOptions` | Import (type-only) |

**Exports:**
- Interfaces: `Ktx2BlockOptions`, `Ktx2BlockAsset`
- Functions: `createKtx2BlockLoader`

---

### `packages/assets/src/rgbe-export.ts` - rgbe-export module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./rgbe.js` | `RgbeAsset` | Import (type-only) |

**Exports:**
- Functions: `exportRgbe`

---

### `packages/assets/src/fbx-shape.ts` - fbx-shape module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `modelError, ModelBudget` | Import |

**Exports:**
- Classes: `FbxShapes`
- Interfaces: `FbxShapeTarget`, `FbxMorphChannel`
- Functions: `setFbxMorphWeights`

---

### `packages/assets/src/vtk-data.ts` - vtk-data module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Classes: `VtkBudget`
- Interfaces: `VtkPrimitive`, `VtkAsset`, `VtkCells`, `VtkPiece`
- Functions: `invalidVtk`, `vtkCount`, `vtkFloat`, `vtkSurface`, `vtkPrimitive`

---

### `packages/assets/src/ktx2-export.ts` - ktx2-export module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./ktx2.js` | `KTX2_IDENTIFIER` | Import |

**Exports:**
- Interfaces: `Ktx2Image`
- Functions: `exportKtx2`

---

### `packages/assets/src/collada-xml.ts` - collada-xml module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `Element`
- Functions: `reject`, `integer`, `local`, `children`, `one`, `numbers`

---

### `packages/assets/src/vrml-grid.ts` - vrml-grid module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-fields.js` | `invalidVrml, vrmlNumbers, VrmlNode` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Functions: `vrmlGridFaces`

---

### `packages/assets/src/fbx-binary.ts` - fbx-binary module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./fbx-layers.js` | `fbxLayerFields, FbxLayer` | Import |
| `./fbx-model.js` | `FbxModelTable` | Import |
| `./content-hash.js` | `TextDecodeLike` | Import (type-only) |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Functions: `isBinaryFbx`, `binaryFbxMeshes`

---

### `packages/assets/src/exr-huffman.ts` - EXR assigns low codes to the longest symbols, with ties in symbol order.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Functions: `decodeExrHuffman`, `encodeExrHuffman`

---

### `packages/assets/src/gaussian-splat.ts` - gaussian-splat module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `GaussianSplatAsset`
- Functions: `createSplatLoader`, `writeGaussianCovariance`

---

### `packages/assets/src/vtk-xml.ts` - vtk-xml module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./content-hash.js` | `TextDecodeLike` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel` | Import |
| `./vtk-grid.js` | `vtkGrid` | Import |
| `./vtk-data.js` | `invalidVtk, VtkBudget, vtkCount, vtkFloat, vtkSurface, VtkAsset, VtkPiece` | Import |

**Exports:**
- Functions: `readVtkXmlInput`, `readVtp`

---

### `packages/assets/src/rhino.ts` - rhino3dm 8.35 implements these operations but omits their runtime arguments

**External Dependencies:**
| Package | Import |
|---------|--------|
| `rhino3dm` | `Mesh, PointCloud, RhinoModule, SubD` |

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./rhino-light.js` | `readRhinoLight, RhinoLight` | Import |
| `./rhino-curves.js` | `visitRhinoCurveSegments` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |
| `./rhino-light.js` | `RhinoLight` | Re-export (type-only) |

**Exports:**
- Interfaces: `RhinoPrimitive`, `RhinoObject`, `RhinoAsset`, `RhinoLoaderOptions`
- Functions: `createRhinoLoader`
- Re-exports: `RhinoLight`

---

### `packages/assets/src/fbx-material.ts` - fbx-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-loader-support.js` | `linearMeshChannel` | Import |
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Interfaces: `FbxMaterial`
- Functions: `isFbxMaterialProperty`, `fbxMaterial`

---

### `packages/assets/src/rhino-light.ts` - rhino-light module

**External Dependencies:**
| Package | Import |
|---------|--------|
| `rhino3dm` | `Light, RhinoModule` |

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Types: `RhinoLight`
- Functions: `readRhinoLight`

---

### `packages/assets/src/loaders.ts` - The built-in loaders (§76) — text, JSON, binary, image.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader, FetchResponse` | Import (type-only) |
| `./image-memory.js` | `assertImageDecoderMemory` | Import |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, DEFAULT_MAXIMUM_EXPANSION_RATIO, TextureLoaderOptions` | Import |

**Exports:**
- Classes: `ImageAsset`
- Interfaces: `ImageBitmapLike`, `ImageLoaderOptions`
- Types: `ImageDecodeLike`
- Functions: `createImageLoader`
- Constants: `textLoader`, `jsonLoader`, `binaryLoader`

---

### `packages/assets/src/three-mf-mesh-types.ts` - Type definitions (4 interfaces, 0 type aliases)

**Exports:**
- Interfaces: `ThreeMfRange`, `ThreeMfGeometry`, `ThreeMfMetallicDisplay`, `ThreeMfProperties`

---

### `packages/assets/src/bounded-webp.ts` - Bounded WebP → RGBA8 decoder (§96). Mirrors {@link createBoundedJpegDecoder}:

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-raw-codec.js` | `createBoundedRawDecoder, BoundedRawCodecOptions` | Import |
| `./image-probe.js` | `probeWebp` | Import |
| `./texture.js` | `TexelDecodeLike` | Import (type-only) |
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Re-export |

**Exports:**
- Types: `BoundedWebpDecoderOptions`
- Functions: `createBoundedWebpDecoder`
- Re-exports: `DEFAULT_IMAGE_WORKING_BYTES`

---

### `packages/assets/src/gltf-meshopt.ts` - gltf-meshopt module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Interfaces: `GltfMeshoptDecoder`
- Functions: `isMeshoptExtension`, `meshoptViews`

---

### `packages/assets/src/usd-value.ts` - Type definitions (0 interfaces, 1 type aliases)

**Exports:**
- Types: `UsdValue`

---

### `packages/assets/src/exr-layout.ts` - exr-layout module

**Exports:**
- Interfaces: `ExrPlane`
- Functions: `planeRow`, `exrPlanes`

---

### `packages/assets/src/legacy-texture-surface.ts` - legacy-texture-surface module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./etc1.js` | `writeEtc1Block` | Import |
| `./texture.js` | `DecodedTexels` | Import (type-only) |

**Exports:**
- Interfaces: `LegacySurface`
- Functions: `decodeLegacySurface`

---

### `packages/assets/src/vrml-geometry.ts` - vrml-geometry module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-extrusion.js` | `vrmlExtrusionFaces` | Import |
| `./vrml-grid.js` | `vrmlGridFaces` | Import |
| `./vrml-fields.js` | `vrmlNumbers, vrmlChild, vrmlFlag, invalidVrml, VrmlNode` | Import |
| `./mesh-polygon.js` | `splitMeshPolygon` | Import |
| `./mesh-loader-support.js` | `linearMeshChannel` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `VrmlGeometry`
- Functions: `readVrmlGeometry`

---

### `packages/assets/src/exr-block.ts` - exr-block module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Functions: `rejectExr`, `inflateBlock`, `unfilter`, `decodeRle`

---

### `packages/assets/src/materialx-expression.ts` - materialx-expression module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-numeric.js` | `materialXNumericPorts, MaterialXNumericOperator` | Import |
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Interfaces: `MaterialXImage`
- Types: `MaterialXExpression`
- Functions: `materialXSampleOperation`

---

### `packages/assets/src/materialx-archive.ts` - materialx-archive module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-uri.js` | `isAbsoluteUri` | Import |
| `./model-package.js` | `ModelBudget, modelError, packageReader, partPath` | Import |

**Exports:**
- Functions: `readMaterialXArchive`

---

### `packages/assets/src/tiff-jpeg.ts` - tiff-jpeg module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./image-probe.js` | `probeJpeg` | Import |
| `./texture.js` | `TexelDecodeLike` | Import (type-only) |

**Exports:**
- Functions: `decodeTiffJpeg`, `tiffJpegColorTransform`

---

### `packages/assets/src/vrml-fields.ts` - vrml-fields module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `VrmlNode`
- Functions: `invalidVrml`, `parseVrmlNodes`, `vrmlNumbers`, `vrmlChild`, `vrmlFlag`

---

### `packages/assets/src/mdd.ts` - mdd module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |

**Exports:**
- Interfaces: `MddAsset`, `MddLoaderOptions`
- Functions: `parseMdd`, `createMddLoader`

---

### `packages/assets/src/model-matrix.ts` - model-matrix module

**Exports:**
- Functions: `multiplyModelMatrices`

---

### `packages/assets/src/rgbe.ts` - rgbe module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16, FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |

**Exports:**
- Interfaces: `RgbeAsset`, `RgbeLoaderOptions`, `RgbeLoader`
- Functions: `createRgbeLoader`, `createRgbeLoader`, `createRgbeLoader`, `createRgbeLoader`

---

### `packages/assets/src/exr-deep.ts` - exr-deep module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./exr-block.js` | `decodeRle, inflateBlock, rejectExr, unfilter` | Import |

**Exports:**
- Functions: `readDeepChunk`

---

### `packages/assets/src/index.ts` - `@fourjs/assets` — the asset system (§76–78).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx.js` | `createMaterialXLoader, MaterialXImage, MaterialXSurface` | Re-export |
| `./capabilities.js` | `ASSET_LOADERS` | Re-export |
| `./loading-lifecycle.js` | `AssetLoadingLifecycle, AssetLoadingCallbacks` | Re-export |
| `./loader-registry.js` | `AssetLoaderRegistry` | Re-export |
| `./asset-manager.js` | `AssetManager, DEFAULT_MAXIMUM_BYTES, DEFAULT_TIMEOUT_SECONDS` | Re-export |
| `./content-hash.js` | `CONTENT_HASH_ALGORITHM` | Re-export |
| `./manifest.js` | `loadFromManifest, manifestLoader, manifestUrl, parseAssetManifest` | Re-export |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, DEFAULT_MAXIMUM_EXPANSION_RATIO, TextureAsset, createTextureDecoder, createTextureLoader` | Re-export |
| `./gltf.js` | `GltfAsset, createGltfLoader` | Re-export |
| `./gltf-gaussian-splats.js` | `decodeGltfGaussianSplats` | Re-export |
| `./loaders.js` | `ImageAsset, binaryLoader, createImageLoader, jsonLoader, textLoader` | Re-export |
| `./gzip.js` | `createGzipLoader` | Re-export |
| `./bounded-png.js` | `createBoundedPngDecoder, DEFAULT_IMAGE_WORKING_BYTES` | Re-export |
| `./bounded-jpeg.js` | `createBoundedJpegDecoder` | Re-export |
| `./bounded-webp.js` | `createBoundedWebpDecoder` | Re-export |
| `./bounded-avif.js` | `createBoundedAvifDecoder` | Re-export |
| `./bounded-basis.js` | `BASIS_TARGET_CODES, createBoundedBasisTranscoder` | Re-export |
| `./bounded-draco.js` | `DRACO_COMPONENT_CODES, DRACO_INFO_BYTES, DRACO_MAX_ATTRIBUTES, createBoundedDracoDecoder` | Re-export |
| `./ktx2.js` | `KTX2_HEADER_BYTES, KTX2_IDENTIFIER, parseKtx2` | Re-export |
| `./image-probe.js` | `probeAvif, probeImage, probeJpeg, probePng, probeWebp` | Re-export |
| `./rhino.js` | `createRhinoLoader, RhinoAsset, RhinoLight, RhinoLoaderOptions, RhinoObject, RhinoPrimitive` | Re-export |
| `./pcd.js` | `createPcdLoader, PcdAsset, PcdLoaderOptions` | Re-export |
| `./ies.js` | `createIesLoader, IesProfile` | Re-export |
| `./pdb.js` | `createPdbLoader, PdbAsset, PdbLoaderOptions` | Re-export |
| `./xyz.js` | `createXyzLoader, parseXyz, XyzAsset, XyzLoaderOptions` | Re-export |
| `./image-lut.js` | `createImageLutLoader, parseImageLut, ImageLutSource, ImageLutOptions` | Re-export |
| `./vtk.js` | `createVtkLoader, VtkAsset, VtkPrimitive, VtkLoaderOptions` | Re-export |
| `./draco.js` | `createDracoLoader, DracoFileAsset, DracoFileDecoderModule` | Re-export |
| `./stl.js` | `createStlLoader` | Re-export |
| `./three-mf.js` | `createThreeMfLoader, ThreeMfAsset, ThreeMfGeometry, ThreeMfLoaderOptions, ThreeMfObject, ThreeMfProperties, ThreeMfMetallicDisplay, ThreeMfRange, ThreeMfReference, ThreeMfTexture` | Re-export |
| `./amf.js` | `createAmfLoader, AmfAsset, AmfColor, AmfLoaderOptions, AmfMaterial, AmfObject, AmfVolume` | Re-export |
| `./vox.js` | `createVoxLoader, createVoxVolumeLoader` | Re-export |
| `./mtl.js` | `createMtlLoader, MtlLoaderOptions, MtlMaterial, MtlTexture` | Re-export |
| `./asset-uri.js` | `assetDirectory, resolveAssetUri` | Re-export |
| `./obj.js` | `createObjLoader` | Re-export |
| `./exr.js` | `createExrLoader, exportExr` | Re-export |
| `./ktx2-export.js` | `exportKtx2, Ktx2Image` | Re-export |
| `./ktx2-block.js` | `createKtx2BlockLoader, Ktx2BlockOptions, Ktx2BlockAsset` | Re-export |
| `./ktx2-image.js` | `createKtx2ImageLoader, Ktx2ImageAsset, Ktx2ImageOptions` | Re-export |
| `./rgbe-export.js` | `exportRgbe` | Re-export |
| `./gaussian-splat.js` | `createSplatLoader, GaussianSplatAsset` | Re-export |
| `./spz.js` | `createSpzLoader, SpzAsset, SpzOptions` | Re-export |
| `./pvr.js` | `createPvrLoader, PvrMip, PvrTexture` | Re-export |
| `./ktx1.js` | `createKtx1BlockLoader, Ktx1BlockAsset, createKtx1TextureLoader, Ktx1TextureOptions` | Re-export |
| `./dds.js` | `createDdsBlockLoader, createDdsTextureLoader, DdsTextureOptions` | Re-export |
| `./tiff.js` | `createTiffTextureLoader, TiffTextureOptions` | Re-export |
| `./tga.js` | `createTgaTextureLoader, TgaTextureOptions` | Re-export |
| `./gaussian-splat-ply.js` | `createGaussianSplatPlyLoader, GaussianSplatPlyAsset` | Re-export |
| `./ply.js` | `createPlyLoader` | Re-export |
| `./rgbe.js` | `createRgbeLoader, RgbeAsset, RgbeLoader, RgbeLoaderOptions` | Re-export |
| `./equirectangular.js` | `equirectangularToCube, EquirectangularCubeOptions, LinearCubeSource, LinearPanorama` | Re-export |
| `./cube-lut.js` | `createCubeLutLoader, parseCubeLut, parse3dlLut, create3dlLutLoader, sampleCubeLut, cubeLutTextureSource, CubeLut` | Re-export |
| `./mdd.js` | `createMddLoader, parseMdd, MddAsset, MddLoaderOptions` | Re-export |
| `./bvh.js` | `createBvhLoader, parseBvh, BvhAsset, BvhChannel, BvhJoint` | Re-export |
| `./nrrd.js` | `createNrrdLoader, sliceNrrd, renderNrrdSlice, nrrdSlicePlane, nrrdVoxelIndex, nrrdVoxelCoordinates, nrrdValueRange, nrrdWorldPoint, NrrdVolume` | Re-export |
| `./nrrd-anatomical.js` | `sliceNrrdAnatomical, sliceNrrdDisplay, NrrdAnatomicalPlane` | Re-export |
| `./tds.js` | `createTdsLoader, TdsAsset, TdsMesh, TdsMap, TdsMaterial` | Re-export |
| `./gcode.js` | `createGcodeLoader, GcodeAsset` | Re-export |
| `./md2.js` | `createMd2Loader, Md2Asset` | Re-export |
| `./usd-compose.js` | `composeUsd, UsdComposeOptions` | Re-export |
| `./lwo.js` | `createLwoLoader, LwoAsset, LwoLoaderOptions, LwoLayer, LwoPrimitive` | Re-export |
| `./ldraw.js` | `createLdrawLoader, LdrawAsset, LdrawBatch, LdrawColor, LdrawOptions, LdrawPart` | Re-export |
| `./usd.js` | `createUsdLoader, UsdAsset` | Re-export |
| `./ksplat.js` | `createKsplatLoader, KsplatAsset` | Re-export |
| `./collada-mesh.js` | `createColladaMeshLoader, createColladaSceneLoader, ColladaDocumentLoader, ColladaMeshDraw` | Re-export |
| `./collada-morph.js` | `sampleColladaMorph, ColladaMorph` | Re-export |
| `./collada-skin.js` | `ColladaSkin, ColladaSkinInstance` | Re-export |
| `./collada-skin-pose.js` | `sampleColladaSkin, sampleColladaSkinGeometry` | Re-export |
| `./collada-animation.js` | `sampleColladaTrack, ColladaAnimationTrack, ColladaAnimationClip` | Re-export |
| `./collada-visual.js` | `applyColladaTransformAnimation` | Re-export |
| `./ultra-hdr.js` | `createUltraHdrLoader, UltraHdrImage, UltraHdrFloatImage, UltraHdrLoader, UltraHdrLoaderOptions` | Re-export |
| `./collada-visual.js` | `composeColladaJointMatrix` | Re-export |
| `./fbx.js` | `createFbxLoader, FbxMesh, FbxAsset` | Re-export |
| `./fbx-shape.js` | `setFbxMorphWeights, FbxMorphChannel, FbxShapeTarget` | Re-export |
| `./vrml.js` | `createVrmlLoader, VrmlAsset, VrmlSceneNode, VrmlTransform, VrmlCamera, VrmlWorldInfo, VrmlAppearance` | Re-export |
| `./kmz.js` | `createKmzLoader, KmzAsset` | Re-export |
| `./loader-registry.js` | `RegisteredAssetLoader` | Re-export (type-only) |
| `./asset-manager.js` | `AbortHandle, AbortSignalLike, AssetGraph, AssetGraphLoadOptions, AssetLoadOptions, AssetLoadContext, AssetLoader, AssetManagerOptions, AssetProgressEvent, AssetRequestOptions, AssetWatchLike, AssetWithDependencies, ByteReaderLike, FetchInit, FetchLike, FetchResponse, ReadableBodyLike, ResponseHeadersLike, TimerLike, WorkerLike` | Re-export (type-only) |
| `./content-hash.js` | `DigestLike, TextDecodeLike` | Re-export (type-only) |
| `./manifest.js` | `AssetManifest, AssetManifestEntry, ManifestLoadOptions, ManifestParseOptions` | Re-export (type-only) |
| `./texture.js` | `DecodedTexels, TexelDecodeLike, TexelProbeLike, TextureColorSpace, TextureFilterMode, TextureMinFilterMode, TextureLoaderOptions, TextureWrapMode` | Re-export (type-only) |
| `./gltf.js` | `GltfAnimationRecord, GltfChannelPath, GltfCompressedTexture, GltfTexture, GltfChannelRecord, GltfLoaderOptions, GltfMaterialRecord, GltfTextureTransform, GltfTextureSlot, GltfMeshRecord, GltfLightRecord, GltfNodeRecord, GltfCameraRecord, GltfPrimitiveMode, GltfGaussianSplats, GltfPrimitiveRecord, GltfCustomAttribute, GltfSceneRecord, GltfSkinRecord` | Re-export (type-only) |
| `./gltf-meshopt.js` | `GltfMeshoptDecoder` | Re-export (type-only) |
| `./loaders.js` | `ImageBitmapLike, ImageDecodeLike, ImageLoaderOptions` | Re-export (type-only) |
| `./gzip.js` | `GzipDecodeLike, GzipLoaderOptions, GzipReader` | Re-export (type-only) |
| `./bounded-png.js` | `BoundedPngDecoderOptions` | Re-export (type-only) |
| `./bounded-jpeg.js` | `BoundedJpegDecoderOptions` | Re-export (type-only) |
| `./bounded-webp.js` | `BoundedWebpDecoderOptions` | Re-export (type-only) |
| `./bounded-avif.js` | `BoundedAvifDecoderOptions` | Re-export (type-only) |
| `./bounded-basis.js` | `BasisTextureFormat, BasisTextureSource, BasisTranscodeRequest, BasisTranscoder, BoundedBasisTranscoderOptions` | Re-export (type-only) |
| `./bounded-draco.js` | `BoundedDracoDecoderOptions, DracoAttributeIds, DracoDecoder, DracoStreams` | Re-export (type-only) |
| `./ktx2.js` | `Ktx2BasisCodec, Ktx2Dfd, Ktx2Info, Ktx2Level, Ktx2ParseOptions, Ktx2Supercompression` | Re-export (type-only) |
| `./image-probe.js` | `ImageDimensions` | Re-export (type-only) |
| `./stl.js` | `StlAsset, StlLoaderOptions, StlSolid` | Re-export (type-only) |
| `./three-mf-implicit.js` | `ThreeMfFunctionElement, ThreeMfImplicitFunction` | Re-export (type-only) |
| `./three-mf-lattice.js` | `ThreeMfLattice` | Re-export (type-only) |
| `./three-mf-extension.js` | `ThreeMfExtension, ThreeMfExtensionContext` | Re-export (type-only) |
| `./vox.js` | `VoxAsset, VoxModel, VoxNode, VoxLoaderOptions, VoxVolume` | Re-export (type-only) |
| `./obj.js` | `ObjAsset, ObjLineData, ObjLoaderOptions, ObjPointData, ObjRange` | Re-export (type-only) |
| `./exr.js` | `ExrImage, ExrLoader, ExrLoaderOptions, ExrExportOptions, ExrWindow, ExrCompression` | Re-export (type-only) |
| `./legacy-block-loader.js` | `BlockTextureAsset, BlockTextureFileOptions` | Re-export (type-only) |
| `./ply.js` | `PlyAsset, PlyLoaderOptions, PlyPropertyArray` | Re-export (type-only) |
| `./usd-list.js` | `UsdListEdit` | Re-export (type-only) |
| `./usda.js` | `UsdValue, UsdProperty, UsdPrim, UsdLayer` | Re-export (type-only) |
| `./collada-visual.js` | `ColladaScene, ColladaSceneNode, ColladaGeometryInstance` | Re-export (type-only) |
| `./collada-optics.js` | `ColladaLight, ColladaCamera` | Re-export (type-only) |
| `./collada-material.js` | `ColladaMaterial, ColladaTextureBinding` | Re-export (type-only) |
| `./collada-kinematics.js` | `ColladaJoint, ColladaJointBinding` | Re-export (type-only) |
| `./fbx-texture.js` | `FbxTexture, FbxTextureSlot` | Re-export (type-only) |
| `./fbx-material.js` | `FbxMaterial` | Re-export (type-only) |
| `./fbx-layers.js` | `FbxRenderGeometry` | Re-export (type-only) |
| `./fbx-model.js` | `FbxModel, FbxTransform` | Re-export (type-only) |
| `./vrml-background.js` | `VrmlBackgroundLayer` | Re-export (type-only) |
| `./vrml-pixels.js` | `VrmlPixelImage` | Re-export (type-only) |
| `./vrml-geometry.js` | `VrmlGeometry` | Re-export (type-only) |
| `./vrml-primitive.js` | `VrmlPrimitive` | Re-export (type-only) |
| `./fbx-animation.js` | `FbxCurve, FbxAnimationTrack, FbxAnimationStack` | Re-export (type-only) |
| `./fbx-skin.js` | `FbxSkin` | Re-export (type-only) |
| `./lwo-surface.js` | `LwoSurface, LwoImageMap` | Re-export (type-only) |
| `./materialx-expression.js` | `MaterialXExpression` | Re-export (type-only) |
| `./materialx-numeric.js` | `MaterialXNumericOperator` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `createMaterialXLoader`, `MaterialXImage`, `MaterialXSurface`, `ASSET_LOADERS`, `AssetLoadingLifecycle`, `AssetLoadingCallbacks`, `AssetLoaderRegistry`, `AssetManager`, `DEFAULT_MAXIMUM_BYTES`, `DEFAULT_TIMEOUT_SECONDS`, `CONTENT_HASH_ALGORITHM`, `loadFromManifest`, `manifestLoader`, `manifestUrl`, `parseAssetManifest`, `DEFAULT_MAXIMUM_DECODED_BYTES`, `DEFAULT_MAXIMUM_EXPANSION_RATIO`, `TextureAsset`, `createTextureDecoder`, `createTextureLoader`, `GltfAsset`, `createGltfLoader`, `decodeGltfGaussianSplats`, `ImageAsset`, `binaryLoader`, `createImageLoader`, `jsonLoader`, `textLoader`, `createGzipLoader`, `createBoundedPngDecoder`, `DEFAULT_IMAGE_WORKING_BYTES`, `createBoundedJpegDecoder`, `createBoundedWebpDecoder`, `createBoundedAvifDecoder`, `BASIS_TARGET_CODES`, `createBoundedBasisTranscoder`, `DRACO_COMPONENT_CODES`, `DRACO_INFO_BYTES`, `DRACO_MAX_ATTRIBUTES`, `createBoundedDracoDecoder`, `KTX2_HEADER_BYTES`, `KTX2_IDENTIFIER`, `parseKtx2`, `probeAvif`, `probeImage`, `probeJpeg`, `probePng`, `probeWebp`, `createRhinoLoader`, `RhinoAsset`, `RhinoLight`, `RhinoLoaderOptions`, `RhinoObject`, `RhinoPrimitive`, `createPcdLoader`, `PcdAsset`, `PcdLoaderOptions`, `createIesLoader`, `IesProfile`, `createPdbLoader`, `PdbAsset`, `PdbLoaderOptions`, `createXyzLoader`, `parseXyz`, `XyzAsset`, `XyzLoaderOptions`, `createImageLutLoader`, `parseImageLut`, `ImageLutSource`, `ImageLutOptions`, `createVtkLoader`, `VtkAsset`, `VtkPrimitive`, `VtkLoaderOptions`, `createDracoLoader`, `DracoFileAsset`, `DracoFileDecoderModule`, `createStlLoader`, `createThreeMfLoader`, `ThreeMfAsset`, `ThreeMfGeometry`, `ThreeMfLoaderOptions`, `ThreeMfObject`, `ThreeMfProperties`, `ThreeMfMetallicDisplay`, `ThreeMfRange`, `ThreeMfReference`, `ThreeMfTexture`, `createAmfLoader`, `AmfAsset`, `AmfColor`, `AmfLoaderOptions`, `AmfMaterial`, `AmfObject`, `AmfVolume`, `createVoxLoader`, `createVoxVolumeLoader`, `createMtlLoader`, `MtlLoaderOptions`, `MtlMaterial`, `MtlTexture`, `assetDirectory`, `resolveAssetUri`, `createObjLoader`, `createExrLoader`, `exportExr`, `exportKtx2`, `Ktx2Image`, `createKtx2BlockLoader`, `Ktx2BlockOptions`, `Ktx2BlockAsset`, `createKtx2ImageLoader`, `Ktx2ImageAsset`, `Ktx2ImageOptions`, `exportRgbe`, `createSplatLoader`, `GaussianSplatAsset`, `createSpzLoader`, `SpzAsset`, `SpzOptions`, `createPvrLoader`, `PvrMip`, `PvrTexture`, `createKtx1BlockLoader`, `Ktx1BlockAsset`, `createKtx1TextureLoader`, `Ktx1TextureOptions`, `createDdsBlockLoader`, `createDdsTextureLoader`, `DdsTextureOptions`, `createTiffTextureLoader`, `TiffTextureOptions`, `createTgaTextureLoader`, `TgaTextureOptions`, `createGaussianSplatPlyLoader`, `GaussianSplatPlyAsset`, `createPlyLoader`, `createRgbeLoader`, `RgbeAsset`, `RgbeLoader`, `RgbeLoaderOptions`, `equirectangularToCube`, `EquirectangularCubeOptions`, `LinearCubeSource`, `LinearPanorama`, `createCubeLutLoader`, `parseCubeLut`, `parse3dlLut`, `create3dlLutLoader`, `sampleCubeLut`, `cubeLutTextureSource`, `CubeLut`, `createMddLoader`, `parseMdd`, `MddAsset`, `MddLoaderOptions`, `createBvhLoader`, `parseBvh`, `BvhAsset`, `BvhChannel`, `BvhJoint`, `createNrrdLoader`, `sliceNrrd`, `renderNrrdSlice`, `nrrdSlicePlane`, `nrrdVoxelIndex`, `nrrdVoxelCoordinates`, `nrrdValueRange`, `nrrdWorldPoint`, `NrrdVolume`, `sliceNrrdAnatomical`, `sliceNrrdDisplay`, `NrrdAnatomicalPlane`, `createTdsLoader`, `TdsAsset`, `TdsMesh`, `TdsMap`, `TdsMaterial`, `createGcodeLoader`, `GcodeAsset`, `createMd2Loader`, `Md2Asset`, `composeUsd`, `UsdComposeOptions`, `createLwoLoader`, `LwoAsset`, `LwoLoaderOptions`, `LwoLayer`, `LwoPrimitive`, `createLdrawLoader`, `LdrawAsset`, `LdrawBatch`, `LdrawColor`, `LdrawOptions`, `LdrawPart`, `createUsdLoader`, `UsdAsset`, `createKsplatLoader`, `KsplatAsset`, `createColladaMeshLoader`, `createColladaSceneLoader`, `ColladaDocumentLoader`, `ColladaMeshDraw`, `sampleColladaMorph`, `ColladaMorph`, `ColladaSkin`, `ColladaSkinInstance`, `sampleColladaSkin`, `sampleColladaSkinGeometry`, `sampleColladaTrack`, `ColladaAnimationTrack`, `ColladaAnimationClip`, `applyColladaTransformAnimation`, `createUltraHdrLoader`, `UltraHdrImage`, `UltraHdrFloatImage`, `UltraHdrLoader`, `UltraHdrLoaderOptions`, `composeColladaJointMatrix`, `createFbxLoader`, `FbxMesh`, `FbxAsset`, `setFbxMorphWeights`, `FbxMorphChannel`, `FbxShapeTarget`, `createVrmlLoader`, `VrmlAsset`, `VrmlSceneNode`, `VrmlTransform`, `VrmlCamera`, `VrmlWorldInfo`, `VrmlAppearance`, `createKmzLoader`, `KmzAsset`, `RegisteredAssetLoader`, `AbortHandle`, `AbortSignalLike`, `AssetGraph`, `AssetGraphLoadOptions`, `AssetLoadOptions`, `AssetLoadContext`, `AssetLoader`, `AssetManagerOptions`, `AssetProgressEvent`, `AssetRequestOptions`, `AssetWatchLike`, `AssetWithDependencies`, `ByteReaderLike`, `FetchInit`, `FetchLike`, `FetchResponse`, `ReadableBodyLike`, `ResponseHeadersLike`, `TimerLike`, `WorkerLike`, `DigestLike`, `TextDecodeLike`, `AssetManifest`, `AssetManifestEntry`, `ManifestLoadOptions`, `ManifestParseOptions`, `DecodedTexels`, `TexelDecodeLike`, `TexelProbeLike`, `TextureColorSpace`, `TextureFilterMode`, `TextureMinFilterMode`, `TextureLoaderOptions`, `TextureWrapMode`, `GltfAnimationRecord`, `GltfChannelPath`, `GltfCompressedTexture`, `GltfTexture`, `GltfChannelRecord`, `GltfLoaderOptions`, `GltfMaterialRecord`, `GltfTextureTransform`, `GltfTextureSlot`, `GltfMeshRecord`, `GltfLightRecord`, `GltfNodeRecord`, `GltfCameraRecord`, `GltfPrimitiveMode`, `GltfGaussianSplats`, `GltfPrimitiveRecord`, `GltfCustomAttribute`, `GltfSceneRecord`, `GltfSkinRecord`, `GltfMeshoptDecoder`, `ImageBitmapLike`, `ImageDecodeLike`, `ImageLoaderOptions`, `GzipDecodeLike`, `GzipLoaderOptions`, `GzipReader`, `BoundedPngDecoderOptions`, `BoundedJpegDecoderOptions`, `BoundedWebpDecoderOptions`, `BoundedAvifDecoderOptions`, `BasisTextureFormat`, `BasisTextureSource`, `BasisTranscodeRequest`, `BasisTranscoder`, `BoundedBasisTranscoderOptions`, `BoundedDracoDecoderOptions`, `DracoAttributeIds`, `DracoDecoder`, `DracoStreams`, `Ktx2BasisCodec`, `Ktx2Dfd`, `Ktx2Info`, `Ktx2Level`, `Ktx2ParseOptions`, `Ktx2Supercompression`, `ImageDimensions`, `StlAsset`, `StlLoaderOptions`, `StlSolid`, `ThreeMfFunctionElement`, `ThreeMfImplicitFunction`, `ThreeMfLattice`, `ThreeMfExtension`, `ThreeMfExtensionContext`, `VoxAsset`, `VoxModel`, `VoxNode`, `VoxLoaderOptions`, `VoxVolume`, `ObjAsset`, `ObjLineData`, `ObjLoaderOptions`, `ObjPointData`, `ObjRange`, `ExrImage`, `ExrLoader`, `ExrLoaderOptions`, `ExrExportOptions`, `ExrWindow`, `ExrCompression`, `BlockTextureAsset`, `BlockTextureFileOptions`, `PlyAsset`, `PlyLoaderOptions`, `PlyPropertyArray`, `UsdListEdit`, `UsdValue`, `UsdProperty`, `UsdPrim`, `UsdLayer`, `ColladaScene`, `ColladaSceneNode`, `ColladaGeometryInstance`, `ColladaLight`, `ColladaCamera`, `ColladaMaterial`, `ColladaTextureBinding`, `ColladaJoint`, `ColladaJointBinding`, `FbxTexture`, `FbxTextureSlot`, `FbxMaterial`, `FbxRenderGeometry`, `FbxModel`, `FbxTransform`, `VrmlBackgroundLayer`, `VrmlPixelImage`, `VrmlGeometry`, `VrmlPrimitive`, `FbxCurve`, `FbxAnimationTrack`, `FbxAnimationStack`, `FbxSkin`, `LwoSurface`, `LwoImageMap`, `MaterialXExpression`, `MaterialXNumericOperator`

---

### `packages/assets/src/legacy-block-loader.ts` - legacy-block-loader module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `registerExtendedTextureFormats, TextureBlockFormat` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |

**Exports:**
- Interfaces: `BlockTextureAsset`, `BlockTextureFileOptions`
- Functions: `blockTextureFileLoader`

---

### `packages/assets/src/mtl.ts` - Colour space of the image texels — `"srgb"` for the diffuse and emissive

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `MtlTexture`, `MtlLoaderOptions`, `MtlMaterial`
- Functions: `createMtlLoader`

---

### `packages/assets/src/xyz.ts` - xyz module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./content-hash.js` | `resolveGlobalTextDecoder, TextDecodeLike` | Import |

**Exports:**
- Interfaces: `XyzAsset`, `XyzLoaderOptions`
- Functions: `parseXyz`, `createXyzLoader`

---

### `packages/assets/src/tds.ts` - tds module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, linearMeshChannel, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `TdsMap`, `TdsMaterial`, `TdsMesh`, `TdsAsset`
- Functions: `createTdsLoader`

---

### `packages/assets/src/tga.ts` - tga module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `createTextureLoader, DecodedTexels, TextureLoaderOptions` | Import |

**Exports:**
- Types: `TgaTextureOptions`
- Functions: `createTgaTextureLoader`

---

### `packages/assets/src/stl.ts` - stl module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `StlSolid`, `StlAsset`
- Types: `StlLoaderOptions`
- Functions: `createStlLoader`

---

### `packages/assets/src/ktx2-image.ts` - ktx2-image module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./legacy-texture-surface.js` | `decodeLegacySurface` | Import |
| `./ktx2-level.js` | `readKtx2Level` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./ktx2.js` | `parseKtx2, Ktx2Info` | Import |
| `./ktx2-export.js` | `Ktx2Image` | Import (type-only) |

**Exports:**
- Interfaces: `Ktx2ImageOptions`, `Ktx2ImageAsset`
- Functions: `createKtx2ImageLoader`

---

### `packages/assets/src/vrml-primitive.ts` - vrml-primitive module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-fields.js` | `invalidVrml, vrmlFlag, vrmlNumbers, VrmlNode` | Import |

**Exports:**
- Types: `VrmlPrimitive`
- Functions: `vrmlPrimitive`

---

### `packages/assets/src/bounded-draco.ts` - Bounded Draco mesh decoder (§96; R-30c, the glTF `KHR_draco_mesh_compression`

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Import |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES` | Import |
| `./wasm-memory.js` | `limitWasmMemory` | Import |

**Exports:**
- Interfaces: `BoundedDracoDecoderOptions`, `DracoAttributeIds`, `DracoStreams`
- Types: `DracoDecoder`
- Functions: `createBoundedDracoDecoder`
- Constants: `DRACO_MAX_ATTRIBUTES`, `DRACO_INFO_BYTES`, `DRACO_COMPONENT_CODES`

---

### `packages/assets/src/md2-normals.ts` - md2-normals module

**Exports:**
- Constants: `md2Normals`

---

### `packages/assets/src/vtk.ts` - vtk module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |
| `./vtk-data.js` | `invalidVtk, VtkBudget, vtkCount, vtkFloat, vtkSurface, VtkAsset, VtkPiece` | Import |
| `./vtk-grid.js` | `vtkGrid` | Import |
| `./vtk-xml.js` | `readVtp, readVtkXmlInput` | Import |
| `./vtk-data.js` | `VtkAsset, VtkPrimitive` | Re-export (type-only) |

**Exports:**
- Types: `VtkLoaderOptions`
- Functions: `createVtkLoader`
- Re-exports: `VtkAsset`, `VtkPrimitive`

---

### `packages/assets/src/materialx-numeric.ts` - materialx-numeric module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Types: `MaterialXNumericOperator`
- Functions: `materialXNumericPorts`, `materialXNumeric`

---

### `packages/assets/src/usdc-reader.ts` - Preserve the established number representation wherever it is exact.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Classes: `CrateReader`
- Functions: `crateError`

---

### `packages/assets/src/equirectangular.ts` - equirectangular module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES` | Import |

**Exports:**
- Interfaces: `LinearPanorama`, `LinearCubeSource`, `EquirectangularCubeOptions`
- Functions: `equirectangularToCube`

---

### `packages/assets/src/usdc-values.ts` - usdc-values module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usdc-reader.js` | `CrateReader, crateError` | Import |
| `./usd-list.js` | `applyUsdListEdit, UsdListEdit` | Import |
| `./usda.js` | `UsdValue` | Import (type-only) |

**Exports:**
- Functions: `tableItem`, `crateValues`

---

### `packages/assets/src/fbx-layers.ts` - fbx-layers module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-loader-support.js` | `linearMeshChannel` | Import |
| `./model-package.js` | `modelError, ModelBudget` | Import |

**Exports:**
- Classes: `FbxLayerBuilder`
- Interfaces: `FbxRenderGeometry`, `FbxLayer`
- Functions: `fbxLayerFields`

---

### `packages/assets/src/bounded-jpeg.ts` - Application-pinned `squoosh_jpg_bg.wasm` from `@jsquash/jpeg@1.6.0`.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./image-memory.js` | `registerBoundedImageDecoder` | Import |
| `./image-probe.js` | `probeJpeg` | Import |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, DEFAULT_MAXIMUM_EXPANSION_RATIO, DecodedTexels, TexelDecodeLike` | Import |
| `./wasm-memory.js` | `limitWasmMemory` | Import |
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Import |

**Exports:**
- Interfaces: `BoundedJpegDecoderOptions`
- Functions: `createBoundedJpegDecoder`

---

### `packages/assets/src/bounded-avif.ts` - Bounded AVIF → RGBA8 decoder (§96). Mirrors {@link createBoundedJpegDecoder}:

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-raw-codec.js` | `createBoundedRawDecoder, BoundedRawCodecOptions` | Import |
| `./image-probe.js` | `probeAvif` | Import |
| `./texture.js` | `TexelDecodeLike` | Import (type-only) |
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Re-export |

**Exports:**
- Types: `BoundedAvifDecoderOptions`
- Functions: `createBoundedAvifDecoder`
- Re-exports: `DEFAULT_IMAGE_WORKING_BYTES`

---

### `packages/assets/src/jxl-size.ts` - jxl-size module

**Exports:**
- Functions: `probeJxlSize`

---

### `packages/assets/src/lwo.ts` - lwo module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lwo-reader.js` | `LwoReader` | Import |
| `./lwo-surface.js` | `readLwoSurface, LwoSurface` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `LwoPrimitive`, `LwoLayer`, `LwoAsset`
- Types: `LwoLoaderOptions`
- Functions: `createLwoLoader`

---

### `packages/assets/src/nrrd-anatomical.ts` - nrrd-anatomical module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./nrrd.js` | `nrrdWorldPoint, NrrdVolume` | Import |

**Exports:**
- Types: `NrrdAnatomicalPlane`
- Functions: `sliceNrrdAnatomical`, `sliceNrrdDisplay`

---

### `packages/assets/src/gltf.ts` - The §78 glTF 2.0 loader — the **parse tier** (A-19's last half, 2026-08-29).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, expandDrawIndices, cloneJsonValue, devWarnOnce, isFourError, parseUntrustedJson, Disposable, JsonValue` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-uri.js` | `isAbsoluteUri, resolveAssetUri` | Import |
| `./gltf-meshopt.js` | `isMeshoptExtension, meshoptViews, GltfMeshoptDecoder` | Import |
| `./gaussian-splat.js` | `GaussianSplatAsset` | Import (type-only) |
| `./bounded-draco.js` | `DracoAttributeIds, DracoDecoder, DracoStreams` | Import (type-only) |
| `./image-memory.js` | `assertImageDecoderMemory` | Import |
| `./image-probe.js` | `probeWebp, probeAvif` | Import |
| `./ktx2.js` | `parseKtx2` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, resolveGlobalFetch, AssetLoadContext, AssetLoader, FetchLike, FetchResponse` | Import |
| `./content-hash.js` | `resolveGlobalTextDecoder, TextDecodeLike` | Import |
| `./bounded-basis.js` | `BasisTextureSource, BasisTranscoder` | Import (type-only) |
| `./texture.js` | `createTextureDecoder, TexelDecodeLike, TexelProbeLike, TextureAsset, TextureFilterMode, TextureMinFilterMode, TextureWrapMode` | Import |

**Exports:**
- Classes: `GltfAsset`
- Interfaces: `GltfGaussianSplats`, `GltfCustomAttribute`, `GltfPrimitiveRecord`, `GltfMeshRecord`, `GltfTextureTransform`, `GltfMaterialRecord`, `GltfLightRecord`, `GltfNodeRecord`, `GltfSceneRecord`, `GltfSkinRecord`, `GltfChannelRecord`, `GltfAnimationRecord`, `GltfLoaderOptions`, `ParseContext`
- Types: `GltfCompressedTexture`, `GltfTexture`, `GltfPrimitiveMode`, `GltfChannelPath`, `GltfTextureSlot`, `GltfCameraRecord`
- Functions: `refuse`, `asObject`, `readFloats`, `createGltfLoader`

---

### `packages/assets/src/vrml-extrusion.ts` - vrml-extrusion module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-fields.js` | `invalidVrml, vrmlFlag, vrmlNumbers, VrmlNode` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Functions: `vrmlExtrusionFaces`

---

### `packages/assets/src/bounded-png.ts` - Application-pinned `squoosh_png_bg.wasm` from `@jsquash/png@3.1.1`.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./image-memory.js` | `registerBoundedImageDecoder` | Import |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, DEFAULT_MAXIMUM_EXPANSION_RATIO, DecodedTexels, TexelDecodeLike` | Import |
| `./wasm-memory.js` | `limitWasmMemory` | Import |

**Exports:**
- Interfaces: `BoundedPngDecoderOptions`
- Functions: `createBoundedPngDecoder`
- Constants: `DEFAULT_IMAGE_WORKING_BYTES`

---

### `packages/assets/src/tiff-fax.ts` - CCITT T.4 terminating and makeup codewords, in run-length order.

**Exports:**
- Functions: `decodeTiffFax`

---

### `packages/assets/src/exr-dwa.ts` - exr-dwa module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./exr-block.js` | `inflateBlock, unfilter, decodeRle, rejectExr` | Import |
| `./exr-dwa-dct.js` | `decodeDwaGroup, DwaChannel` | Import |
| `./exr-huffman.js` | `decodeExrHuffman` | Import |
| `./exr-layout.js` | `planeRow, ExrPlane` | Import |

**Exports:**
- Functions: `decodeExrDwa`

---

### `packages/assets/src/gaussian-splat-ply.ts` - gaussian-splat-ply module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./gaussian-splat.js` | `GaussianSplatAsset, writeGaussianCovariance` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings` | Import |
| `./ply.js` | `invalidPly, plyFloat, plyHeader, plyReader, PlyLoaderOptions` | Import |

**Exports:**
- Interfaces: `GaussianSplatPlyAsset`
- Functions: `createGaussianSplatPlyLoader`

---

### `packages/assets/src/collada-morph.ts` - collada-morph module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-draw.js` | `ColladaMeshDraw` | Import (type-only) |
| `./collada-xml.js` | `children, integer, local, one, reject, Element` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `ColladaMorph`
- Functions: `readColladaMorphs`, `sampleColladaMorph`

---

### `packages/assets/src/lwo-reader.ts` - lwo-reader module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `modelError` | Import |

**Exports:**
- Classes: `LwoReader`

---

### `packages/assets/src/obj.ts` - obj module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./mesh-polygon.js` | `splitMeshPolygon` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `ObjRange`, `ObjLineData`, `ObjPointData`, `ObjAsset`
- Types: `ObjLoaderOptions`
- Functions: `createObjLoader`

---

### `packages/assets/src/usda.ts` - usda module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-list.js` | `applyUsdListEdit, UsdListEdit` | Import |
| `./model-package.js` | `ModelBudget, modelError` | Import |
| `./usd-value.js` | `UsdValue` | Import (type-only) |
| `./usd-value.js` | `UsdValue` | Re-export (type-only) |

**Exports:**
- Interfaces: `UsdProperty`, `UsdPrim`, `UsdLayer`
- Functions: `parseUsda`
- Re-exports: `UsdValue`

---

### `packages/assets/src/collada-mesh.ts` - collada-mesh module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./collada-draw.js` | `ColladaMeshDraw` | Import (type-only) |
| `./collada-xml.js` | `Element, reject, integer, local, children, one, numbers` | Import |
| `./collada-visual.js` | `buildVisualScene, ColladaScene` | Import |
| `./mesh-polygon.js` | `splitMeshPolygon` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, decodeModelXml, visitModelXml` | Import |
| `./collada-draw.js` | `ColladaMeshDraw` | Re-export (type-only) |

**Exports:**
- Interfaces: `ColladaDocumentLoader`
- Functions: `createColladaMeshLoader`, `createColladaSceneLoader`, `parsePackagedCollada`
- Re-exports: `ColladaMeshDraw`

---

### `packages/assets/src/exr-dwa-dct.ts` - OpenEXR’s single-precision inverse DCT uses these seven rounded cosine

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16, encodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./exr-block.js` | `rejectExr` | Import |
| `./exr-layout.js` | `planeRow, ExrPlane` | Import |

**Exports:**
- Interfaces: `DwaChannel`
- Functions: `decodeDwaGroup`

---

### `packages/assets/src/tiff-float.ts` - tiff-float module

**Exports:**
- Functions: `tiffFloatByte`, `undoTiffFloatPredictor`

---

### `packages/assets/src/collada-optics.ts` - collada-optics module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-xml.js` | `children, one, numbers, reject, Element` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `ColladaCamera`, `ColladaLight`
- Functions: `readColladaOptics`

---

### `packages/assets/src/tiff-thunder.ts` - tiff-thunder module

**Exports:**
- Functions: `decodeTiffThunder`

---

### `packages/assets/src/exr.ts` - A signed negative header copies literal bytes. Nonnegative headers repeat

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16, encodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./exr-deep.js` | `readDeepChunk` | Import |
| `./exr-dwa.js` | `decodeExrDwa` | Import |
| `./exr-block.js` | `inflateBlock, unfilter, decodeRle, rejectExr` | Import |
| `./exr-layout.js` | `exrPlanes, planeRow, ExrPlane` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./exr-piz.js` | `decodeExrPiz, encodeExrPiz` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |

**Exports:**
- Interfaces: `ExrImage`, `ExrLoaderOptions`, `ExrExportOptions`, `ExrLoader`
- Types: `ExrWindow`, `ExrCompression`
- Functions: `createExrLoader`, `createExrLoader`, `createExrLoader`, `createExrLoader`, `exportExr`

---

### `packages/assets/src/ultra-hdr.ts` - MPF offsets use the TIFF byte-order marker as their origin, not the JPEG SOI.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16, FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./image-probe.js` | `probeJpeg` | Import |
| `./texture.js` | `TexelDecodeLike` | Import (type-only) |

**Exports:**
- Interfaces: `UltraHdrImage`, `UltraHdrFloatImage`, `UltraHdrLoaderOptions`, `UltraHdrLoader`
- Functions: `createUltraHdrLoader`, `createUltraHdrLoader`, `createUltraHdrLoader`, `createUltraHdrLoader`

---

### `packages/assets/src/vrml.ts` - These bindable, interactive and external nodes have no static renderable in r187.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-background.js` | `readVrmlBackground, VrmlBackgroundLayer` | Import |
| `./vrml-pixels.js` | `readVrmlPixelImage, VrmlPixelImage` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./vrml-primitive.js` | `vrmlPrimitive, VrmlPrimitive` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./model-package.js` | `ModelBudget` | Import |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |
| `./vrml-fields.js` | `parseVrmlNodes, vrmlNumbers, vrmlChild, vrmlFlag, invalidVrml, VrmlNode` | Import |
| `./vrml-geometry.js` | `readVrmlGeometry, VrmlGeometry` | Import |

**Exports:**
- Interfaces: `VrmlTransform`, `VrmlAppearance`, `VrmlCamera`, `VrmlWorldInfo`, `VrmlSceneNode`, `VrmlAsset`
- Functions: `createVrmlLoader`

---

### `packages/assets/src/image-memory.ts` - Only decoder implementations that establish the runtime's memory ceiling

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Functions: `registerBoundedImageDecoder`, `assertImageDecoderMemory`

---

### `packages/assets/src/collada-animation.ts` - collada-animation module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-xml.js` | `children, integer, local, one, reject, Element` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `ColladaAnimationTrack`, `ColladaAnimationClip`
- Functions: `readColladaAnimations`, `sampleColladaTrack`

---

### `packages/assets/src/collada-visual.ts` - collada-visual module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-kinematics.js` | `readColladaKinematics` | Import |
| `./collada-skin.js` | `readColladaSkins, ColladaSkin, ColladaSkinInstance` | Import |
| `./collada-material.js` | `readColladaMaterials, ColladaMaterial` | Import |
| `./collada-animation.js` | `readColladaAnimations, sampleColladaTrack, ColladaAnimationClip` | Import |
| `./collada-morph.js` | `readColladaMorphs, ColladaMorph` | Import |
| `./collada-optics.js` | `readColladaOptics, ColladaCamera, ColladaLight` | Import |
| `./collada-draw.js` | `ColladaMeshDraw` | Import (type-only) |
| `./collada-xml.js` | `Element, children, local, integer, numbers, reject` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |
| `./model-matrix.js` | `multiplyModelMatrices` | Import |

**Exports:**
- Interfaces: `ColladaGeometryInstance`, `ColladaSceneNode`, `ColladaScene`
- Functions: `buildVisualScene`, `applyColladaTransformAnimation`, `composeColladaJointMatrix`

---

### `packages/assets/src/usd.ts` - usd module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError, packageReader` | Import |
| `./usdc.js` | `decodeUsdc` | Import |
| `./usda.js` | `parseUsda, UsdLayer` | Import |
| `./content-hash.js` | `TextDecodeLike` | Import (type-only) |

**Exports:**
- Interfaces: `UsdAsset`
- Functions: `parseUsdLayer`, `createUsdLoader`

---

### `packages/assets/src/manifest.ts` - The §79 asset manifest — logical key → URL + content hash.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader, AssetLoadOptions` | Import (type-only) |
| `./asset-manager.js` | `AssetManager` | Import |

**Exports:**
- Interfaces: `AssetManifestEntry`, `ManifestLoadOptions`, `ManifestParseOptions`
- Types: `AssetManifest`
- Functions: `parseAssetManifest`, `loadFromManifest`, `manifestUrl`
- Constants: `manifestLoader`

---

### `packages/assets/src/three-mf-extension.ts` - three-mf-extension module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-mf-mesh-types.js` | `ThreeMfGeometry, ThreeMfProperties` | Import (type-only) |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `ThreeMfExtension`, `ThreeMfExtensionContext`
- Functions: `extendThreeMfMesh`

---

### `packages/assets/src/draco.ts` - draco module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `DracoFileDecoderModule`, `DracoFileAsset`
- Functions: `createDracoLoader`

---

### `packages/assets/src/mesh-loader-support.ts` - mesh-loader-support module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES` | Import |
| `./content-hash.js` | `resolveGlobalTextDecoder, TextDecodeLike` | Import |

**Exports:**
- Interfaces: `MeshLoaderOptions`
- Functions: `meshLoaderSettings`, `linearMeshChannel`

---

### `packages/assets/src/rhino-curves.ts` - rhino-curves module

**External Dependencies:**
| Package | Import |
|---------|--------|
| `rhino3dm` | `Curve, Polyline, RhinoModule` |

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Functions: `visitRhinoCurveSegments`

---

### `packages/assets/src/gltf-gaussian-splats.ts` - gltf-gaussian-splats module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gaussian-splat.js` | `writeGaussianCovariance` | Import |
| `./gltf.js` | `asObject, readFloats, refuse, GltfGaussianSplats, ParseContext` | Import |

**Exports:**
- Functions: `decodeGltfGaussianSplats`

---

### `packages/assets/src/content-hash.ts` - Content hashing (§76's last-but-one capability, §79's manifest half).

**Exports:**
- Types: `DigestLike`, `TextDecodeLike`
- Functions: `resolveGlobalDigest`, `resolveGlobalTextDecoder`
- Constants: `CONTENT_HASH_ALGORITHM`

---

### `packages/assets/src/asset-uri.ts` - asset-uri module

**Exports:**
- Functions: `isAbsoluteUri`, `resolveAssetUri`, `assetDirectory`

---

### `packages/assets/src/jxl-native.ts` - jxl-native module

**Exports:**
- Functions: `nativeJxl`

---

### `packages/assets/src/collada-kinematics.ts` - collada-kinematics module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-xml.js` | `children, local, numbers, one, reject, Element` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `ColladaJoint`, `ColladaJointBinding`
- Functions: `readColladaKinematics`

---

### `packages/assets/src/vtk-grid.ts` - vtk-grid module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-polygon.js` | `splitMeshPolygon` | Import |
| `./vtk-data.js` | `invalidVtk, vtkPrimitive, VtkAsset, VtkPiece, VtkBudget, VtkPrimitive` | Import |

**Exports:**
- Functions: `vtkGrid`

---

### `packages/assets/src/md2.ts` - md2 module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `modelError` | Import |
| `./md2-normals.js` | `md2Normals` | Import |

**Exports:**
- Interfaces: `Md2Asset`
- Functions: `createMd2Loader`

---

### `packages/assets/src/tiff-old-jpeg.ts` - tiff-old-jpeg module

**Exports:**
- Functions: `oldTiffInterchange`, `oldTiffJpegBlocks`

---

### `packages/assets/src/fbx-texture.ts` - fbx-texture module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Classes: `FbxTextureTable`
- Interfaces: `FbxTexture`
- Types: `FbxTextureSlot`

---

### `packages/assets/src/bounded-body.ts` - The subset of a WHATWG `ReadableStream<Uint8Array>` this package reads.

**Exports:**
- Interfaces: `ReadableBodyLike`, `ByteReaderLike`
- Functions: `boundBody`, `collectBody`, `readBoundedBytes`, `concatChunks`

---

### `packages/assets/src/image-probe.ts` - Header probes for encoded raster formats (§96).

**Exports:**
- Interfaces: `ImageDimensions`
- Functions: `probePng`, `probeJpeg`, `probeWebp`, `probeAvif`, `probeImage`

---

### `packages/assets/src/lwo-surface.ts` - lwo-surface module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lwo-reader.js` | `LwoReader` | Import (type-only) |
| `./model-package.js` | `ModelBudget, modelError` | Import |

**Exports:**
- Interfaces: `LwoImageMap`, `LwoSurface`
- Functions: `readLwoSurface`

---

### `packages/assets/src/three-mf.ts` - Each authored ID is uint32. The bounded OPC directory holds at most 4,096 parts.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-mf-implicit.js` | `implicitNamespace, ThreeMfImplicitFunction, ThreeMfFunctionElement` | Import |
| `./three-mf-mesh-types.js` | `ThreeMfGeometry, ThreeMfMetallicDisplay, ThreeMfProperties, ThreeMfRange` | Import (type-only) |
| `./three-mf-extension.js` | `extendThreeMfMesh, ThreeMfExtension` | Import |
| `./three-mf-lattice.js` | `beamLatticeNamespace, ballLatticeNamespace, readLatticeTag, resolveThreeMfLattice, PendingThreeMfLattice, ThreeMfLattice` | Import |
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./model-matrix.js` | `multiplyModelMatrices` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `linearMeshChannel, meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `modelDecimal, modelError, packageReader, partPath, ModelBudget, visitModelXml` | Import |
| `./three-mf-mesh-types.js` | `ThreeMfGeometry, ThreeMfMetallicDisplay, ThreeMfProperties, ThreeMfRange` | Re-export (type-only) |

**Exports:**
- Interfaces: `ThreeMfReference`, `ThreeMfObject`, `ThreeMfTexture`, `ThreeMfAsset`, `ThreeMfLoaderOptions`
- Functions: `createThreeMfLoader`
- Re-exports: `ThreeMfGeometry`, `ThreeMfMetallicDisplay`, `ThreeMfProperties`, `ThreeMfRange`

---

### `packages/assets/src/dds.ts` - dds module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `TextureBlockFormat` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./legacy-block-loader.js` | `blockTextureFileLoader, BlockTextureFileOptions, BlockTextureAsset` | Import |
| `./legacy-texture-surface.js` | `decodeLegacySurface` | Import |
| `./texture.js` | `createTextureLoader, TextureLoaderOptions` | Import |

**Exports:**
- Interfaces: `DdsTextureOptions`
- Functions: `createDdsTextureLoader`, `createDdsBlockLoader`

---

### `packages/assets/src/ksplat.ts` - ksplat module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./gaussian-splat.js` | `writeGaussianCovariance, GaussianSplatAsset` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `KsplatAsset`
- Functions: `createKsplatLoader`

---

### `packages/assets/src/usd-list.ts` - usd-list module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-value.js` | `UsdValue` | Import (type-only) |

**Exports:**
- Interfaces: `UsdListEdit`
- Functions: `applyUsdListEdit`

---

### `packages/assets/src/jxl.ts` - jxl module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `DEFAULT_MAXIMUM_BYTES, AssetLoader` | Import |
| `./texture.js` | `DEFAULT_MAXIMUM_EXPANSION_RATIO` | Import |
| `./image-memory.js` | `assertImageDecoderMemory` | Import |
| `./jxl-native.js` | `nativeJxl` | Import |
| `./jxl-size.js` | `probeJxlSize` | Import |

**Exports:**
- Interfaces: `JxlLoaderOptions`, `JxlTextureSource`
- Functions: `createJxlLoader`

---

### `packages/assets/src/loader-registry.ts` - The §81 asset-format registry — a named map of {@link AssetLoader}s a

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |

**Exports:**
- Classes: `AssetLoaderRegistry`
- Types: `RegisteredAssetLoader`

---

### `packages/assets/src/vrml-background.ts` - vrml-background module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-fields.js` | `invalidVrml, vrmlNumbers, VrmlNode` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `VrmlBackgroundLayer`
- Functions: `readVrmlBackground`

---

### `packages/assets/src/mesh-polygon.ts` - mesh-polygon module

**Exports:**
- Functions: `splitMeshPolygon`

---

### `packages/assets/src/etc1.ts` - etc1 module

**Exports:**
- Functions: `writeEtc1Block`

---

### `packages/assets/src/pdb.ts` - CPK/Jmol element colors, encoded in sRGB.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, linearMeshChannel, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `PdbAsset`, `PdbLoaderOptions`
- Functions: `createPdbLoader`

---

### `packages/assets/src/wasm-memory.ts` - Copies a single-memory Wasm32 codec and caps its declared linear memory.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Functions: `limitWasmMemory`

---

### `packages/assets/src/gcode.ts` - gcode module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |

**Exports:**
- Interfaces: `GcodeAsset`
- Functions: `createGcodeLoader`

---

### `packages/assets/src/image-lut.ts` - image-lut module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./texture.js` | `createTextureLoader, TextureLoaderOptions` | Import |

**Exports:**
- Interfaces: `ImageLutSource`, `ImageLutOptions`
- Functions: `createImageLutLoader`, `parseImageLut`

---

### `packages/assets/src/gzip.ts` - Host gzip decoder. Must validate the complete stream and checksum, rejecting

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader, ByteReaderLike` | Import (type-only) |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, DEFAULT_MAXIMUM_EXPANSION_RATIO` | Import |

**Exports:**
- Interfaces: `GzipReader`, `GzipLoaderOptions`
- Types: `GzipDecodeLike`
- Functions: `createGzipLoader`

---

### `packages/assets/src/fbx.ts` - fbx module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounded-body.js` | `readBoundedBytes` | Import |
| `./fbx-texture.js` | `FbxTexture, FbxTextureSlot` | Import (type-only) |
| `./fbx-shape.js` | `FbxMorphChannel` | Import (type-only) |
| `./fbx-layers.js` | `fbxLayerFields, FbxLayerBuilder, FbxLayer, FbxRenderGeometry` | Import |
| `./fbx-model.js` | `FbxModelTable, FbxModel` | Import |
| `./fbx-binary.js` | `binaryFbxMeshes, isBinaryFbx` | Import |
| `./asset-manager.js` | `AssetLoader` | Import (type-only) |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError` | Import |
| `./mesh-polygon.js` | `splitMeshPolygon` | Import |
| `./fbx-animation.js` | `` | Import (type-only) |
| `./fbx-skin.js` | `` | Import (type-only) |
| `./fbx-material.js` | `` | Import (type-only) |

**Exports:**
- Interfaces: `FbxMesh`, `FbxAsset`
- Functions: `createFbxLoader`

---

### `packages/assets/src/texture.ts` - The texture loader tier (§77's asset half, A-19 — 2026-08-21).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Disposable` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./asset-manager.js` | `AssetLoader, FetchResponse` | Import (type-only) |
| `./image-memory.js` | `assertImageDecoderMemory` | Import |

**Exports:**
- Classes: `TextureAsset`
- Interfaces: `DecodedTexels`, `TextureLoaderOptions`
- Types: `TextureColorSpace`, `TextureFilterMode`, `TextureMinFilterMode`, `TextureWrapMode`, `TexelDecodeLike`, `TexelProbeLike`
- Functions: `createTextureDecoder`, `createTextureLoader`
- Constants: `DEFAULT_MAXIMUM_DECODED_BYTES`, `DEFAULT_MAXIMUM_EXPANSION_RATIO`

---

### `packages/assets/src/bounded-raw-codec.ts` - Raw C-style ABI required of the pinned binary (no JS glue, no imports):

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./image-memory.js` | `registerBoundedImageDecoder` | Import |
| `./image-probe.js` | `ImageDimensions` | Import (type-only) |
| `./texture.js` | `DEFAULT_MAXIMUM_DECODED_BYTES, DEFAULT_MAXIMUM_EXPANSION_RATIO, DecodedTexels, TexelDecodeLike` | Import |
| `./wasm-memory.js` | `limitWasmMemory` | Import |
| `./bounded-png.js` | `DEFAULT_IMAGE_WORKING_BYTES` | Import |

**Exports:**
- Interfaces: `BoundedRawCodecOptions`, `RawCodecSpec`
- Functions: `createBoundedRawDecoder`

---

### `packages/assets/src/three-mf-lattice.ts` - three-mf-lattice module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./model-package.js` | `ModelBudget, modelDecimal, modelError, ModelXmlTag` | Import |

**Exports:**
- Interfaces: `ThreeMfLattice`, `PendingThreeMfLattice`
- Functions: `readLatticeTag`, `resolveThreeMfLattice`
- Constants: `beamLatticeNamespace`, `ballLatticeNamespace`

---

### `packages/assets/src/usd-compose.ts` - Preserve the full operator sequence when already-merged sublayers are themselves

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-list.js` | `applyUsdListEdit, UsdListEdit` | Import |
| `./usd.js` | `parseUsdLayer, UsdAsset` | Import |
| `./usda.js` | `UsdLayer, UsdPrim, UsdProperty, UsdValue` | Import |
| `./mesh-loader-support.js` | `meshLoaderSettings, MeshLoaderOptions` | Import |
| `./model-package.js` | `ModelBudget, modelError, partPath` | Import |

**Exports:**
- Interfaces: `UsdComposeOptions`
- Functions: `composeUsd`

---

### `packages/assets/src/ktx1.ts` - ktx1 module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `textureBlockLayouts, TextureBlockFormat, TextureBlockLayout` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./legacy-block-loader.js` | `blockTextureFileLoader, BlockTextureAsset, BlockTextureFileOptions` | Import |
| `./legacy-texture-surface.js` | `decodeLegacySurface` | Import |
| `./texture.js` | `createTextureLoader, TextureLoaderOptions` | Import |

**Exports:**
- Interfaces: `Ktx1TextureOptions`, `Ktx1BlockAsset`
- Functions: `createKtx1TextureLoader`, `createKtx1BlockLoader`

---

### `packages/assets/src/exr-piz.ts` - Each level transforms adjacent low-pass coefficients along rows, then columns.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./exr-layout.js` | `exrPlanes, planeRow, ExrPlane` | Import |
| `./exr-huffman.js` | `decodeExrHuffman, encodeExrHuffman` | Import |

**Exports:**
- Functions: `decodeExrPiz`, `encodeExrPiz`

---

### `packages/assets/src/collada-skin.ts` - collada-skin module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-morph.js` | `ColladaMorph` | Import (type-only) |
| `./collada-xml.js` | `children, integer, local, one, numbers, reject, Element` | Import |
| `./model-package.js` | `ModelBudget` | Import (type-only) |

**Exports:**
- Interfaces: `ColladaSkin`, `ColladaSkinInstance`
- Functions: `readColladaSkins`

---

<a id="packages-render-dependencies"></a>

## Packages/render Dependencies

### `packages/render/src/ambient-occlusion.ts` - ambient-occlusion module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderExpression, ShaderGraph` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `AmbientOcclusionOptions`
- Functions: `createAmbientOcclusionPass`

---

### `packages/render/src/compute.ts` - §82's `ComputePass`, as the backend-independent descriptor — the Q3

**Exports:**
- Interfaces: `ComputeBuffer`, `ComputeBinding`, `ComputeStorageTexture`, `ComputeTextureBinding`, `ComputePassDescriptor`, `ComputeDispatcher`
- Types: `ComputeBindingAccess`, `ComputeWorkgroups`
- Functions: `supportsCompute`
- Constants: `COMPUTE_ENTRY_POINT`

---

### `packages/render/src/scene-fog.ts` - scene-fog module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Types: `SceneFog`
- Functions: `setSceneFog`, `getSceneFog`, `packViewFog`

---

### `packages/render/src/bloom.ts` - bloom module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph, ShaderExpression` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./convolution.js` | `createConvolutionEffect, createGaussianKernel` | Import |
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `BloomOptions`
- Functions: `createBloomPasses`, `createGaussianBloomPasses`

---

### `packages/render/src/mesh.ts` - `Mesh` (§54) — the renderable that can be skinned (RFC 0003 — gaps PH-10 +

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/geometry` | `CpuMorphing, CpuSkinning, BufferGeometry` |
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Bone, MorphWeights, Skeleton, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-skin-directions.js` | `transformShaderSkinDirections` | Import |
| `./skin-palette.js` | `MAX_TEXTURE_SKINNING_JOINTS` | Import |
| `./renderable.js` | `Renderable, RenderableOptions, SurfaceMaterial` | Import |

**Exports:**
- Classes: `Mesh`
- Functions: `restoreMeshSkeleton`
- Constants: `MAX_SKINNING_JOINTS`

---

### `packages/render/src/subtree-geometry.ts` - subtree-geometry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Vector3, Matrix4` |
| `@fourjs/scene` | `resolveWorldTransforms, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh.js` | `Mesh` | Import |
| `./renderable.js` | `Renderable` | Import |

**Exports:**
- Functions: `posedGeometryForQuery`, `visitSubtreeGeometry`, `visitWorldVertices`

---

### `packages/render/src/read-packed-depth.ts` - read-packed-depth module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Functions: `readPackedDepth`

---

### `packages/render/src/planar-shadow.ts` - planar-shadow module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `StencilState, UnlitMaterial, Material` |
| `@fourjs/math` | `Matrix4, Plane, Vector4` |
| `@fourjs/scene` | `resolveWorldTransform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh.js` | `Mesh` | Import (type-only) |
| `./renderable.js` | `Renderable` | Import |

**Exports:**
- Classes: `PlanarShadow`

---

### `packages/render/src/live-wood-material.ts` - live-wood-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, parseColorRGB, srgbToLinearRGB` |
| `@fourjs/materials` | `createWoodSampler, StandardMaterial, woodPresets, WoodParameters, WoodSpecies` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import |
| `./wood-field-shader.js` | `woodFieldShader` | Import |
| `./wood-shader-registration.js` | `setWoodShaders, woodShaders` | Import |

**Exports:**
- Classes: `LiveWoodMaterial`
- Interfaces: `LiveWoodOptions`
- Functions: `registerLiveWood`

---

### `packages/render/src/cube-camera.ts` - Six 90-degree camera directions and their up vectors in the GL cube layout

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `ALL_LAYERS, Group, PerspectiveCamera, createFullscreenViewport, resolveWorldTransforms, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import |
| `./float16.js` | `encodeFloat16` | Import |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `CubeCamera`
- Interfaces: `CubeCameraOptions`
- Constants: `GL_CUBE_FACE_AIMS`

---

### `packages/render/src/texture-background.ts` - texture-background module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `integerSampleType` |
| `@fourjs/math` | `Matrix4, Matrix3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Functions: `setSceneTextureBackground`, `getSceneTextureBackground`

---

### `packages/render/src/renderer.ts` - The renderer interface (§61) — the seam every backend implements.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/core` | `EventEmitter, FourError` |
| `@fourjs/materials` | `MaterialTexture` |
| `@fourjs/math` | `Rectangle2` |
| `@fourjs/scene` | `Node, PoseBuffer, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./compute.js` | `ComputePassDescriptor` | Import (type-only) |
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./picking.js` | `PickingService` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./statistics.js` | `RenderStatistics` | Import (type-only) |
| `./transient-pool.js` | `RenderTargetPool, TransientTargetPool` | Import |

**Exports:**
- Classes: `NullRenderer`
- Interfaces: `RendererResourceAllocations`, `RendererCapabilities`, `RendererOptions`, `RendererEventMap`, `RenderInterpolation`, `Renderer`, `ResizeRecord`
- Types: `RendererBackend`

---

### `packages/render/src/shadow-map-viewer.ts` - shadow-map-viewer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lights.js` | `SceneLights` | Import (type-only) |
| `./effect-pass.js` | `EffectDestinationRect, EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Classes: `ShadowMapViewer`
- Interfaces: `ShadowMapCapture`

---

### `packages/render/src/image-edge-filter.ts` - image-edge-filter module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Types: `ImageEdgeFilter`
- Functions: `createImageEdgeEffect`, `createHeightNormalEffect`

---

### `packages/render/src/shadow-atlas.ts` - §69's shadow-atlas math (W6.3, 2026-11-04) — cascade fitting, the punctual

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |

**Exports:**
- Interfaces: `ShadowCubeFace`, `ShadowFitCamera`
- Functions: `computeCascadeSplits`, `fitDirectionalCascades`, `spotShadowFov`, `writeSpotShadowMatrix`, `writeCubeFaceShadowMatrix`, `computeAtlasGrid`
- Constants: `MAX_SHADOW_CASCADES`, `MAX_SHADOWED_PUNCTUAL_LIGHTS`, `MAX_SHADOW_TILES`, `SHADOW_ATLAS_MAX_EDGE`, `SHADOW_KIND_SPOT`, `SHADOW_KIND_POINT`, `MAX_SPOT_SHADOW_FOV`, `SHADOW_CUBE_FACES`

---

### `packages/render/src/focus-effects.ts` - focus-effects module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createTiltShiftEffect`, `createFocusEffect`

---

### `packages/render/src/mesh-outline.ts` - mesh-outline module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `HullOutlineMaterial, Material` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh.js` | `Mesh` | Import (type-only) |
| `./renderable.js` | `Renderable` | Import |

**Exports:**
- Classes: `MeshOutline`

---

### `packages/render/src/sample-depth-compare.ts` - Returns a scalar depth comparison for a screen graph effect with sourceDepth enabled.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderComparisonOp, ShaderExpression, ShaderGraphBuilder, ShaderOperand` |

**Exports:**
- Interfaces: `DepthCompareOptions`
- Functions: `sampleDepthCompare`

---

### `packages/render/src/render-list.ts` - Render-list construction (§64) — scene graph in, flat sorted draw list out.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, devWarnOnce` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/materials` | `LitMaterial, Material, NodeMaterial, SpriteMaterial, StandardMaterial, UnlitMaterial` |
| `@fourjs/scene` | `ALL_LAYERS, Group, getGroupRenderOrder, DEFAULT_LAYER_MASK, isLODGroup, assertLayerMask, isLayerMask, layersMatch, LayerMask, LOD, Node, PoseBuffer, Scene, Skeleton, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-draw-sources.js` | `recordShaderDrawSource` | Import |
| `./bounds.js` | `computeWorldBoundingSphereFromBox, BoundingSphere` | Import |
| `./clip.js` | `ClipPlaneAllocator, RenderItemClip` | Import |
| `./particles.js` | `PARTICLE_INSTANCE_FLOATS, isParticleDrawable, particleQuadGeometry` | Import |
| `./renderable.js` | `Renderable` | Import |
| `./world-clip-registry.js` | `clipWorldDraw` | Import |
| `./scissor.js` | `ScissorRect` | Import (type-only) |
| `./sprite.js` | `SpriteFrame` | Import (type-only) |

**Exports:**
- Interfaces: `ShadowCutout`, `UnlitRenderItem`, `SkinnedUnlitRenderItem`, `SkinnedLitRenderItem`, `LitRenderItem`, `StandardRenderItem`, `NodeRenderItem`, `SpriteRenderItem`, `ParticleRenderItem`
- Types: `RenderItemKind`, `RenderItem`
- Functions: `isSpriteItem`, `isUnlitItem`, `isLitItem`, `isStandardItem`, `isParticlesItem`, `isNodeItem`, `isSkinnedUnlitItem`, `isSkinnedLitItem`, `viewLayerMask`, `compareRenderItems`, `groupRenderListByPipeline`, `buildRenderList`, `buildInterpolatedRenderList`

---

### `packages/render/src/raster-limits.ts` - raster-limits module

**Exports:**
- Constants: `DEFAULT_RASTER_MAXIMUM_BYTES`

---

### `packages/render/src/luminosity-high-pass.ts` - luminosity-high-pass module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createLuminosityHighPassEffect`

---

### `packages/render/src/shader-buffer-attribute.ts` - shader-buffer-attribute module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry, InterleavedStream, AttributeSize` |
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder` |

**Exports:**
- Functions: `bindShaderBufferAttribute`

---

### `packages/render/src/texture-computation.ts` - texture-computation module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `analyzeShaderGraph, ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass, GraphEffect, ScreenEffectRenderer, validateEffectRenderPass` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Classes: `TextureComputation`
- Interfaces: `TextureVariable`

---

### `packages/render/src/shader-skin-directions.ts` - shader-skin-directions module

**Exports:**
- Functions: `transformShaderSkinDirections`

---

### `packages/render/src/world-clipping.ts` - Clips a material's mesh primitives against mutable world-space planes.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, CpuSkinning` |
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Plane` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./world-clip-registry.js` | `registerWorldClip, WorldClipDraw` | Import |

**Exports:**
- Classes: `GeometryClipper`
- Interfaces: `MaterialClipping`
- Functions: `enableWorldClipping`, `setMaterialClippingPlanes`
- Constants: `groupClipping`

---

### `packages/render/src/external-texture.ts` - external-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MaterialTexture` |

**Exports:**
- Classes: `ExternalTexture`

---

### `packages/render/src/clustered-lights.ts` - clustered-lights module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Camera, PunctualLight` |
| `@fourjs/scene` | `SpotLight` |

**Exports:**
- Functions: `assignClusteredLights`

---

### `packages/render/src/capabilities.ts` - This package's §81 capability tokens (RFC 0002; declared here since

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./compute-workloads.js` | `ComputeWorkloadRegistry` | Import (type-only) |
| `./render-graph.js` | `RenderGraph` | Import (type-only) |
| `./renderer-registry.js` | `RendererRegistry` | Import (type-only) |

**Exports:**
- Constants: `RENDERER_REGISTRY`, `RENDER_GRAPH`, `COMPUTE_WORKLOADS`

---

### `packages/render/src/afterimage.ts` - afterimage module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `COPY_EFFECT, ScreenEffectRenderer` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetOptions` | Import |

**Exports:**
- Classes: `AfterimagePass`

---

### `packages/render/src/host-texture.ts` - Copies an ImageBitmap (or other width/height image) into restorable RGBA8 storage.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Import |
| `./texture.js` | `Texture, validateTextureSource, TextureSource` | Import |

**Exports:**
- Classes: `ImageBitmapTexture`, `VideoFrameTexture`, `VideoTexture`
- Interfaces: `ImageReadSurface`, `HostTextureOptions`, `VideoTextureSource`

---

### `packages/render/src/atmospheric-sky.ts` - atmospheric-sky module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./atmospheric-clouds.js` | `cloudDefaults, cloudDaylight, sampleAtmosphericCloud, AtmosphericCloudParameters` | Import |
| `./cube-face-ray.js` | `cubeFaceRay` | Import |
| `./float16.js` | `encodeFloat16` | Import |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `AtmosphericSky`
- Interfaces: `AtmosphericSkyParameters`

---

### `packages/render/src/shader-light.ts` - shader-light module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder` |
| `@fourjs/scene` | `resolveWorldTransform, DirectionalLight, PointLight, SpotLight` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-shadow-slots.js` | `watchShaderShadow` | Import |
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./lights.js` | `writeSpotLightProjection` | Import |

**Exports:**
- Classes: `ShaderLightBindings`
- Types: `ShaderBoundLight`, `ShaderLightProperty`

---

### `packages/render/src/gpu-readback.ts` - gpu-readback module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Disposable` |
| `@fourjs/math` | `Rectangle2, ColorSpace` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./raster.js` | `RasterSource` | Import (type-only) |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget, validateColorSpace` | Import |
| `./read-pixels.js` | `supportsReadPixels, validateReadbackRegion` | Import |
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Import |

**Exports:**
- Classes: `GpuReadbackSource`
- Interfaces: `GpuReadbackSourceOptions`
- Functions: `isGpuReadbackSource`

---

### `packages/render/src/renderer-common-host.ts` - The renderer-side host utilities r187 keeps in `src/renderers/common/` —

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter` |
| `@fourjs/math` | `ColorSpace` |
| `@fourjs/scene` | `Scene, SceneMaterial` |
| `@fourjs/materials` | `BlendEquation, BlendFactor` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./scene-background-color.js` | `getSceneBackgroundColor, setSceneBackgroundColor` | Import |

**Exports:**
- Classes: `Color4`, `ChainMap`, `RendererBlendMode`, `InspectorBase`
- Interfaces: `InspectorEventMap`, `RenderStateHost`, `RendererState`, `SceneState`, `RendererAndSceneState`
- Types: `RendererBlendingMode`, `RenderObjectFunction`
- Functions: `saveRendererState`, `resetRendererState`, `restoreRendererState`, `saveSceneState`, `resetSceneState`, `restoreSceneState`, `saveRendererAndSceneState`, `resetRendererAndSceneState`, `restoreRendererAndSceneState`
- Constants: `rendererUtils`

---

### `packages/render/src/shader-render-output.ts` - Applies r187 `RenderOutputNode` tone mapping and output color-space

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `shaderConvertColorSpace, shaderPremultiplyAlpha, shaderUnpremultiplyAlpha, ShaderExpression, ShaderGraphBuilder, ShaderOperand` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-tone-mapping.js` | `shaderToneMapping, ShaderToneMappingOperator` | Import |

**Exports:**
- Interfaces: `ShaderRenderOutputOptions`
- Functions: `shaderRenderOutput`

---

### `packages/render/src/render-target.ts` - `RenderTarget` (§61, §48, §63, §77) — an off-screen surface a frame can be

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/materials` | `MaterialTexture` |
| `@fourjs/math` | `ColorSpace` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target-bytes.js` | `RENDER_TARGET_COLOR_BYTES, renderTargetByteLength` | Import |
| `./resource-memory.js` | `noteRenderTarget, releaseRenderDisposable, trackRenderDisposable` | Import |

**Exports:**
- Classes: `RenderTarget`
- Interfaces: `RenderTargetOptions`, `RenderTargetTexture`
- Types: `RenderTargetFormat`
- Functions: `isRenderTargetTexture`, `validateColorSpace`

---

### `packages/render/src/temporal-antialiasing.ts` - temporal-antialiasing module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `createFullscreenViewport, Camera, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./supersampling.js` | `jitterProjection, jitter32, blendSamples, SampleRenderer` | Import |
| `./spatial-supersampling.js` | `SSAARenderPass` | Import |
| `./effect-pass.js` | `COPY_EFFECT` | Import |
| `./render-target.js` | `RenderTarget` | Import |

**Exports:**
- Classes: `TemporalAntialiasingPass`

---

### `packages/render/src/point-cloud.ts` - point-cloud module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `PointMaterial, ShaderPointMaterial` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./view-list.js` | `ViewRenderListOptions` | Import (type-only) |
| `./render-list.js` | `RenderItem` | Import (type-only) |
| `./renderable.js` | `Renderable, RenderableOptions` | Import |

**Exports:**
- Classes: `PointCloud`

---

### `packages/render/src/radiance-cube.ts` - radiance-cube module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./float16.js` | `encodeFloat16` | Import |
| `./texture.js` | `Texture, TextureMinFilter` | Import |

**Exports:**
- Functions: `createRadianceCube`

---

### `packages/render/src/scene-transition.ts` - scene-transition module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./composite-effects.js` | `createBlendEffect` | Import |
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `SceneTransitionOptions`
- Functions: `createSceneTransitionPass`

---

### `packages/render/src/gaussian-mesh.ts` - gaussian-mesh module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, raycastGaussianSplats` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3, Ray, DepthRange` |
| `@fourjs/scene` | `resolveWorldTransform, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gaussian-color.js` | `gaussianColor` | Import |
| `./mesh.js` | `Mesh` | Import |
| `./texture.js` | `Texture` | Import |
| `./gaussian-source.js` | `GaussianRasterSource` | Import (type-only) |
| `./gaussian-projection.js` | `projectGaussians` | Import |

**Exports:**
- Classes: `GaussianSplatMesh`

---

### `packages/render/src/picking.ts` - Pixel/GPU-id picking — the backend-neutral half (§71; RFC 0005, accepted

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./particles.js` | `isParticleDrawable` | Import |
| `./renderable.js` | `Renderable` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Interfaces: `PickRequest`, `PickResult`, `PickingService`
- Functions: `supportsPicking`, `assertEncodableCandidateCount`, `collectPickCandidates`, `encodePickId`, `decodePickId`
- Constants: `MAX_PICK_CANDIDATES`

---

### `packages/render/src/ies-texture.ts` - ies-texture module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./float16.js` | `encodeFloat16` | Import |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Functions: `createIesTexture`

---

### `packages/render/src/shader-quad-cube.ts` - The two r187 `three/tsl` renderer-common primitives fourJS mirrors natively:

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `NodeMaterial` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `OrthographicCamera, PerspectiveCamera, createFullscreenViewport, resolveWorldTransforms, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderable.js` | `Renderable` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./float16.js` | `encodeFloat16` | Import |
| `./cube-camera.js` | `GL_CUBE_FACE_AIMS` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetFormat` | Import |
| `./texture.js` | `TextureFormat` | Import (type-only) |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `QuadMesh`, `CubeRenderTarget`
- Interfaces: `CubeRenderTargetOptions`, `CubeCaptureOptions`

---

### `packages/render/src/motion-vector-pass.ts` - motion-vector-pass module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |
| `@fourjs/materials` | `NodeMaterial, NodeMaterialBuilder, Material` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `createFullscreenViewport, resolveWorldTransforms, Scene, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./batched-mesh.js` | `BatchedMesh` | Import |
| `./mesh.js` | `Mesh` | Import |
| `./renderable.js` | `Renderable` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Classes: `MotionVectorPass`

---

### `packages/render/src/shader-lighting.ts` - The r187 lighting-node and shadow-node constructor mirror. `lights()` builds

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-light.js` | `ShaderLightBindings, ShaderBoundLight` | Import |

**Exports:**
- Classes: `ShaderLightingNode`, `ShaderAONode`, `ShaderIrradianceNode`, `LightsNode`
- Interfaces: `ShaderLightTerm`, `ShaderReflectedLight`, `ShaderLightingContextValues`, `ShaderDirectLightInput`, `ShaderLightingModel`, `ShaderMaterialLighting`, `ShaderLightingContext`, `ShaderShadowNodeOptions`
- Functions: `lights`, `shaderLightingContext`, `shaderShadowNode`

---

### `packages/render/src/rgb-halftone.ts` - rgb-halftone module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, shaderCoordinateRandom, ShaderGraph, ShaderExpression` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `RgbHalftoneOptions`
- Types: `HalftoneShape`, `HalftoneBlendMode`
- Functions: `createRgbHalftonePasses`

---

### `packages/render/src/photo-color-effects.ts` - photo-color-effects module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createSepiaEffect`, `createColorifyEffect`, `createTechnicolorEffect`

---

### `packages/render/src/supersampling.ts` - Three.js r187 SSAARenderPass, level 5, in sixteenths of a pixel.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Camera` |
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `ScreenEffectRenderer` | Import (type-only) |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Types: `SampleRenderer`
- Functions: `blendSamples`, `jitterProjection`
- Constants: `jitter32`

---

### `packages/render/src/shader-shadow-slots.ts` - shader-shadow-slots module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lights.js` | `SceneLights` | Import (type-only) |

**Exports:**
- Functions: `watchShaderShadow`
- Constants: `recordShaderShadowSlots`

---

### `packages/render/src/resource-warnings.ts` - §83's "disposed resource still in use" development warning (A-4/A-5).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, devWarnOnce` |

**Exports:**
- Types: `DisposedResourceKind`
- Functions: `warnDisposedInUse`

---

### `packages/render/src/particles.ts` - The particle drawing contract (§36, §49, plan P9-3) — one batched render item

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Vector3` |

**Exports:**
- Interfaces: `ParticleDrawable`
- Functions: `isParticleDrawable`, `particleQuadGeometry`
- Constants: `PARTICLE_INSTANCE_FLOATS`, `PARTICLE_WIDE_INSTANCE_FLOATS`, `PARTICLE_POSITION_OFFSET`, `PARTICLE_SIZE_OFFSET`, `PARTICLE_COLOR_OFFSET`, `PARTICLE_ROTATION_OFFSET`, `PARTICLE_SOFTNESS_OFFSET`, `TRAIL_VERTEX_FLOATS`, `TRAIL_POSITION_OFFSET`, `TRAIL_COLOR_OFFSET`

---

### `packages/render/src/compute-workloads.ts` - The §81 compute-workload registry — a named map of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./compute.js` | `ComputePassDescriptor` | Import (type-only) |

**Exports:**
- Classes: `ComputeWorkloadRegistry`
- Types: `ComputeWorkloadFactory`

---

### `packages/render/src/statistics.ts` - Per-frame render counters (§84's `drawCalls`/`triangles`/`instances`) — the

**Exports:**
- Interfaces: `RenderStatistics`, `RenderStatisticsReporter`
- Functions: `createRenderStatistics`, `resetRenderStatistics`, `supportsRenderStatistics`, `countDraw`

---

### `packages/render/src/shader-uniform-group.ts` - shader-uniform-group module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MaterialUniformGroup, NodeMaterial` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./shader-frame.js` | `shaderFrame` | Import |

**Exports:**
- Classes: `ShaderUniformGroup`
- Types: `ShaderUniformFrequency`

---

### `packages/render/src/depth-projection.ts` - depth-projection module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Functions: `projectionUniform`

---

### `packages/render/src/depth-limited-blur.ts` - Optional red-channel window-depth texture sampled in place of the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./depth-projection.js` | `projectionUniform` | Import |
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `DepthLimitedBlurOptions`
- Functions: `createDepthLimitedBlurPass`

---

### `packages/render/src/scalable-obscurance.ts` - Optional red-channel window-depth texture sampled in place of the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, shaderCoordinateRandom, ShaderExpression, ShaderGraph` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass, GraphEffect` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |
| `./poisson-sampling.js` | `sampling` | Import |

**Exports:**
- Interfaces: `ScalableObscuranceOptions`
- Functions: `createScalableObscurancePasses`

---

### `packages/render/src/subtree-hull.ts` - subtree-hull module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `ConvexHull` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./subtree-geometry.js` | `visitSubtreeGeometry, visitWorldVertices` | Import |

**Exports:**
- Functions: `createConvexHullFromObject`

---

### `packages/render/src/glitch-pass.ts` - glitch-pass module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `SeededRandom` |
| `@fourjs/materials` | `ShaderGraphBuilder, shaderCoordinateRandom, ShaderGraph, ShaderExpression` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect, ScreenEffectRenderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `GlitchPass`
- Interfaces: `DigitalGlitchSettings`

---

### `packages/render/src/filmic-tone-shader.ts` - filmic-tone-shader module

**Exports:**
- Functions: `filmicToneShader`
- Constants: `filmicMatrices`

---

### `packages/render/src/subtree-bounds.ts` - subtree-bounds module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box3, Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./subtree-geometry.js` | `visitSubtreeGeometry, visitWorldVertices` | Import |

**Exports:**
- Functions: `expandBoxByObject`, `setBoxFromObject`

---

### `packages/render/src/cube-spherical-harmonics.ts` - Integral of the cube-face solid-angle density from (0,0) to (x,y).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `SphericalHarmonics3, Vector3, srgbToLinear` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./float16.js` | `decodeFloat16, float16Words` | Import |
| `./shadow-atlas.js` | `SHADOW_CUBE_FACES` | Import |
| `./texture.js` | `isNormalizedByteFormat, textureTexelBytes, Texture` | Import |

**Exports:**
- Functions: `projectCubeToSH`

---

### `packages/render/src/shader-frame.ts` - Scoped IDs are negative so they cannot collide with standalone render IDs.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Functions: `shaderFrameNumber`, `advanceShaderFrame`, `withShaderFrame`, `shaderFrame`

---

### `packages/render/src/smaa-lookups.ts` - smaa-lookups module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import |

**Exports:**
- Functions: `createSmaaLookups`

---

### `packages/render/src/pixelated-pass.ts` - pixelated-pass module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, NodeMaterialBuilder, NodeMaterial, ShaderGraph` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `copyCameraProjection, createFullscreenViewport, Scene, Camera, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `ScreenEffectRenderer` | Import (type-only) |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import |

**Exports:**
- Classes: `RenderPixelatedPass`

---

### `packages/render/src/shader-morph-texture.ts` - shader-morph-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `MorphPoseTexture`

---

### `packages/render/src/cube-face-ray.ts` - cube-face-ray module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shadow-atlas.js` | `SHADOW_CUBE_FACES` | Import |

**Exports:**
- Functions: `cubeFaceRay`

---

### `packages/render/src/depth-of-field.ts` - Optional red-channel window-depth texture sampled in place of the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./depth-projection.js` | `projectionUniform` | Import |
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `DepthOfFieldOptions`, `BokehOptions`
- Functions: `createDepthOfFieldPass`, `createBokehPass`

---

### `packages/render/src/effect-pass.ts` - §70's post-processing at the **full-screen effect tier** (R-6, 2026-08-07):

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `SHADER_VALUE_COMPONENTS, analyzeShaderGraph, ShaderGraph` |
| `@fourjs/scene` | `assertLayerMask, layersMatch, LayerMask` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./color-attachments.js` | `validateColorAttachments` | Import |
| `./texture.js` | `Texture` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./render-target.js` | `isRenderTargetTexture` | Import |

**Exports:**
- Interfaces: `CopyEffect`, `FxaaEffect`, `ColorGradeEffect`, `OutputTransformEffect`, `GraphEffect`, `EffectDestinationRect`, `EffectRenderPass`, `ScreenEffectRenderer`
- Types: `ScreenEffect`, `ScreenEffectKind`
- Functions: `writeEffectViewport`, `effectPassInclusionMask`, `effectPassIncludesContent`, `supportsScreenEffects`, `effectColorAttachments`, `effectAttachmentFeedback`, `validateEffectRenderPass`
- Constants: `TONE_MAPPING_OPERATORS`, `OUTPUT_TRANSFORM_EFFECT`, `COLOR_GRADE_DEFAULTS`, `COPY_EFFECT`

---

### `packages/render/src/mip-depth-of-field.ts` - mip-depth-of-field module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Functions: `createMipDepthOfFieldEffect`

---

### `packages/render/src/motion-blur.ts` - motion-blur module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `MotionBlurOptions`
- Functions: `createMotionBlurPass`

---

### `packages/render/src/flake-normal-map.ts` - flake-normal-map module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `createMulberry32` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./host-texture.js` | `ImageBitmapTexture, ImageReadSurface` | Import |

**Exports:**
- Interfaces: `FlakeSurface`
- Functions: `createFlakeNormalMap`

---

### `packages/render/src/voxel-screen.ts` - voxel-screen module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16` |
| `@fourjs/materials` | `ShaderGraphBuilder` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./read-packed-depth.js` | `readPackedDepth` | Import |
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./texture.js` | `Texture` | Import |
| `./voxel-irradiance.js` | `VoxelConeTracer` | Import (type-only) |

**Exports:**
- Interfaces: `VoxelScreenOptions`
- Functions: `gatherVoxelScreen`, `voxelDiffuseEffect`

---

### `packages/render/src/array-texture.ts` - array-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `textureBlockLayouts, TextureBlockFormat` |
| `@fourjs/materials` | `MaterialTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture, TextureSource` | Import |

**Exports:**
- Classes: `ArrayTexture`

---

### `packages/render/src/materialx-gradient-source.ts` - materialx-gradient-source module

**Exports:**
- Functions: `materialXHashSource`, `materialXGradientSource`

---

### `packages/render/src/standard-light-clusters.ts` - standard-light-clusters module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `SpotLight, PunctualLight, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clustered-lights.js` | `assignClusteredLights` | Import |

**Exports:**
- Interfaces: `StandardLightClusterOptions`
- Functions: `packStandardLightClusters`

---

### `packages/render/src/transmission-capture.ts` - transmission-capture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-list.js` | `RenderItem, StandardRenderItem` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetFormat` | Import |

**Exports:**
- Classes: `TransmissionCapture`

---

### `packages/render/src/voxel-irradiance.ts` - voxel-irradiance module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./light-mapper.js` | `IrradianceSampler` | Import (type-only) |

**Exports:**
- Classes: `VoxelConeTracer`
- Interfaces: `VoxelMipLevel`, `VoxelIrradianceVolume`, `VoxelConeOptions`, `VoxelConeSample`

---

### `packages/render/src/optical-bokeh.ts` - optical-bokeh module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, shaderCoordinateRandom, ShaderGraph, ShaderExpression` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./depth-projection.js` | `projectionUniform` | Import |
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `OpticalBokehOptions`
- Functions: `createOpticalBokehPass`, `createOpticalBokehPasses`, `createBokehDepthPass`

---

### `packages/render/src/index.ts` - §81's render-side capability tokens (RFC 0002), declared by the package

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MAX_SHADER_GRAPH_NODES, MAX_SHADER_GRAPH_STORAGE, MAX_SHADER_GRAPH_TEXTURES, SHADER_ATTRIBUTE_TYPES, SHADER_LIGHT_ARRAY_TYPES, SHADER_LIGHT_SLOTS, SHADER_VALUE_COMPONENTS, shaderStorageStride, createShaderComponentArray, isShaderComparison, isShaderIntegerType, analyzeShaderGraph, graphForTangentStream, forEachShaderNodeReference, integerSampleType, resolveShaderSelect` |
| `@fourjs/materials` | `createShaderSourceMap` |
| `@fourjs/scene` | `copyCameraProjection` |
| `@fourjs/core` | `registerExtendedTextureFormats` |
| `@fourjs/materials` | `ShaderAttributeName, ShaderCustomAttribute, ShaderBinaryOp, ShaderComparisonOp, ShaderDomain, ShaderGraph, ShaderGraphAnalysis, ShaderNode, ShaderLightArrayMember, ShaderLightMember, ShaderLightScalarMember, ShaderNodeId, ShaderReflection, ShaderStorageElementType, ShaderStorageReflection, ShaderTextureReflection, ShaderUnaryOp, ShaderIntegerType, ShaderPackedOp, ShaderFloatType, ShaderUniformReflection, ShaderValueType` |
| `@fourjs/materials` | `ShaderStorageBuffer` |
| `@fourjs/materials` | `ShaderSourceLocation, ShaderSourceMap` |
| `@fourjs/materials` | `BlendMode` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-material-properties.js` | `ShaderMaterialProperties, ShaderMaterialMember, ShaderPhysicalTerm, ShaderMaterialDetails` | Re-export |
| `./glitch-pass.js` | `GlitchPass, DigitalGlitchSettings` | Re-export |
| `./morphed-attributes.js` | `computeMorphedAttributes, MorphedAttributes` | Re-export |
| `./batch.js` | `DEFAULT_MAX_BATCH_VERTICES, INSTANCE_FLOATS, RenderBatcher` | Re-export |
| `./texture-atlas.js` | `ATLAS_PADDING, DEFAULT_ATLAS_MAX_PAGES, DEFAULT_ATLAS_PAGE_SIZE, MAX_ATLAS_PAGE_SIZE, TextureAtlas` | Re-export |
| `./gaussian-raster.js` | `rasterizeGaussianSplats` | Re-export |
| `./lensflare.js` | `Lensflare, LensflareElement, createLensflarePasses, LensflareOptions` | Re-export |
| `./shader-camera.js` | `ShaderCameraBindings, ShaderCameraMember` | Re-export |
| `./material-face.js` | `isViewMirrored, materialFace, orderedTransparentFaces, renderItemFace` | Re-export |
| `./shader-update.js` | `scheduleShaderUpdate, ShaderUpdateFrequency, ShaderUpdateTiming` | Re-export |
| `./shader-frame.js` | `shaderFrameNumber, withShaderFrame` | Re-export |
| `./shader-uniform-group.js` | `ShaderUniformGroup, ShaderUniformFrequency` | Re-export |
| `./shader-draw-hooks.js` | `beginShaderDrawUpdates, setShaderDrawHooks, ShaderDrawContext, ShaderDrawHooks` | Re-export |
| `./shader-property-bindings.js` | `createShaderPropertyUpdates, ShaderPropertyBindings, ShaderPropertyValue` | Re-export |
| `./shader-transform.js` | `createShaderTransformReader, ShaderTransformMember` | Re-export |
| `./gaussian-mesh.js` | `GaussianSplatMesh` | Re-export |
| `./bounds.js` | `computeWorldBoundingSphere, computeWorldBoundingSphereFromBox` | Re-export |
| `./capabilities.js` | `COMPUTE_WORKLOADS, RENDERER_REGISTRY, RENDER_GRAPH` | Re-export |
| `./compute-workloads.js` | `ComputeWorkloadRegistry` | Re-export |
| `./clip.js` | `ClipPlaneAllocator, MAX_CLIP_PLANES` | Re-export |
| `./world-clipping.js` | `setMaterialClippingPlanes, MaterialClipping` | Re-export |
| `./ambient-occlusion.js` | `createAmbientOcclusionPass, AmbientOcclusionOptions` | Re-export |
| `./screen-space-reflection.js` | `createScreenSpaceReflectionPass, screenSpaceReflectionSteps, ScreenSpaceReflectionKernel, ScreenSpaceReflectionOptions` | Re-export |
| `./ground-truth-ambient-occlusion.js` | `createGroundTruthAmbientOcclusionPasses, GroundTruthAmbientOcclusionOptions` | Re-export |
| `./hemisphere-ambient-occlusion.js` | `createHemisphereAmbientOcclusionPass, HemisphereAmbientOcclusionOptions` | Re-export |
| `./scalable-obscurance.js` | `createScalableObscurancePasses, ScalableObscuranceOptions` | Re-export |
| `./smaa.js` | `SmaaPass, SmaaOptions` | Re-export |
| `./rgb-halftone.js` | `createRgbHalftonePasses, RgbHalftoneOptions, HalftoneBlendMode, HalftoneShape` | Re-export |
| `./color-lut.js` | `ColorLutEffect, ColorLutSource` | Re-export |
| `./depth-of-field.js` | `createDepthOfFieldPass, createBokehPass, BokehOptions, DepthOfFieldOptions` | Re-export |
| `./depth-limited-blur.js` | `createDepthLimitedBlurPass, DepthLimitedBlurOptions` | Re-export |
| `./sample-depth-compare.js` | `sampleDepthCompare, DepthCompareOptions` | Re-export |
| `./mip-depth-of-field.js` | `createMipDepthOfFieldEffect` | Re-export |
| `./optical-bokeh.js` | `createOpticalBokehPass, createOpticalBokehPasses, createBokehDepthPass, OpticalBokehOptions` | Re-export |
| `./afterimage.js` | `AfterimagePass` | Re-export |
| `./selective-outline.js` | `SelectiveOutlinePass` | Re-export |
| `./scene-optimizer.js` | `SceneOptimizer` | Re-export |
| `./motion-vector-pass.js` | `MotionVectorPass` | Re-export |
| `./pixelated-pass.js` | `RenderPixelatedPass` | Re-export |
| `./temporal-antialiasing.js` | `TemporalAntialiasingPass` | Re-export |
| `./spatial-supersampling.js` | `SSAARenderPass` | Re-export |
| `./motion-blur.js` | `createMotionBlurPass, MotionBlurOptions` | Re-export |
| `./bloom.js` | `createGaussianBloomPasses, createBloomPasses, BloomOptions` | Re-export |
| `./stereo-display.js` | `createAnaglyphPass, createParallaxBarrierPass, AnaglyphOptions, ParallaxBarrierOptions, StereoDisplayInputs` | Re-export |
| `./scissor.js` | `intersectScissor, scissorsEqual` | Re-export |
| `./compute.js` | `COMPUTE_ENTRY_POINT, supportsCompute` | Re-export |
| `./effect-pass.js` | `COLOR_GRADE_DEFAULTS, COPY_EFFECT, OUTPUT_TRANSFORM_EFFECT, TONE_MAPPING_OPERATORS, supportsScreenEffects, validateEffectRenderPass, effectPassInclusionMask, effectPassIncludesContent, effectColorAttachments, effectAttachmentFeedback, writeEffectViewport` | Re-export |
| `./probe-grid-data.js` | `packLightProbeGrids` | Re-export |
| `./lights.js` | `EXTRA_DIRECTIONAL_FLAG, MAX_DIRECTIONAL_LIGHTS, MAX_LIGHT_SLOTS, MAX_PUNCTUAL_LIGHTS, collectSceneLights, collectUnshadowedSceneLights, unionViewLayerMask, createSceneLights, isDirectionalLightSource, isHemisphereLightSource, isPunctualLightSource` | Re-export |
| `./shader-lighting.js` | `LightsNode, ShaderAONode, ShaderIrradianceNode, ShaderLightingNode, lights, shaderLightingContext, shaderShadowNode` | Re-export |
| `./mesh-outline.js` | `MeshOutline` | Re-export |
| `./planar-shadow.js` | `PlanarShadow` | Re-export |
| `./shadow-atlas.js` | `MAX_SHADOWED_PUNCTUAL_LIGHTS, MAX_SHADOW_CASCADES, MAX_SHADOW_TILES, MAX_SPOT_SHADOW_FOV, SHADOW_ATLAS_MAX_EDGE, SHADOW_CUBE_FACES, SHADOW_KIND_POINT, SHADOW_KIND_SPOT, computeAtlasGrid, computeCascadeSplits, fitDirectionalCascades, writeCubeFaceShadowMatrix, writeSpotShadowMatrix` | Re-export |
| `./particles.js` | `PARTICLE_COLOR_OFFSET, PARTICLE_INSTANCE_FLOATS, PARTICLE_POSITION_OFFSET, PARTICLE_ROTATION_OFFSET, PARTICLE_SIZE_OFFSET, PARTICLE_SOFTNESS_OFFSET, PARTICLE_WIDE_INSTANCE_FLOATS, TRAIL_COLOR_OFFSET, TRAIL_POSITION_OFFSET, TRAIL_VERTEX_FLOATS, isParticleDrawable, particleQuadGeometry` | Re-export |
| `./render-list.js` | `buildInterpolatedRenderList, buildRenderList, compareRenderItems, groupRenderListByPipeline, isLitItem, isNodeItem, isParticlesItem, isSkinnedLitItem, isSkinnedUnlitItem, isSpriteItem, isStandardItem, isUnlitItem, viewLayerMask` | Re-export |
| `./render-graph.js` | `RenderGraph` | Re-export |
| `./transient-pool.js` | `RenderTargetPool, planTransientSlots, resolveTransientSpec, transientKeyString` | Re-export |
| `./raster.js` | `CanvasTexture` | Re-export |
| `./read-pixels.js` | `supportsReadPixels, validateReadbackRegion` | Re-export |
| `./picking.js` | `MAX_PICK_CANDIDATES, assertEncodableCandidateCount, collectPickCandidates, decodePickId, encodePickId, supportsPicking` | Re-export |
| `./channel-effects.js` | `createRgbShiftEffect, createBleachBypassEffect` | Re-export |
| `./render-target.js` | `RenderTarget, isRenderTargetTexture` | Re-export |
| `./render-target-bytes.js` | `RENDER_TARGET_COLOR_BYTES, RENDER_TARGET_DEPTH_RENDERBUFFER_BYTES, RENDER_TARGET_DEPTH_STENCIL_BYTES, RENDER_TARGET_DEPTH_TEXTURE_BYTES, RENDER_TARGET_RGBA16F_BYTES, RENDER_TARGET_RGBA32F_BYTES, RENDER_TARGET_RGBA8_BYTES, colorAttachmentBytesPerTexel, depthAttachmentBytesPerTexel, renderTargetByteLength` | Re-export |
| `./renderable.js` | `Renderable` | Re-export |
| `./mesh.js` | `MAX_SKINNING_JOINTS, Mesh, restoreMeshSkeleton` | Re-export |
| `./skin-palette.js` | `MAX_TEXTURE_SKINNING_JOINTS, SKIN_PALETTE_FLOATS_PER_ROW, SKIN_PALETTE_JOINTS_PER_ROW, SKIN_PALETTE_TEXELS_PER_JOINT, SKIN_PALETTE_TEXTURE_FORMAT, SKIN_PALETTE_TEXTURE_WIDTH, skinPaletteRows, stageSkinPalette` | Re-export |
| `./renderer-registry.js` | `AUTO_RENDERER_ORDER, RENDERER_CAPABILITY_NAMES, RendererRegistry, clearRegisteredRenderers, missingCapabilities, registerRenderer, registeredRenderers, resolveRenderer, validateCapabilityDeclaration` | Re-export |
| `./renderer.js` | `NullRenderer` | Re-export |
| `./resource-memory.js` | `liveRenderTargetCount, renderTargetMemoryBytes, liveTextureCount, textureMemoryBytes` | Re-export |
| `./resource-warnings.js` | `warnDisposedInUse` | Re-export |
| `./statistics.js` | `createRenderStatistics, countDraw, resetRenderStatistics, supportsRenderStatistics` | Re-export |
| `./shape.js` | `Arc, Circle, clearRegisteredShapePaints, Ellipse, Line, PathShape, Polygon, Polyline, Rectangle, RegularPolygon, resolveShapePaintSupport, Ring, Sector, setShapePaintSupport, Shape2D, Star` | Re-export |
| `./shape-paint.js` | `registerShapePaints` | Re-export |
| `./sprite.js` | `Sprite, groupSpritesByTexture` | Re-export |
| `./texture.js` | `COMPRESSED_BLOCK_BYTES, COMPRESSED_TEXTURE_FORMATS, Texture, compressedLevelBytes, textureTexelBytes, expandNormalizedTexels, isNormalizedByteFormat` | Re-export |
| `./view-list.js` | `buildViewRenderList, buildUnculledViewRenderList, sortRenderListByDepth` | Re-export |
| `./html-texture.js` | `HTMLTexture, HTMLTextureOptions` | Re-export |
| `./gpu-readback.js` | `GpuReadbackSource, isGpuReadbackSource` | Re-export |
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Re-export |
| `./host-texture.js` | `ImageBitmapTexture, VideoFrameTexture, VideoTexture` | Re-export |
| `./cube-camera.js` | `CubeCamera, GL_CUBE_FACE_AIMS, CubeCameraOptions` | Re-export |
| `./bake-light-probe-grid.js` | `bakeLightProbeGrid, LightProbeBakeOptions` | Re-export |
| `./cube-background.js` | `getCubeBackground, getCubeBackgroundSettings, setCubeBackground, CubeBackgroundOptions, CubeBackground` | Re-export |
| `./environment-light.js` | `getEnvironmentIntensity, getEnvironmentLight, setEnvironmentLight, EnvironmentLight` | Re-export |
| `./cube-spherical-harmonics.js` | `projectCubeToSH` | Re-export |
| `./node-environment.js` | `bindNodeEnvironment, resolveNodeEnvironment, NodeEnvironmentBinding` | Re-export |
| `./prefilter-environment.js` | `createPrefilteredEnvironment` | Re-export |
| `./ies-texture.js` | `createIesTexture` | Re-export |
| `./atmospheric-sky.js` | `AtmosphericSky, AtmosphericSkyParameters` | Re-export |
| `./radiance-cube.js` | `createRadianceCube` | Re-export |
| `./float16.js` | `encodeFloat16, decodeFloat16, float16Words` | Re-export |
| `./scene-fog.js` | `setSceneFog, getSceneFog, packViewFog, SceneFog` | Re-export |
| `./transmission-capture.js` | `TransmissionCapture` | Re-export |
| `./bounds-visibility.js` | `projectVisibilityBounds, VisibilityRegion` | Re-export |
| `./clipping-group.js` | `ClippingGroup` | Re-export |
| `./ies-bank.js` | `IesProfileBank` | Re-export |
| `./color-attachments.js` | `validateColorAttachments, AttachmentShader` | Re-export |
| `./texture-slice.js` | `TextureSliceTarget, textureSliceSize, validateTextureSliceCopy, TextureSlice` | Re-export |
| `./variance-shadows.js` | `setVarianceShadows, VarianceShadowOptions` | Re-export |
| `./batched-mesh.js` | `BatchedMesh, shaderBatchInputs, BatchedMeshOptions, BatchSortMode` | Re-export |
| `./frustum-array.js` | `FrustumArray, FrustumView` | Re-export |
| `./subtree-hull.js` | `createConvexHullFromObject` | Re-export |
| `./subtree-bounds.js` | `setBoxFromObject, expandBoxByObject` | Re-export |
| `./voxel-shadow-maps.js` | `captureVoxelShadowMaps, VoxelShadowVisibility` | Re-export |
| `./shadow-map-viewer.js` | `ShadowMapViewer, ShadowMapCapture` | Re-export |
| `./point-cloud.js` | `PointCloud` | Re-export |
| `./scene-transition.js` | `createSceneTransitionPass, SceneTransitionOptions` | Re-export |
| `./color-adjustments.js` | `createBrightnessContrastEffect, createExposureEffect, createHueSaturationEffect, createColorCorrectionEffect` | Re-export |
| `./photo-color-effects.js` | `createSepiaEffect, createColorifyEffect, createTechnicolorEffect` | Re-export |
| `./triangle-blur.js` | `createTriangleBlurEffect` | Re-export |
| `./contrast-adaptive-sharpen.js` | `createContrastAdaptiveSharpenEffect` | Re-export |
| `./dot-film.js` | `DotScreenPass, FilmPass` | Re-export |
| `./image-edge-filter.js` | `createImageEdgeEffect, createHeightNormalEffect, ImageEdgeFilter` | Re-export |
| `./camera-facing-sprite.js` | `CameraFacingSprite, CameraFacingSpriteOptions` | Re-export |
| `./array-texture.js` | `ArrayTexture` | Re-export |
| `./screen-symmetry.js` | `createVignetteEffect, createMirrorEffect, createKaleidoscopeEffect, MirrorSide` | Re-export |
| `./focus-effects.js` | `createTiltShiftEffect, createFocusEffect` | Re-export |
| `./luminosity-high-pass.js` | `createLuminosityHighPassEffect` | Re-export |
| `./convolution.js` | `createConvolutionEffect, createDirectionalBlurEffect, createGaussianKernel` | Re-export |
| `./shader-background.js` | `ShaderBackgroundBindings, getSceneBackgroundDefaults, setSceneBackgroundDefaults, SceneBackgroundDefaults` | Re-export |
| `./shader-light.js` | `ShaderLightBindings, ShaderBoundLight, ShaderLightProperty` | Re-export |
| `./shader-attribute-references.js` | `setShaderAttributeReferences, resolveShaderAttributeReference, ShaderAttributeReference` | Re-export |
| `./shader-buffer-attribute.js` | `bindShaderBufferAttribute` | Re-export |
| `./shader-vertex-color.js` | `resolveShaderVertexColor` | Re-export |
| `./shader-velocity.js` | `ShaderVelocityBindings` | Re-export |
| `./shader-tone-mapping.js` | `shaderToneMapRgb, shaderToneMapping, shaderToneMappingExposure, updateShaderToneMappingExposure, ShaderToneMappingOperator` | Re-export |
| `./shader-render-output.js` | `shaderRenderOutput, ShaderRenderOutputOptions` | Re-export |
| `./filmic-tone-shader.js` | `filmicToneShader` | Re-export |
| `./external-texture.js` | `ExternalTexture` | Re-export |
| `./poisson-denoise.js` | `createPoissonDenoisePass, PoissonDenoiseOptions` | Re-export |
| `./scene-background-color.js` | `getSceneBackgroundColor, setSceneBackgroundColor` | Re-export |
| `./texture-background.js` | `getSceneTextureBackground, setSceneTextureBackground` | Re-export |
| `./standard-light-clusters.js` | `packStandardLightClusters, StandardLightClusterOptions` | Re-export |
| `./light-mapper.js` | `LightMapper, IrradianceSampler, LightMapperOptions` | Re-export |
| `./clustered-lights.js` | `assignClusteredLights` | Re-export |
| `./clustered-lambert.js` | `ClusteredLambertMaterial, ClusteredLambertOptions` | Re-export |
| `./scalar-volume.js` | `scalarVolumeParameters, ScalarVolume` | Re-export |
| `./composite-effects.js` | `createCopyEffect, createBlendEffect, createTextureOverlayEffect, createDepthVisualizationEffect, DepthVisualizationOptions` | Re-export |
| `./masked-effects.js` | `MaskedEffectSequence, MaskedEffectStep` | Re-export |
| `./shader-render-texture.js` | `ShaderRenderTexture, convertToShaderTexture, ShaderRenderTextureOptions` | Re-export |
| `./multiscale-bloom.js` | `MultiscaleBloomPass` | Re-export |
| `./copy-texture.js` | `copyTextureSource, cloneDataTexture, cloneRenderTarget` | Re-export |
| `./flake-normal-map.js` | `createFlakeNormalMap, FlakeSurface` | Re-export |
| `./texture-computation.js` | `TextureComputation, TextureVariable` | Re-export |
| `./wood-material.js` | `WoodMaterial, WoodMaterialOptions, WoodProjection` | Re-export |
| `./texture-region-copy.js` | `resolveTextureRegionCopy, TextureRegionCopy` | Re-export |
| `./live-wood-material.js` | `LiveWoodMaterial, registerLiveWood, LiveWoodOptions` | Re-export |
| `./ggx-energy.js` | `GGX_ENERGY_WORDS, GGX_DFG_LUT_HALVES, GGX_DFG_LUT_SIZE, ggxDfgLutBytes` | Re-export |
| `./wood-shader-registration.js` | `woodShaders` | Re-export |
| `./framebuffer-copy.js` | `resolveFramebufferCopy, FramebufferCopyRegion` | Re-export |
| `./clear-attachments.js` | `validateAttachmentClear, AttachmentClear` | Re-export |
| `./fog-values.js` | `Fog, FogExp2` | Re-export |
| `./shadow-refresh.js` | `ShadowAtlasRefresh` | Re-export |
| `./shadow-view.js` | `ShadowView` | Re-export |
| `./shader-packing.js` | `shaderIntegerLiteral, shaderPackingExpression` | Re-export |
| `./voxel-irradiance.js` | `VoxelConeTracer, VoxelConeOptions, VoxelConeSample, VoxelIrradianceVolume, VoxelMipLevel` | Re-export |
| `./voxel-screen.js` | `gatherVoxelScreen, voxelDiffuseEffect, VoxelScreenOptions` | Re-export |
| `./shader-morph.js` | `ShaderMorphBindings` | Re-export |
| `./shader-instance.js` | `ShaderInstanceBindings, ShaderInstanceSource` | Re-export |
| `./materialx-noise-source.js` | `materialXNoiseSource, materialXNoiseCall` | Re-export |
| `./pass-node.js` | `PassNode, PassTexture, ToonOutlinePassNode, depthPass, pass, passTexture, toonOutlineMeshes, toonOutlinePass, PassNodeOptions, PassNodeScope, ToonOutlinePassOptions` | Re-export |
| `./shader-reflector.js` | `SHADER_REFLECTOR_FLIP, SHADER_REFLECTOR_PROJECTION, ShaderReflector, shaderReflectorSample, ShaderReflectorOptions, ShaderReflectorOutput, ShaderReflectorRenderer` | Re-export |
| `./shader-quad-cube.js` | `CubeRenderTarget, QuadMesh, CubeCaptureOptions, CubeRenderTargetOptions` | Re-export |
| `./renderer-common-host.js` | `ChainMap, Color4, InspectorBase, RendererBlendMode, rendererUtils, resetRendererAndSceneState, resetRendererState, resetSceneState, restoreRendererAndSceneState, restoreRendererState, restoreSceneState, saveRendererAndSceneState, saveRendererState, saveSceneState, InspectorEventMap, RendererAndSceneState, RendererBlendingMode, RendererState, RenderObjectFunction, RenderStateHost, SceneState` | Re-export |
| `./shader-pmrem-tsl.js` | `PMREM_BLUR_SAMPLES, PMREM_GGX_SAMPLES, PMREM_INTEGRATION_LEVELS, PMREM_INTEGRATION_SIZE, PMREM_LOD_MIN, PMREM_MIN_SIZE, PmremGenerator, createPmremCube, pmremCaptureSize, pmremCubeDirection, pmremLodToRoughness, PmremCube, PmremFromSceneOptions, PmremResult` | Re-export |
| `./batch.js` | `BatchableItem, BatchableMaterial, BatchAtlasStatistics, InstanceableItem, InstancedRun, RenderBatch, RenderBatchOptions` | Re-export (type-only) |
| `./texture-atlas.js` | `AtlasEntry, TextureAtlasOptions, TextureAtlasStatistics` | Re-export (type-only) |
| `./gaussian-source.js` | `GaussianRasterSource` | Re-export (type-only) |
| `./bounds.js` | `BoundingSphere` | Re-export (type-only) |
| `./compute-workloads.js` | `ComputeWorkloadFactory` | Re-export (type-only) |
| `./clip.js` | `ClipScope, RenderItemClip, RenderItemStencil` | Re-export (type-only) |
| `./scissor.js` | `ScissorRect` | Re-export (type-only) |
| `./compute.js` | `ComputeBinding, ComputeBindingAccess, ComputeStorageTexture, ComputeTextureBinding, ComputeBuffer, ComputeDispatcher, ComputePassDescriptor, ComputeWorkgroups` | Re-export (type-only) |
| `./effect-pass.js` | `ColorGradeEffect, CopyEffect, FxaaEffect, EffectDestinationRect, EffectRenderPass, GraphEffect, OutputTransformEffect, ScreenEffect, ScreenEffectKind, ScreenEffectRenderer` | Re-export (type-only) |
| `./lights.js` | `AmbientLightSource, DirectionalLightSource, PunctualShadowSource, DirectionalShadowSource, HemisphereLightSource, PointLightSource, PunctualLightSource, PunctualLightSourceBase, SceneLights, SpotLightSource` | Re-export (type-only) |
| `./shader-lighting.js` | `ShaderDirectLightInput, ShaderLightingContext, ShaderLightingContextValues, ShaderLightingModel, ShaderLightTerm, ShaderMaterialLighting, ShaderReflectedLight, ShaderShadowNodeOptions` | Re-export (type-only) |
| `./shadow-atlas.js` | `ShadowCubeFace, ShadowFitCamera` | Re-export (type-only) |
| `./particles.js` | `ParticleDrawable` | Re-export (type-only) |
| `./render-list.js` | `LitRenderItem, NodeRenderItem, ParticleRenderItem, RenderItem, RenderItemKind, ShadowCutout, SkinnedLitRenderItem, SkinnedUnlitRenderItem, SpriteRenderItem, StandardRenderItem, UnlitRenderItem` | Re-export (type-only) |
| `./render-graph.js` | `AddPassOptions, CustomRenderPass, RenderGraphEvents, RenderGraphIssue, RenderGraphIssueCode, RenderGraphIssueSeverity, RenderGraphPass, RenderPass, RenderPassContext, SceneRenderPass` | Re-export (type-only) |
| `./render-graph.js` | `TransientPlan` | Re-export (type-only) |
| `./transient-pool.js` | `PassUsageRecord, TransientRequest, TransientSlot, TransientTargetKey, TransientTargetPool, TransientTargetSpec, TransientTargetUsage, UsageTransition` | Re-export (type-only) |
| `./raster.js` | `CanvasTextureOptions, RasterOrigin, RasterSource` | Re-export (type-only) |
| `./read-pixels.js` | `PixelReader` | Re-export (type-only) |
| `./picking.js` | `PickRequest, PickResult, PickingService` | Re-export (type-only) |
| `./render-target.js` | `RenderTargetFormat, RenderTargetOptions, RenderTargetTexture` | Re-export (type-only) |
| `./renderable.js` | `RenderableOptions, SurfaceMaterial` | Re-export (type-only) |
| `./renderer-registry.js` | `RendererCapabilityDeclaration, RendererCapabilityName, RendererCapabilityShortfall, RendererFallbackReason, RendererFallbackReport, RendererRegistration, RendererResolveOptions, RendererSelection` | Re-export (type-only) |
| `./renderer.js` | `RenderInterpolation, Renderer, RendererBackend, RendererCapabilities, RendererResourceAllocations, RendererEventMap, RendererOptions, ResizeRecord` | Re-export (type-only) |
| `./resource-warnings.js` | `DisposedResourceKind` | Re-export (type-only) |
| `./statistics.js` | `RenderStatistics, RenderStatisticsReporter` | Re-export (type-only) |
| `./shape.js` | `ArcOptions, CircleOptions, EllipseOptions, ConicGradientPaint, GradientStop, LinearGradientPaint, LineOptions, ObjectPaint, Paint, PathShapeOptions, PatternPaint, PolygonOptions, PolylineOptions, RadialGradientPaint, RectangleOptions, RegularPolygonOptions, RingOptions, SectorOptions, ResolvedConicGradientPaint, ResolvedGradientStop, ResolvedLinearGradientPaint, ResolvedObjectPaint, ResolvedPaint, ResolvedPatternPaint, ResolvedRadialGradientPaint, ResolvedShapeFill, ResolvedSolidPaint, ResolvedStrokeStyle, Shape2DOptions, ShapeFill, ShapePaintPlan, ShapePaintSupport, SolidPaint, StarOptions, StrokeStyle` | Re-export (type-only) |
| `./sprite.js` | `SpriteFrame, SpriteOptions, SpriteTextureCarrier, SpriteTextureRun` | Re-export (type-only) |
| `./texture.js` | `TextureDimension, TextureFilter, TextureMapRole, TextureMinFilter, TextureSource, Float32TextureSource, TextureWrap` | Re-export (type-only) |
| `./texture.js` | `TextureFormat` | Re-export (type-only) |
| `./view-list.js` | `ViewRenderListOptions` | Re-export (type-only) |
| `./html-texture-readback.js` | `HtmlReadbackContext` | Re-export (type-only) |
| `./gpu-readback.js` | `GpuReadbackSourceOptions` | Re-export (type-only) |
| `./host-texture.js` | `ImageReadSurface, HostTextureOptions, VideoTextureSource` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `ShaderMaterialProperties`, `ShaderMaterialMember`, `ShaderPhysicalTerm`, `ShaderMaterialDetails`, `GlitchPass`, `DigitalGlitchSettings`, `computeMorphedAttributes`, `MorphedAttributes`, `DEFAULT_MAX_BATCH_VERTICES`, `INSTANCE_FLOATS`, `RenderBatcher`, `ATLAS_PADDING`, `DEFAULT_ATLAS_MAX_PAGES`, `DEFAULT_ATLAS_PAGE_SIZE`, `MAX_ATLAS_PAGE_SIZE`, `TextureAtlas`, `rasterizeGaussianSplats`, `Lensflare`, `LensflareElement`, `createLensflarePasses`, `LensflareOptions`, `ShaderCameraBindings`, `ShaderCameraMember`, `isViewMirrored`, `materialFace`, `orderedTransparentFaces`, `renderItemFace`, `scheduleShaderUpdate`, `ShaderUpdateFrequency`, `ShaderUpdateTiming`, `shaderFrameNumber`, `withShaderFrame`, `ShaderUniformGroup`, `ShaderUniformFrequency`, `beginShaderDrawUpdates`, `setShaderDrawHooks`, `ShaderDrawContext`, `ShaderDrawHooks`, `createShaderPropertyUpdates`, `ShaderPropertyBindings`, `ShaderPropertyValue`, `createShaderTransformReader`, `ShaderTransformMember`, `GaussianSplatMesh`, `computeWorldBoundingSphere`, `computeWorldBoundingSphereFromBox`, `COMPUTE_WORKLOADS`, `RENDERER_REGISTRY`, `RENDER_GRAPH`, `ComputeWorkloadRegistry`, `ClipPlaneAllocator`, `MAX_CLIP_PLANES`, `setMaterialClippingPlanes`, `MaterialClipping`, `createAmbientOcclusionPass`, `AmbientOcclusionOptions`, `createScreenSpaceReflectionPass`, `screenSpaceReflectionSteps`, `ScreenSpaceReflectionKernel`, `ScreenSpaceReflectionOptions`, `createGroundTruthAmbientOcclusionPasses`, `GroundTruthAmbientOcclusionOptions`, `createHemisphereAmbientOcclusionPass`, `HemisphereAmbientOcclusionOptions`, `createScalableObscurancePasses`, `ScalableObscuranceOptions`, `SmaaPass`, `SmaaOptions`, `createRgbHalftonePasses`, `RgbHalftoneOptions`, `HalftoneBlendMode`, `HalftoneShape`, `ColorLutEffect`, `ColorLutSource`, `createDepthOfFieldPass`, `createBokehPass`, `BokehOptions`, `DepthOfFieldOptions`, `createDepthLimitedBlurPass`, `DepthLimitedBlurOptions`, `sampleDepthCompare`, `DepthCompareOptions`, `createMipDepthOfFieldEffect`, `createOpticalBokehPass`, `createOpticalBokehPasses`, `createBokehDepthPass`, `OpticalBokehOptions`, `AfterimagePass`, `SelectiveOutlinePass`, `SceneOptimizer`, `MotionVectorPass`, `RenderPixelatedPass`, `TemporalAntialiasingPass`, `SSAARenderPass`, `createMotionBlurPass`, `MotionBlurOptions`, `createGaussianBloomPasses`, `createBloomPasses`, `BloomOptions`, `createAnaglyphPass`, `createParallaxBarrierPass`, `AnaglyphOptions`, `ParallaxBarrierOptions`, `StereoDisplayInputs`, `intersectScissor`, `scissorsEqual`, `COMPUTE_ENTRY_POINT`, `supportsCompute`, `COLOR_GRADE_DEFAULTS`, `COPY_EFFECT`, `OUTPUT_TRANSFORM_EFFECT`, `TONE_MAPPING_OPERATORS`, `supportsScreenEffects`, `validateEffectRenderPass`, `effectPassInclusionMask`, `effectPassIncludesContent`, `effectColorAttachments`, `effectAttachmentFeedback`, `writeEffectViewport`, `packLightProbeGrids`, `EXTRA_DIRECTIONAL_FLAG`, `MAX_DIRECTIONAL_LIGHTS`, `MAX_LIGHT_SLOTS`, `MAX_PUNCTUAL_LIGHTS`, `collectSceneLights`, `collectUnshadowedSceneLights`, `unionViewLayerMask`, `createSceneLights`, `isDirectionalLightSource`, `isHemisphereLightSource`, `isPunctualLightSource`, `LightsNode`, `ShaderAONode`, `ShaderIrradianceNode`, `ShaderLightingNode`, `lights`, `shaderLightingContext`, `shaderShadowNode`, `MeshOutline`, `PlanarShadow`, `MAX_SHADOWED_PUNCTUAL_LIGHTS`, `MAX_SHADOW_CASCADES`, `MAX_SHADOW_TILES`, `MAX_SPOT_SHADOW_FOV`, `SHADOW_ATLAS_MAX_EDGE`, `SHADOW_CUBE_FACES`, `SHADOW_KIND_POINT`, `SHADOW_KIND_SPOT`, `computeAtlasGrid`, `computeCascadeSplits`, `fitDirectionalCascades`, `writeCubeFaceShadowMatrix`, `writeSpotShadowMatrix`, `PARTICLE_COLOR_OFFSET`, `PARTICLE_INSTANCE_FLOATS`, `PARTICLE_POSITION_OFFSET`, `PARTICLE_ROTATION_OFFSET`, `PARTICLE_SIZE_OFFSET`, `PARTICLE_SOFTNESS_OFFSET`, `PARTICLE_WIDE_INSTANCE_FLOATS`, `TRAIL_COLOR_OFFSET`, `TRAIL_POSITION_OFFSET`, `TRAIL_VERTEX_FLOATS`, `isParticleDrawable`, `particleQuadGeometry`, `buildInterpolatedRenderList`, `buildRenderList`, `compareRenderItems`, `groupRenderListByPipeline`, `isLitItem`, `isNodeItem`, `isParticlesItem`, `isSkinnedLitItem`, `isSkinnedUnlitItem`, `isSpriteItem`, `isStandardItem`, `isUnlitItem`, `viewLayerMask`, `MAX_SHADER_GRAPH_NODES`, `MAX_SHADER_GRAPH_STORAGE`, `MAX_SHADER_GRAPH_TEXTURES`, `SHADER_ATTRIBUTE_TYPES`, `SHADER_LIGHT_ARRAY_TYPES`, `SHADER_LIGHT_SLOTS`, `SHADER_VALUE_COMPONENTS`, `shaderStorageStride`, `createShaderComponentArray`, `isShaderComparison`, `isShaderIntegerType`, `analyzeShaderGraph`, `graphForTangentStream`, `forEachShaderNodeReference`, `integerSampleType`, `resolveShaderSelect`, `RenderGraph`, `RenderTargetPool`, `planTransientSlots`, `resolveTransientSpec`, `transientKeyString`, `CanvasTexture`, `supportsReadPixels`, `validateReadbackRegion`, `MAX_PICK_CANDIDATES`, `assertEncodableCandidateCount`, `collectPickCandidates`, `decodePickId`, `encodePickId`, `supportsPicking`, `createRgbShiftEffect`, `createBleachBypassEffect`, `RenderTarget`, `isRenderTargetTexture`, `RENDER_TARGET_COLOR_BYTES`, `RENDER_TARGET_DEPTH_RENDERBUFFER_BYTES`, `RENDER_TARGET_DEPTH_STENCIL_BYTES`, `RENDER_TARGET_DEPTH_TEXTURE_BYTES`, `RENDER_TARGET_RGBA16F_BYTES`, `RENDER_TARGET_RGBA32F_BYTES`, `RENDER_TARGET_RGBA8_BYTES`, `colorAttachmentBytesPerTexel`, `depthAttachmentBytesPerTexel`, `renderTargetByteLength`, `Renderable`, `MAX_SKINNING_JOINTS`, `Mesh`, `restoreMeshSkeleton`, `MAX_TEXTURE_SKINNING_JOINTS`, `SKIN_PALETTE_FLOATS_PER_ROW`, `SKIN_PALETTE_JOINTS_PER_ROW`, `SKIN_PALETTE_TEXELS_PER_JOINT`, `SKIN_PALETTE_TEXTURE_FORMAT`, `SKIN_PALETTE_TEXTURE_WIDTH`, `skinPaletteRows`, `stageSkinPalette`, `AUTO_RENDERER_ORDER`, `RENDERER_CAPABILITY_NAMES`, `RendererRegistry`, `clearRegisteredRenderers`, `missingCapabilities`, `registerRenderer`, `registeredRenderers`, `resolveRenderer`, `validateCapabilityDeclaration`, `NullRenderer`, `liveRenderTargetCount`, `renderTargetMemoryBytes`, `liveTextureCount`, `textureMemoryBytes`, `warnDisposedInUse`, `createRenderStatistics`, `countDraw`, `resetRenderStatistics`, `supportsRenderStatistics`, `Arc`, `Circle`, `clearRegisteredShapePaints`, `Ellipse`, `Line`, `PathShape`, `Polygon`, `Polyline`, `Rectangle`, `RegularPolygon`, `resolveShapePaintSupport`, `Ring`, `Sector`, `setShapePaintSupport`, `Shape2D`, `Star`, `registerShapePaints`, `Sprite`, `groupSpritesByTexture`, `COMPRESSED_BLOCK_BYTES`, `COMPRESSED_TEXTURE_FORMATS`, `Texture`, `compressedLevelBytes`, `textureTexelBytes`, `expandNormalizedTexels`, `isNormalizedByteFormat`, `buildViewRenderList`, `buildUnculledViewRenderList`, `sortRenderListByDepth`, `HTMLTexture`, `HTMLTextureOptions`, `GpuReadbackSource`, `isGpuReadbackSource`, `DEFAULT_RASTER_MAXIMUM_BYTES`, `createShaderSourceMap`, `ImageBitmapTexture`, `VideoFrameTexture`, `VideoTexture`, `copyCameraProjection`, `CubeCamera`, `GL_CUBE_FACE_AIMS`, `CubeCameraOptions`, `bakeLightProbeGrid`, `LightProbeBakeOptions`, `getCubeBackground`, `getCubeBackgroundSettings`, `setCubeBackground`, `CubeBackgroundOptions`, `CubeBackground`, `getEnvironmentIntensity`, `getEnvironmentLight`, `setEnvironmentLight`, `EnvironmentLight`, `projectCubeToSH`, `bindNodeEnvironment`, `resolveNodeEnvironment`, `NodeEnvironmentBinding`, `createPrefilteredEnvironment`, `createIesTexture`, `AtmosphericSky`, `AtmosphericSkyParameters`, `createRadianceCube`, `encodeFloat16`, `decodeFloat16`, `float16Words`, `setSceneFog`, `getSceneFog`, `packViewFog`, `SceneFog`, `TransmissionCapture`, `projectVisibilityBounds`, `VisibilityRegion`, `ClippingGroup`, `IesProfileBank`, `validateColorAttachments`, `AttachmentShader`, `TextureSliceTarget`, `textureSliceSize`, `validateTextureSliceCopy`, `TextureSlice`, `setVarianceShadows`, `VarianceShadowOptions`, `BatchedMesh`, `shaderBatchInputs`, `BatchedMeshOptions`, `BatchSortMode`, `FrustumArray`, `FrustumView`, `createConvexHullFromObject`, `setBoxFromObject`, `expandBoxByObject`, `captureVoxelShadowMaps`, `VoxelShadowVisibility`, `ShadowMapViewer`, `ShadowMapCapture`, `PointCloud`, `createSceneTransitionPass`, `SceneTransitionOptions`, `createBrightnessContrastEffect`, `createExposureEffect`, `createHueSaturationEffect`, `createColorCorrectionEffect`, `createSepiaEffect`, `createColorifyEffect`, `createTechnicolorEffect`, `createTriangleBlurEffect`, `createContrastAdaptiveSharpenEffect`, `DotScreenPass`, `FilmPass`, `createImageEdgeEffect`, `createHeightNormalEffect`, `ImageEdgeFilter`, `registerExtendedTextureFormats`, `CameraFacingSprite`, `CameraFacingSpriteOptions`, `ArrayTexture`, `createVignetteEffect`, `createMirrorEffect`, `createKaleidoscopeEffect`, `MirrorSide`, `createTiltShiftEffect`, `createFocusEffect`, `createLuminosityHighPassEffect`, `createConvolutionEffect`, `createDirectionalBlurEffect`, `createGaussianKernel`, `ShaderBackgroundBindings`, `getSceneBackgroundDefaults`, `setSceneBackgroundDefaults`, `SceneBackgroundDefaults`, `ShaderLightBindings`, `ShaderBoundLight`, `ShaderLightProperty`, `setShaderAttributeReferences`, `resolveShaderAttributeReference`, `ShaderAttributeReference`, `bindShaderBufferAttribute`, `resolveShaderVertexColor`, `ShaderVelocityBindings`, `shaderToneMapRgb`, `shaderToneMapping`, `shaderToneMappingExposure`, `updateShaderToneMappingExposure`, `ShaderToneMappingOperator`, `shaderRenderOutput`, `ShaderRenderOutputOptions`, `filmicToneShader`, `ExternalTexture`, `createPoissonDenoisePass`, `PoissonDenoiseOptions`, `getSceneBackgroundColor`, `setSceneBackgroundColor`, `getSceneTextureBackground`, `setSceneTextureBackground`, `packStandardLightClusters`, `StandardLightClusterOptions`, `LightMapper`, `IrradianceSampler`, `LightMapperOptions`, `assignClusteredLights`, `ClusteredLambertMaterial`, `ClusteredLambertOptions`, `scalarVolumeParameters`, `ScalarVolume`, `createCopyEffect`, `createBlendEffect`, `createTextureOverlayEffect`, `createDepthVisualizationEffect`, `DepthVisualizationOptions`, `MaskedEffectSequence`, `MaskedEffectStep`, `ShaderRenderTexture`, `convertToShaderTexture`, `ShaderRenderTextureOptions`, `MultiscaleBloomPass`, `copyTextureSource`, `cloneDataTexture`, `cloneRenderTarget`, `createFlakeNormalMap`, `FlakeSurface`, `TextureComputation`, `TextureVariable`, `WoodMaterial`, `WoodMaterialOptions`, `WoodProjection`, `resolveTextureRegionCopy`, `TextureRegionCopy`, `LiveWoodMaterial`, `registerLiveWood`, `LiveWoodOptions`, `GGX_ENERGY_WORDS`, `GGX_DFG_LUT_HALVES`, `GGX_DFG_LUT_SIZE`, `ggxDfgLutBytes`, `woodShaders`, `resolveFramebufferCopy`, `FramebufferCopyRegion`, `validateAttachmentClear`, `AttachmentClear`, `Fog`, `FogExp2`, `ShadowAtlasRefresh`, `ShadowView`, `shaderIntegerLiteral`, `shaderPackingExpression`, `VoxelConeTracer`, `VoxelConeOptions`, `VoxelConeSample`, `VoxelIrradianceVolume`, `VoxelMipLevel`, `gatherVoxelScreen`, `voxelDiffuseEffect`, `VoxelScreenOptions`, `ShaderMorphBindings`, `ShaderInstanceBindings`, `ShaderInstanceSource`, `materialXNoiseSource`, `materialXNoiseCall`, `PassNode`, `PassTexture`, `ToonOutlinePassNode`, `depthPass`, `pass`, `passTexture`, `toonOutlineMeshes`, `toonOutlinePass`, `PassNodeOptions`, `PassNodeScope`, `ToonOutlinePassOptions`, `SHADER_REFLECTOR_FLIP`, `SHADER_REFLECTOR_PROJECTION`, `ShaderReflector`, `shaderReflectorSample`, `ShaderReflectorOptions`, `ShaderReflectorOutput`, `ShaderReflectorRenderer`, `CubeRenderTarget`, `QuadMesh`, `CubeCaptureOptions`, `CubeRenderTargetOptions`, `ChainMap`, `Color4`, `InspectorBase`, `RendererBlendMode`, `rendererUtils`, `resetRendererAndSceneState`, `resetRendererState`, `resetSceneState`, `restoreRendererAndSceneState`, `restoreRendererState`, `restoreSceneState`, `saveRendererAndSceneState`, `saveRendererState`, `saveSceneState`, `InspectorEventMap`, `RendererAndSceneState`, `RendererBlendingMode`, `RendererState`, `RenderObjectFunction`, `RenderStateHost`, `SceneState`, `PMREM_BLUR_SAMPLES`, `PMREM_GGX_SAMPLES`, `PMREM_INTEGRATION_LEVELS`, `PMREM_INTEGRATION_SIZE`, `PMREM_LOD_MIN`, `PMREM_MIN_SIZE`, `PmremGenerator`, `createPmremCube`, `pmremCaptureSize`, `pmremCubeDirection`, `pmremLodToRoughness`, `PmremCube`, `PmremFromSceneOptions`, `PmremResult`, `BatchableItem`, `BatchableMaterial`, `BatchAtlasStatistics`, `InstanceableItem`, `InstancedRun`, `RenderBatch`, `RenderBatchOptions`, `AtlasEntry`, `TextureAtlasOptions`, `TextureAtlasStatistics`, `GaussianRasterSource`, `BoundingSphere`, `ComputeWorkloadFactory`, `ClipScope`, `RenderItemClip`, `RenderItemStencil`, `ScissorRect`, `ComputeBinding`, `ComputeBindingAccess`, `ComputeStorageTexture`, `ComputeTextureBinding`, `ComputeBuffer`, `ComputeDispatcher`, `ComputePassDescriptor`, `ComputeWorkgroups`, `ColorGradeEffect`, `CopyEffect`, `FxaaEffect`, `EffectDestinationRect`, `EffectRenderPass`, `GraphEffect`, `OutputTransformEffect`, `ScreenEffect`, `ScreenEffectKind`, `ScreenEffectRenderer`, `AmbientLightSource`, `DirectionalLightSource`, `PunctualShadowSource`, `DirectionalShadowSource`, `HemisphereLightSource`, `PointLightSource`, `PunctualLightSource`, `PunctualLightSourceBase`, `SceneLights`, `SpotLightSource`, `ShaderDirectLightInput`, `ShaderLightingContext`, `ShaderLightingContextValues`, `ShaderLightingModel`, `ShaderLightTerm`, `ShaderMaterialLighting`, `ShaderReflectedLight`, `ShaderShadowNodeOptions`, `ShadowCubeFace`, `ShadowFitCamera`, `ParticleDrawable`, `LitRenderItem`, `NodeRenderItem`, `ParticleRenderItem`, `RenderItem`, `RenderItemKind`, `ShadowCutout`, `SkinnedLitRenderItem`, `SkinnedUnlitRenderItem`, `SpriteRenderItem`, `StandardRenderItem`, `UnlitRenderItem`, `ShaderAttributeName`, `ShaderCustomAttribute`, `ShaderBinaryOp`, `ShaderComparisonOp`, `ShaderDomain`, `ShaderGraph`, `ShaderGraphAnalysis`, `ShaderNode`, `ShaderLightArrayMember`, `ShaderLightMember`, `ShaderLightScalarMember`, `ShaderNodeId`, `ShaderReflection`, `ShaderStorageElementType`, `ShaderStorageReflection`, `ShaderTextureReflection`, `ShaderUnaryOp`, `ShaderIntegerType`, `ShaderPackedOp`, `ShaderFloatType`, `ShaderUniformReflection`, `ShaderValueType`, `ShaderStorageBuffer`, `AddPassOptions`, `CustomRenderPass`, `RenderGraphEvents`, `RenderGraphIssue`, `RenderGraphIssueCode`, `RenderGraphIssueSeverity`, `RenderGraphPass`, `RenderPass`, `RenderPassContext`, `SceneRenderPass`, `TransientPlan`, `PassUsageRecord`, `TransientRequest`, `TransientSlot`, `TransientTargetKey`, `TransientTargetPool`, `TransientTargetSpec`, `TransientTargetUsage`, `UsageTransition`, `CanvasTextureOptions`, `RasterOrigin`, `RasterSource`, `PixelReader`, `PickRequest`, `PickResult`, `PickingService`, `RenderTargetFormat`, `RenderTargetOptions`, `RenderTargetTexture`, `RenderableOptions`, `SurfaceMaterial`, `RendererCapabilityDeclaration`, `RendererCapabilityName`, `RendererCapabilityShortfall`, `RendererFallbackReason`, `RendererFallbackReport`, `RendererRegistration`, `RendererResolveOptions`, `RendererSelection`, `RenderInterpolation`, `Renderer`, `RendererBackend`, `RendererCapabilities`, `RendererResourceAllocations`, `RendererEventMap`, `RendererOptions`, `ResizeRecord`, `DisposedResourceKind`, `RenderStatistics`, `RenderStatisticsReporter`, `ArcOptions`, `CircleOptions`, `EllipseOptions`, `ConicGradientPaint`, `GradientStop`, `LinearGradientPaint`, `LineOptions`, `ObjectPaint`, `Paint`, `PathShapeOptions`, `PatternPaint`, `PolygonOptions`, `PolylineOptions`, `RadialGradientPaint`, `RectangleOptions`, `RegularPolygonOptions`, `RingOptions`, `SectorOptions`, `ResolvedConicGradientPaint`, `ResolvedGradientStop`, `ResolvedLinearGradientPaint`, `ResolvedObjectPaint`, `ResolvedPaint`, `ResolvedPatternPaint`, `ResolvedRadialGradientPaint`, `ResolvedShapeFill`, `ResolvedSolidPaint`, `ResolvedStrokeStyle`, `Shape2DOptions`, `ShapeFill`, `ShapePaintPlan`, `ShapePaintSupport`, `SolidPaint`, `StarOptions`, `StrokeStyle`, `SpriteFrame`, `SpriteOptions`, `SpriteTextureCarrier`, `SpriteTextureRun`, `TextureDimension`, `TextureFilter`, `TextureMapRole`, `TextureMinFilter`, `TextureSource`, `Float32TextureSource`, `TextureWrap`, `TextureFormat`, `ViewRenderListOptions`, `HtmlReadbackContext`, `GpuReadbackSourceOptions`, `ShaderSourceLocation`, `ShaderSourceMap`, `ImageReadSurface`, `HostTextureOptions`, `VideoTextureSource`, `BlendMode`

---

### `packages/render/src/wood-field-shader.ts` - Each lattice sample uses the same uint32 lookup3 finalizer and gradient selection

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-gradient-source.js` | `materialXHashSource, materialXGradientSource` | Import |

**Exports:**
- Functions: `woodFieldShader`

---

### `packages/render/src/frustum-array.ts` - frustum-array module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Frustum, Matrix4, Vector3, DepthRange` |
| `@fourjs/scene` | `copyCameraProjection, resolveWorldTransform, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./subtree-geometry.js` | `posedGeometryForQuery` | Import |
| `./bounds.js` | `computeWorldBoundingSphere` | Import |
| `./renderable.js` | `Renderable` | Import (type-only) |
| `./sprite.js` | `Sprite` | Import (type-only) |

**Exports:**
- Classes: `FrustumArray`
- Interfaces: `FrustumView`

---

### `packages/render/src/wood-material.ts` - wood-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `linearToSrgb, Matrix4, ColorRGB` |
| `@fourjs/materials` | `StandardMaterial, createWoodSampler, WoodParameters, WoodSpecies` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `WoodMaterial`
- Interfaces: `WoodMaterialOptions`
- Types: `WoodProjection`

---

### `packages/render/src/clear-attachments.ts` - clear-attachments module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `AttachmentClear`
- Functions: `validateAttachmentClear`

---

### `packages/render/src/fog-values.ts` - fog-values module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `packRgbHex, unpackRgbHex, parseColorRGB, srgbToLinearRGB, ColorRGB` |

**Exports:**
- Classes: `Fog`, `FogExp2`

---

### `packages/render/src/shape.ts` - §50's native 2D shape system — the node tier (R-23, 2026-08-09).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/geometry` | `BufferGeometry, DEFAULT_FLATTEN_TOLERANCE, expandStroke, Path, triangulatePolygon, GeometryIndexArray, PathFillRings, Point2D, StrokeAlignment, StrokeLineCap, StrokeLineJoin, StrokeMesh` |
| `@fourjs/materials` | `Material, MaterialTexture` |
| `@fourjs/math` | `ColorRGBA` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderable.js` | `Renderable, RenderableOptions, SurfaceMaterial` | Import |

**Exports:**
- Classes: `Circle`, `Ellipse`, `Rectangle`, `RegularPolygon`, `Star`, `Sector`, `Ring`, `Polygon`, `PathShape`, `Line`, `Polyline`, `Arc`
- Interfaces: `SolidPaint`, `GradientStop`, `LinearGradientPaint`, `RadialGradientPaint`, `ConicGradientPaint`, `PatternPaint`, `ResolvedSolidPaint`, `ResolvedGradientStop`, `ResolvedLinearGradientPaint`, `ResolvedRadialGradientPaint`, `ResolvedConicGradientPaint`, `ResolvedPatternPaint`, `StrokeStyle`, `ResolvedStrokeStyle`, `ShapePaintPlan`, `ShapePaintSupport`, `Shape2DOptions`, `CircleOptions`, `EllipseOptions`, `RectangleOptions`, `RegularPolygonOptions`, `StarOptions`, `SectorOptions`, `RingOptions`, `PolygonOptions`, `PathShapeOptions`, `LineOptions`, `PolylineOptions`, `ArcOptions`
- Types: `ObjectPaint`, `Paint`, `ResolvedObjectPaint`, `ResolvedPaint`, `ShapeFill`, `ResolvedShapeFill`
- Functions: `setShapePaintSupport`, `resolveShapePaintSupport`, `clearRegisteredShapePaints`

---

### `packages/render/src/shader-reflector.ts` - Uniform name a {@link shaderReflectorSample} graph reads: the host copies

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Plane, Vector3` |
| `@fourjs/materials` | `ShaderGraphBuilder, MaterialTexture, ShaderExpression` |
| `@fourjs/scene` | `PlanarReflectionCamera, createFullscreenViewport, resolveWorldTransform, resolveWorldTransforms, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Classes: `ShaderReflector`
- Interfaces: `ShaderReflectorOptions`, `ShaderReflectorOutput`
- Types: `ShaderReflectorRenderer`
- Functions: `shaderReflectorSample`
- Constants: `SHADER_REFLECTOR_PROJECTION`, `SHADER_REFLECTOR_FLIP`

---

### `packages/render/src/lensflare.ts` - lensflare module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph, ColorRGB` |
| `@fourjs/math` | `Matrix4, Vector4` |
| `@fourjs/scene` | `Group, copyCameraProjection, resolveWorldTransform, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `COPY_EFFECT, EffectRenderPass` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Classes: `LensflareElement`, `Lensflare`
- Interfaces: `LensflareOptions`
- Functions: `createLensflarePasses`

---

### `packages/render/src/wood-shader-registration.ts` - wood-shader-registration module

**Exports:**
- Interfaces: `WoodShaderRegistration`
- Functions: `setWoodShaders`
- Constants: `woodShaders`

---

### `packages/render/src/lights.ts` - Light collection (§68, §64) — scene graph in, one flat light state out.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, DEV_WARNING_PREFIX, devWarnOnce` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `ALL_LAYERS, LightProbe, LightProbeGrid, IesAngularTexture, RectAreaLight, PunctualLight, LayerMask, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./variance-shadows.js` | `varianceShadowParams` | Import |
| `./render-list.js` | `viewLayerMask` | Import |
| `./shadow-atlas.js` | `MAX_SHADOWED_PUNCTUAL_LIGHTS, MAX_SHADOW_CASCADES, MAX_SHADOW_TILES, SHADOW_ATLAS_MAX_EDGE, SHADOW_KIND_POINT, SHADOW_KIND_SPOT, computeAtlasGrid, fitDirectionalCascades, writeCubeFaceShadowMatrix, spotShadowFov, writeSpotShadowMatrix, ShadowFitCamera` | Import |

**Exports:**
- Interfaces: `DirectionalLightSource`, `DirectionalShadowSource`, `PunctualShadowSource`, `PunctualLightSourceBase`, `PointLightSource`, `SpotLightSource`, `AmbientLightSource`, `HemisphereLightSource`, `SceneLights`
- Types: `PunctualLightSource`
- Functions: `isDirectionalLightSource`, `isHemisphereLightSource`, `isPunctualLightSource`, `createSceneLights`, `collectSceneLights`, `collectUnshadowedSceneLights`, `unionViewLayerMask`, `writeSpotLightProjection`
- Constants: `MAX_PUNCTUAL_LIGHTS`, `MAX_DIRECTIONAL_LIGHTS`, `MAX_LIGHT_SLOTS`, `EXTRA_DIRECTIONAL_FLAG`

---

### `packages/render/src/texture-updates.ts` - texture-updates module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Rectangle2` |

**Exports:**
- Classes: `TextureUpdates`

---

### `packages/render/src/shadow-view.ts` - Copies a light's selected cascade or point face from the same collection

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Frustum, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lights.js` | `SceneLights` | Import (type-only) |

**Exports:**
- Classes: `ShadowView`

---

### `packages/render/src/channel-effects.ts` - channel-effects module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createRgbShiftEffect`, `createBleachBypassEffect`

---

### `packages/render/src/html-texture-readback.ts` - html-texture-readback module

**Exports:**
- Interfaces: `HtmlReadbackContext`
- Functions: `readDrawable`

---

### `packages/render/src/batched-mesh.ts` - A shared-material draw for independently transformed instances of different rigid geometries.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, BufferAttribute, mergeGeometries, transformGeometry, GeometryIndexArray` |
| `@fourjs/materials` | `Material, NodeMaterial, ShaderGraphBuilder` |
| `@fourjs/math` | `Frustum, Matrix4, ColorRGBA` |
| `@fourjs/scene` | `Camera, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-list.js` | `RenderItem` | Import (type-only) |
| `./renderable.js` | `Renderable, RenderableOptions` | Import |

**Exports:**
- Classes: `BatchedMesh`
- Interfaces: `BatchedMeshOptions`
- Types: `BatchSortMode`
- Functions: `shaderBatchInputs`

---

### `packages/render/src/transient-pool.ts` - §63 transient render targets: the pool seam, the lifetime/aliasing planner,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget, RenderTargetFormat` | Import |

**Exports:**
- Classes: `RenderTargetPool`
- Interfaces: `TransientTargetKey`, `TransientTargetUsage`, `PassUsageRecord`, `UsageTransition`, `TransientTargetPool`, `TransientRequest`, `TransientSlot`
- Types: `TransientTargetSpec`
- Functions: `transientKeyString`, `planTransientSlots`, `resolveTransientSpec`

---

### `packages/render/src/read-pixels.ts` - §61's `readPixels` seam, backend-independent half (2026-08-29).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `PixelReader`
- Functions: `supportsReadPixels`, `validateReadbackRegion`

---

### `packages/render/src/ggx-energy.ts` - Packed GGX white-furnace single-scattering energy, four UNORM8 texels per word.

**Exports:**
- Functions: `ggxDfgLutBytes`
- Constants: `GGX_ENERGY_WORDS`, `GGX_DFG_LUT_SIZE`, `GGX_DFG_LUT_HALVES`

---

### `packages/render/src/pass-node.ts` - `PassNode` (§63, r187 `nodes/display/PassNode.js`) — a named scene render

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `HullOutlineMaterial, ToonMaterial, isToonShaderMaterial, Material` |
| `@fourjs/scene` | `createFullscreenViewport, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh.js` | `Mesh` | Import |
| `./mesh-outline.js` | `MeshOutline` | Import |
| `./render-target.js` | `RenderTarget, isRenderTargetTexture, RenderTargetTexture` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Classes: `PassNode`, `PassTexture`, `ToonOutlinePassNode`
- Interfaces: `PassNodeOptions`, `ToonOutlinePassOptions`
- Types: `PassNodeScope`
- Functions: `passTexture`, `pass`, `depthPass`, `toonOutlineMeshes`, `toonOutlinePass`

---

### `packages/render/src/probe-grid-data.ts` - Packs transformed probe volumes into vec4 records shared by both fragment shaders.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `resolveWorldTransform, LightProbeGrid` |

**Exports:**
- Functions: `packLightProbeGrids`

---

### `packages/render/src/prefilter-environment.ts` - prefilter-environment module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `srgbToLinear, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./cube-face-ray.js` | `cubeFaceRay` | Import |
| `./float16.js` | `decodeFloat16, encodeFloat16, float16Words` | Import |
| `./shadow-atlas.js` | `SHADOW_CUBE_FACES` | Import |
| `./texture.js` | `Texture, TextureSource` | Import |

**Exports:**
- Functions: `createPrefilteredEnvironment`

---

### `packages/render/src/shape-paint.ts` - The §58 paint-object tier — validation and paint-to-graph lowering behind

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterialBuilder, Material, MaterialTexture, ShaderExpression` |
| `@fourjs/math` | `ColorRGBA` |
| `@fourjs/geometry` | `Point2D` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shape.js` | `setShapePaintSupport, GradientStop, ConicGradientPaint, LinearGradientPaint, Paint, PatternPaint, RadialGradientPaint, ResolvedConicGradientPaint, ResolvedGradientStop, ResolvedLinearGradientPaint, ResolvedObjectPaint, ResolvedPaint, ResolvedPatternPaint, ResolvedRadialGradientPaint, ResolvedShapeFill, ResolvedStrokeStyle, ShapePaintPlan` | Import |

**Exports:**
- Functions: `registerShapePaints`

---

### `packages/render/src/clustered-lambert.ts` - clustered-lambert module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/materials` | `NodeMaterial, NodeMaterialBuilder, ShaderExpression` |
| `@fourjs/scene` | `SpotLight, PunctualLight, layersMatch, Camera, Node, LayerMask` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clustered-lights.js` | `assignClusteredLights` | Import |
| `./texture.js` | `Texture, TextureSource` | Import |

**Exports:**
- Classes: `ClusteredLambertMaterial`
- Interfaces: `ClusteredLambertOptions`

---

### `packages/render/src/copy-texture.ts` - copy-texture module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./array-texture.js` | `ArrayTexture` | Import |
| `./render-target.js` | `RenderTarget` | Import |
| `./texture.js` | `Texture, TextureSource` | Import |

**Exports:**
- Functions: `copyTextureSource`, `cloneDataTexture`, `cloneRenderTarget`

---

### `packages/render/src/poisson-sampling.ts` - poisson-sampling module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderExpression` |

**Exports:**
- Functions: `sampling`, `noiseAngle`, `poissonSpiral`

---

### `packages/render/src/shader-vertex-color.ts` - shader-vertex-color module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |

**Exports:**
- Functions: `resolveShaderVertexColor`

---

### `packages/render/src/shader-background.ts` - shader-background module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Node` |
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./cube-background.js` | `getCubeBackgroundSettings` | Import |
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./texture-background.js` | `getSceneTextureBackground` | Import |

**Exports:**
- Classes: `ShaderBackgroundBindings`
- Interfaces: `SceneBackgroundDefaults`
- Functions: `setSceneBackgroundDefaults`, `getSceneBackgroundDefaults`

---

### `packages/render/src/resource-memory.ts` - §83 resource accounting for textures and render targets — how many are live,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, disposeTracked, trackDisposable` |

**Exports:**
- Functions: `noteTexture`, `noteRenderTarget`, `textureMemoryBytes`, `renderTargetMemoryBytes`, `liveTextureCount`, `liveRenderTargetCount`, `trackRenderDisposable`, `releaseRenderDisposable`

---

### `packages/render/src/skin-palette.ts` - The bone-texture skin palette (§54, §62; RFC 0003 residue, decision D7).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTargetFormat` | Import (type-only) |

**Exports:**
- Functions: `skinPaletteRows`, `stageSkinPalette`
- Constants: `SKIN_PALETTE_TEXTURE_FORMAT`, `SKIN_PALETTE_TEXTURE_WIDTH`, `SKIN_PALETTE_TEXELS_PER_JOINT`, `SKIN_PALETTE_JOINTS_PER_ROW`, `SKIN_PALETTE_FLOATS_PER_ROW`, `MAX_TEXTURE_SKINNING_JOINTS`

---

### `packages/render/src/gaussian-color.ts` - gaussian-color module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `srgbToLinear, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gaussian-source.js` | `GaussianRasterSource` | Import (type-only) |

**Exports:**
- Functions: `gaussianColor`

---

### `packages/render/src/shader-update.ts` - Wraps a beforeObject, object or afterObject hook with a shader update frequency.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./shader-frame.js` | `shaderFrame` | Import |

**Exports:**
- Interfaces: `ShaderUpdateTiming`
- Types: `ShaderUpdateFrequency`
- Functions: `scheduleShaderUpdate`

---

### `packages/render/src/shader-velocity.ts` - shader-velocity module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/materials` | `NodeMaterial, ShaderExpression, ShaderGraphBuilder` |
| `@fourjs/scene` | `copyCameraProjection, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-skin-history.js` | `ShaderSkinHistory` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./shader-draw-hooks.js` | `ShaderDrawContext, ShaderDrawHooks` | Import (type-only) |

**Exports:**
- Classes: `ShaderVelocityBindings`

---

### `packages/render/src/scene-optimizer.ts` - scene-optimizer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, geometryPrimitiveRange` |
| `@fourjs/materials` | `UnlitMaterial, Material` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Group, LOD, getGroupRenderOrder, resolveWorldTransform, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./batched-mesh.js` | `BatchedMesh` | Import |
| `./clipping-group.js` | `ClippingGroup` | Import |
| `./mesh.js` | `Mesh` | Import |
| `./renderable.js` | `Renderable` | Import |

**Exports:**
- Classes: `SceneOptimizer`

---

### `packages/render/src/clipping-group.ts` - clipping-group module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Plane` |
| `@fourjs/scene` | `Group, Node, NodeOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./world-clip-registry.js` | `WorldClipDraw` | Import (type-only) |
| `./world-clipping.js` | `GeometryClipper, groupClipping, enableWorldClipping` | Import |

**Exports:**
- Classes: `ClippingGroup`

---

### `packages/render/src/shadow-refresh.ts` - shadow-refresh module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-shadow-slots.js` | `recordShaderShadowSlots` | Import |
| `./shadow-map-viewer.js` | `ShadowMapCapture` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./lights.js` | `SceneLights` | Import (type-only) |

**Exports:**
- Classes: `ShadowAtlasRefresh`

---

### `packages/render/src/scalar-volume.ts` - Uniform world scale per axis; refuses shear and non-uniform scale for emission

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `ScalarVolume`
- Functions: `scalarVolumeParameters`

---

### `packages/render/src/shader-camera.ts` - shader-camera module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4` |
| `@fourjs/scene` | `copyCameraProjection` |
| `@fourjs/materials` | `NodeMaterial, ShaderExpression, ShaderGraphBuilder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |

**Exports:**
- Classes: `ShaderCameraBindings`
- Types: `ShaderCameraMember`

---

### `packages/render/src/environment-light.ts` - environment-light module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./cube-background.js` | `CubeBackgroundOptions` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `EnvironmentLight`
- Functions: `getEnvironmentIntensity`, `setEnvironmentLight`, `getEnvironmentLight`

---

### `packages/render/src/render-target-bytes.ts` - Per-texel byte accounting for {@link RenderTarget} attachments (§83, §84).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTargetFormat` | Import (type-only) |

**Exports:**
- Functions: `colorAttachmentBytesPerTexel`, `depthAttachmentBytesPerTexel`, `renderTargetByteLength`
- Constants: `RENDER_TARGET_RGBA8_BYTES`, `RENDER_TARGET_RGBA16F_BYTES`, `RENDER_TARGET_RGBA32F_BYTES`, `RENDER_TARGET_DEPTH_RENDERBUFFER_BYTES`, `RENDER_TARGET_DEPTH_TEXTURE_BYTES`, `RENDER_TARGET_DEPTH_STENCIL_BYTES`, `RENDER_TARGET_COLOR_BYTES`

---

### `packages/render/src/scene-background-color.ts` - scene-background-color module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node` |

**Exports:**
- Functions: `setSceneBackgroundColor`, `getSceneBackgroundColor`

---

### `packages/render/src/spatial-supersampling.ts` - Subpixel sample positions in sixteenths of a pixel, by sample level (r187).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `createFullscreenViewport, OrthographicCamera, PerspectiveCamera, Camera, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `COPY_EFFECT` | Import |
| `./render-target.js` | `RenderTarget` | Import |
| `./supersampling.js` | `jitterProjection, jitter32, blendSamples, SampleRenderer` | Import |

**Exports:**
- Classes: `SSAARenderPass`

---

### `packages/render/src/gaussian-projection.ts` - gaussian-projection module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, DepthRange, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gaussian-source.js` | `GaussianRasterSource` | Import (type-only) |

**Exports:**
- Functions: `projectGaussians`

---

### `packages/render/src/shader-attribute-references.ts` - shader-attribute-references module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute` |
| `@fourjs/materials` | `NodeMaterial` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-list.js` | `NodeRenderItem` | Import (type-only) |
| `./shader-draw-sources.js` | `enableShaderDrawSources, shaderDrawSource` | Import |

**Exports:**
- Types: `ShaderAttributeReference`
- Functions: `setDerivedShaderAttribute`, `setShaderAttributeReferences`, `resolveShaderAttributeReference`

---

### `packages/render/src/cube-background.ts` - Paints a cube texture behind the contents of a scene or subtree when that

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, EulerOrder` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `CubeBackgroundOptions`, `CubeBackground`
- Functions: `setCubeBackground`, `getCubeBackgroundSettings`, `getCubeBackground`

---

### `packages/render/src/shader-draw-hooks.ts` - The scheduler is installed by the first hook registration, keeping it optional in minimal renderer bundles.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterial` |
| `@fourjs/scene` | `Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-frame.js` | `advanceShaderFrame, shaderFrameNumber` | Import |
| `./render-list.js` | `NodeRenderItem` | Import (type-only) |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./scissor.js` | `ScissorRect` | Import (type-only) |
| `./shader-draw-sources.js` | `enableShaderDrawSources, shaderDrawSource` | Import |

**Exports:**
- Interfaces: `ShaderDrawContext`, `ShaderDrawHooks`
- Functions: `setShaderDrawHooks`, `beginShaderDrawUpdates`

---

### `packages/render/src/gaussian-raster.ts` - gaussian-raster module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `linearToSrgb, Vector3, DepthRange, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./gaussian-color.js` | `gaussianColor` | Import |
| `./gaussian-projection.js` | `projectGaussians` | Import |
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Import |
| `./gaussian-source.js` | `GaussianRasterSource` | Import (type-only) |

**Exports:**
- Functions: `rasterizeGaussianSplats`

---

### `packages/render/src/shader-render-texture.ts` - shader-render-texture module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `validateEffectRenderPass, GraphEffect, ScreenEffectRenderer` | Import |
| `./render-target.js` | `isRenderTargetTexture, RenderTarget, RenderTargetFormat, RenderTargetTexture` | Import |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `ShaderRenderTexture`
- Interfaces: `ShaderRenderTextureOptions`
- Functions: `convertToShaderTexture`, `convertToShaderTexture`, `convertToShaderTexture`, `convertToShaderTexture`

---

### `packages/render/src/node-environment.ts` - node-environment module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterial` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import (type-only) |
| `./environment-light.js` | `getEnvironmentLight` | Import |

**Exports:**
- Interfaces: `NodeEnvironmentBinding`
- Functions: `bindNodeEnvironment`, `resolveNodeEnvironment`

---

### `packages/render/src/shader-pmrem-tsl.ts` - r187's minimum PMREM face size: smaller inputs are upsampled so that every

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `MathUtils` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./float16.js` | `decodeFloat16, encodeFloat16` | Import |
| `./shader-quad-cube.js` | `CubeRenderTarget` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `PmremGenerator`
- Interfaces: `PmremFromSceneOptions`, `PmremCube`, `PmremResult`
- Functions: `pmremCubeDirection`, `pmremLodToRoughness`, `pmremCaptureSize`, `createPmremCube`
- Constants: `PMREM_MIN_SIZE`, `PMREM_LOD_MIN`, `PMREM_GGX_SAMPLES`, `PMREM_INTEGRATION_SIZE`, `PMREM_INTEGRATION_LEVELS`, `PMREM_BLUR_SAMPLES`

---

### `packages/render/src/variance-shadows.ts` - variance-shadows module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node` |

**Exports:**
- Interfaces: `VarianceShadowOptions`
- Functions: `setVarianceShadows`
- Constants: `varianceShadowParams`

---

### `packages/render/src/batch.ts` - §65 batching — merging consecutive compatible draws into one (R-9,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `MaterialTexture, SpriteMaterial, UnlitMaterial` |
| `@fourjs/math` | `writeNormalMatrixOrIdentity, ColorRGBA` |
| `@fourjs/scene` | `ALL_LAYERS, LayerMask` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `RenderItemClip` | Import (type-only) |
| `./scissor.js` | `scissorsEqual, ScissorRect` | Import |
| `./texture-atlas.js` | `TextureAtlas, AtlasEntry, TextureAtlasOptions, TextureAtlasStatistics` | Import |
| `./render-list.js` | `LitRenderItem, RenderItem, SpriteRenderItem, StandardRenderItem, UnlitRenderItem` | Import (type-only) |

**Exports:**
- Classes: `RenderBatcher`
- Interfaces: `RenderBatchOptions`, `BatchAtlasStatistics`, `RenderBatch`, `InstancedRun`
- Types: `BatchableMaterial`, `BatchableItem`, `InstanceableItem`
- Constants: `DEFAULT_MAX_BATCH_VERTICES`, `INSTANCE_FLOATS`

---

### `packages/render/src/multiscale-bloom.ts` - multiscale-bloom module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect, ScreenEffectRenderer` | Import (type-only) |
| `./luminosity-high-pass.js` | `createLuminosityHighPassEffect` | Import |
| `./render-target.js` | `RenderTarget` | Import |

**Exports:**
- Classes: `MultiscaleBloomPass`

---

### `packages/render/src/shader-instance.ts` - shader-instance module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, InterleavedStream` |
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import |
| `./shader-attribute-references.js` | `setDerivedShaderAttribute` | Import |
| `./shader-draw-hooks.js` | `ShaderDrawContext, ShaderDrawHooks` | Import (type-only) |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Classes: `ShaderInstanceBindings`
- Interfaces: `ShaderInstanceSource`

---

### `packages/render/src/shader-morph.ts` - shader-morph module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder` |
| `@fourjs/scene` | `MorphWeights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-draw-hooks.js` | `ShaderDrawHooks` | Import (type-only) |
| `./shader-morph-texture.js` | `MorphPoseTexture` | Import |

**Exports:**
- Classes: `ShaderMorphBindings`

---

### `packages/render/src/float16.ts` - float16 module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16, decodeFloat16` |

**Exports:**
- Functions: `float16Words`
- Re-exports: `encodeFloat16`, `decodeFloat16`

---

### `packages/render/src/ies-bank.ts` - ies-bank module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `IesAngularTexture` |
| `@fourjs/core` | `FourError, decodeFloat16` |
| `@fourjs/math` | `srgbToLinear` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./float16.js` | `float16Words` | Import |

**Exports:**
- Classes: `IesProfileBank`

---

### `packages/render/src/screen-symmetry.ts` - screen-symmetry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Types: `MirrorSide`
- Functions: `createVignetteEffect`, `createMirrorEffect`, `createKaleidoscopeEffect`

---

### `packages/render/src/render-graph.ts` - `RenderGraph` (§63) — an ordered list of passes, executed by one call, with

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, EventEmitter, FourError, devWarnOnce` |
| `@fourjs/math` | `Frustum, Matrix4` |
| `@fourjs/scene` | `ALL_LAYERS, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./raster.js` | `CanvasTexture` | Import |
| `./effect-pass.js` | `COPY_EFFECT, effectPassIncludesContent, supportsScreenEffects, validateEffectRenderPass, EffectRenderPass, ScreenEffectRenderer` | Import |
| `./render-list.js` | `buildRenderList, RenderItem` | Import |
| `./view-list.js` | `buildViewRenderList` | Import |
| `./render-target.js` | `isRenderTargetTexture, RenderTarget, RenderTargetTexture` | Import |
| `./render-target-bytes.js` | `renderTargetByteLength` | Import |
| `./renderer.js` | `RenderInterpolation, Renderer` | Import (type-only) |
| `./transient-pool.js` | `RenderTargetPool, planTransientSlots, resolveTransientSpec, transientKeyString, PassUsageRecord, TransientRequest, TransientSlot, TransientTargetPool, TransientTargetSpec, UsageTransition` | Import |

**Exports:**
- Classes: `RenderGraph`
- Interfaces: `RenderGraphEvents`, `RenderPassContext`, `SceneRenderPass`, `CustomRenderPass`, `AddPassOptions`, `RenderGraphPass`, `TransientPlan`, `RenderGraphIssue`
- Types: `RenderPass`, `RenderGraphIssueCode`, `RenderGraphIssueSeverity`

---

### `packages/render/src/texture-region-copy.ts` - texture-region-copy module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `TextureRegionCopy`
- Functions: `resolveTextureRegionCopy`

---

### `packages/render/src/materialx-noise-source.ts` - materialx-noise-source module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraph, ShaderNode, ShaderValueType` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-gradient-source.js` | `materialXGradientSource, materialXHashSource` | Import |
| `./materialx-worley-source.js` | `materialXWorleySource` | Import |

**Exports:**
- Functions: `materialXNoiseSource`, `materialXNoiseCall`

---

### `packages/render/src/color-adjustments.ts` - color-adjustments module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createExposureEffect`, `createBrightnessContrastEffect`, `createHueSaturationEffect`, `createColorCorrectionEffect`

---

### `packages/render/src/texture-atlas.ts` - §65 atlas grouping — a deterministic shelf packer that lets distinct 2D

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Rectangle2, ColorSpace` |
| `@fourjs/materials` | `MaterialTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `isNormalizedByteFormat, Texture, textureTexelBytes` | Import |

**Exports:**
- Classes: `TextureAtlas`
- Interfaces: `TextureAtlasOptions`, `AtlasEntry`, `TextureAtlasStatistics`
- Constants: `ATLAS_PADDING`, `DEFAULT_ATLAS_PAGE_SIZE`, `DEFAULT_ATLAS_MAX_PAGES`, `MAX_ATLAS_PAGE_SIZE`

---

### `packages/render/src/raster.ts` - Raster painting (§77a; RFC 0004, accepted 2026-08-21) — a surface an

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Disposable` |
| `@fourjs/materials` | `MaterialTexture` |
| `@fourjs/math` | `ColorSpace, Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Import |
| `./gpu-readback.js` | `isGpuReadbackSource` | Import |
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./texture-updates.js` | `TextureUpdates` | Import |
| `./texture.js` | `validateTextureSource, TextureSource` | Import |
| `./render-target.js` | `validateColorSpace` | Import |
| `./resource-memory.js` | `noteTexture, releaseRenderDisposable, trackRenderDisposable` | Import |
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Re-export |

**Exports:**
- Classes: `CanvasTexture`
- Interfaces: `RasterSource`, `CanvasTextureOptions`
- Types: `RasterOrigin`
- Re-exports: `DEFAULT_RASTER_MAXIMUM_BYTES`

---

### `packages/render/src/bounds-visibility.ts` - bounds-visibility module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box3, Matrix4` |

**Exports:**
- Interfaces: `VisibilityRegion`
- Functions: `projectVisibilityBounds`

---

### `packages/render/src/bake-light-probe-grid.ts` - bake-light-probe-grid module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `SphericalHarmonics3, Vector3` |
| `@fourjs/scene` | `LightProbeGrid, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./cube-camera.js` | `CubeCamera` | Import |
| `./cube-spherical-harmonics.js` | `projectCubeToSH` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Interfaces: `LightProbeBakeOptions`
- Functions: `bakeLightProbeGrid`

---

### `packages/render/src/world-clip-registry.ts` - world-clip-registry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Matrix4` |

**Exports:**
- Interfaces: `WorldClipDraw`
- Functions: `registerWorldClip`
- Constants: `clipWorldDraw`

---

### `packages/render/src/materialx-worley-source.ts` - materialx-worley-source module

**Exports:**
- Functions: `materialXWorleySource`

---

### `packages/render/src/shader-transform.ts` - Create a uniform reader for createShaderPropertyUpdates. Without a source,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `computeMorphBoundingSphere, BufferGeometry` |
| `@fourjs/math` | `Matrix3, Matrix4, Sphere, Vector3` |
| `@fourjs/scene` | `Camera, resolveWorldTransform, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./shader-property-bindings.js` | `ShaderPropertyValue` | Import (type-only) |

**Exports:**
- Types: `ShaderTransformMember`
- Functions: `createShaderTransformReader`

---

### `packages/render/src/triangle-blur.ts` - triangle-blur module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, shaderCoordinateRandom, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createTriangleBlurEffect`

---

### `packages/render/src/atmospheric-clouds.ts` - atmospheric-clouds module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Interfaces: `AtmosphericCloudParameters`
- Functions: `sampleAtmosphericCloud`, `cloudDaylight`
- Constants: `cloudDefaults`

---

### `packages/render/src/smaa.ts` - smaa module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderExpression, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./smaa-lookups.js` | `createSmaaLookups` | Import |

**Exports:**
- Classes: `SmaaPass`
- Interfaces: `SmaaOptions`

---

### `packages/render/src/light-mapper.ts` - light-mapper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16` |
| `@fourjs/geometry` | `geometryPrimitiveRange` |
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Matrix3, Vector3` |
| `@fourjs/scene` | `DirectionalLight, PunctualLight, SpotLight, resolveWorldTransform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh.js` | `Mesh` | Import (type-only) |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `LightMapper`
- Interfaces: `LightMapperOptions`
- Types: `IrradianceSampler`

---

### `packages/render/src/hemisphere-ambient-occlusion.ts` - Inputs for {@link createHemisphereAmbientOcclusionPass}, the fourJS port of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, shaderPerspectiveDepthToViewZ, shaderViewZToOrthographicDepth, ShaderExpression, ShaderGraph` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass, GraphEffect` | Import (type-only) |
| `./poisson-sampling.js` | `sampling` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `HemisphereAmbientOcclusionOptions`
- Functions: `createHemisphereAmbientOcclusionPass`

---

### `packages/render/src/dot-film.ts` - dot-film module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, shaderCoordinateRandom, ShaderGraph` |
| `@fourjs/math` | `Vector2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect, ScreenEffectRenderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Classes: `DotScreenPass`, `FilmPass`

---

### `packages/render/src/scissor.ts` - §67 rectangular scissor clipping — a per-draw axis-aligned rectangle in

**Exports:**
- Interfaces: `ScissorRect`
- Functions: `scissorsEqual`, `intersectScissor`

---

### `packages/render/src/contrast-adaptive-sharpen.ts` - contrast-adaptive-sharpen module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createContrastAdaptiveSharpenEffect`

---

### `packages/render/src/bounds.ts` - World-space bounds of a drawable (§87) — the substrate a frustum test needs.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Matrix4, Vector3` |

**Exports:**
- Interfaces: `BoundingSphere`
- Functions: `computeWorldBoundingSphere`, `computeWorldBoundingSphereFromBox`

---

### `packages/render/src/camera-facing-sprite.ts` - camera-facing-sprite module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `SpriteMaterial` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, Camera, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-list.js` | `RenderItem` | Import (type-only) |
| `./sprite.js` | `Sprite, SpriteOptions` | Import |

**Exports:**
- Classes: `CameraFacingSprite`
- Interfaces: `CameraFacingSpriteOptions`

---

### `packages/render/src/morphed-attributes.ts` - morphed-attributes module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `geometryPrimitiveRange` |
| `@fourjs/materials` | `Material` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh.js` | `Mesh` | Import (type-only) |

**Exports:**
- Interfaces: `MorphedAttributes`
- Functions: `computeMorphedAttributes`

---

### `packages/render/src/poisson-denoise.ts` - Optional red-channel window-depth texture sampled in place of the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderExpression` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `validateEffectRenderPass, EffectRenderPass` | Import |
| `./poisson-sampling.js` | `noiseAngle, poissonSpiral, sampling` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `PoissonDenoiseOptions`
- Functions: `createPoissonDenoisePass`

---

### `packages/render/src/color-lut.ts` - color-lut module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph, ShaderExpression` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |
| `./float16.js` | `encodeFloat16` | Import |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `ColorLutEffect`
- Types: `ColorLutSource`

---

### `packages/render/src/shader-draw-sources.ts` - shader-draw-sources module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Functions: `enableShaderDrawSources`, `shaderDrawSource`
- Constants: `recordShaderDrawSource`

---

### `packages/render/src/color-attachments.ts` - color-attachments module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `AttachmentShader`
- Functions: `validateColorAttachments`

---

### `packages/render/src/convolution.ts` - convolution module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MAX_SHADER_GRAPH_NODES, ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `GraphEffect` | Import (type-only) |

**Exports:**
- Functions: `createConvolutionEffect`, `createDirectionalBlurEffect`, `createGaussianKernel`

---

### `packages/render/src/framebuffer-copy.ts` - framebuffer-copy module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `Texture` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `FramebufferCopyRegion`
- Functions: `resolveFramebufferCopy`

---

### `packages/render/src/voxel-shadow-maps.ts` - voxel-shadow-maps module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./read-packed-depth.js` | `readPackedDepth` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |
| `./shadow-map-viewer.js` | `ShadowMapCapture` | Import (type-only) |

**Exports:**
- Types: `VoxelShadowVisibility`
- Functions: `captureVoxelShadowMaps`

---

### `packages/render/src/sprite.ts` - `Sprite` (§55) — a textured, tinted quad in the scene graph.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Vector2, Matrix3` |
| `@fourjs/materials` | `SpriteMaterial` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderable.js` | `Renderable, RenderableOptions` | Import |

**Exports:**
- Classes: `Sprite`
- Interfaces: `SpriteFrame`, `SpriteTextureRun`, `SpriteTextureCarrier`, `SpriteOptions`
- Functions: `groupSpritesByTexture`

---

### `packages/render/src/masked-effects.ts` - masked-effects module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `COPY_EFFECT, GraphEffect, ScreenEffect, ScreenEffectRenderer` | Import |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Classes: `MaskedEffectSequence`
- Types: `MaskedEffectStep`

---

### `packages/render/src/selective-outline.ts` - selective-outline module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, UnlitMaterial, ShaderGraph` |
| `@fourjs/scene` | `createFullscreenViewport, Node, Camera, Scene` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `COPY_EFFECT, ScreenEffectRenderer, GraphEffect` | Import |
| `./renderable.js` | `Renderable` | Import |
| `./render-target.js` | `RenderTarget` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |

**Exports:**
- Classes: `SelectiveOutlinePass`

---

### `packages/render/src/screen-space-reflection.ts` - Which reflection march to unroll.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MAX_SHADER_GRAPH_NODES, ShaderGraphBuilder, ShaderExpression, ShaderGraph` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `ScreenSpaceReflectionOptions`
- Types: `ScreenSpaceReflectionKernel`
- Functions: `screenSpaceReflectionSteps`, `createScreenSpaceReflectionPass`

---

### `packages/render/src/shader-tone-mapping.ts` - shader-tone-mapping module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./filmic-tone-shader.js` | `filmicMatrices` | Import |

**Exports:**
- Types: `ShaderToneMappingOperator`
- Functions: `shaderToneMappingExposure`, `updateShaderToneMappingExposure`, `shaderToneMapRgb`, `shaderToneMapping`

---

### `packages/render/src/shader-skin-history.ts` - shader-skin-history module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./shader-attribute-references.js` | `setDerivedShaderAttribute` | Import |

**Exports:**
- Classes: `ShaderSkinHistory`

---

### `packages/render/src/renderable.ts` - `Renderable` (§49) — the node that draws something.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `LitMaterial, Material, UnlitMaterial` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./scissor.js` | `ScissorRect` | Import (type-only) |

**Exports:**
- Classes: `Renderable`
- Interfaces: `RenderableOptions`
- Types: `SurfaceMaterial`

---

### `packages/render/src/shader-material-properties.ts` - shader-material-properties module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Euler, Matrix4` |
| `@fourjs/materials` | `PointMaterial, STANDARD_TEXTURE_SLOTS, shaderCotangentFrame, shaderBumpNormal, shaderMeshNormals, shaderMeshTangents, ShaderExpression, ShaderGraphBuilder, ShaderFloatType, StandardMaterial, MaterialTexture, StandardTextureSlot` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./environment-light.js` | `getEnvironmentIntensity, getEnvironmentLight` | Import |
| `./cube-background.js` | `CubeBackgroundOptions` | Import (type-only) |
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |
| `./shader-transform.js` | `createShaderTransformReader` | Import |
| `./texture.js` | `Texture` | Import |

**Exports:**
- Classes: `ShaderMaterialProperties`
- Interfaces: `ShaderMaterialDetails`
- Types: `ShaderMaterialMember`, `ShaderPhysicalTerm`

---

### `packages/render/src/clip.ts` - §67 clipping — a node's drawn shape masks its subtree, expressed entirely in

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, devWarn` |
| `@fourjs/materials` | `StencilFunc, StencilOp` |

**Exports:**
- Classes: `ClipPlaneAllocator`
- Interfaces: `RenderItemStencil`, `RenderItemClip`, `ClipScope`
- Constants: `MAX_CLIP_PLANES`

---

### `packages/render/src/html-texture.ts` - html-texture module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./html-texture-readback.js` | `readDrawable, HtmlReadbackContext` | Import |
| `./texture.js` | `Texture, TextureSource` | Import |
| `./raster-limits.js` | `DEFAULT_RASTER_MAXIMUM_BYTES` | Import |

**Exports:**
- Classes: `HTMLTexture`
- Interfaces: `HTMLTextureOptions`

---

### `packages/render/src/ground-truth-ambient-occlusion.ts` - Optional red-channel window-depth texture sampled in place of the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderExpression, ShaderGraph` |
| `@fourjs/math` | `Matrix4, Box3` |
| `@fourjs/scene` | `copyCameraProjection, resolveWorldTransform, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./poisson-sampling.js` | `sampling, noiseAngle, poissonSpiral` | Import |
| `./effect-pass.js` | `EffectRenderPass, GraphEffect` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `GroundTruthAmbientOcclusionOptions`
- Functions: `createGroundTruthAmbientOcclusionPasses`

---

### `packages/render/src/renderer-registry.ts` - The §62 backend registry — how a name becomes a renderer without this

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./renderer.js` | `Renderer, RendererBackend, RendererCapabilities, RendererOptions` | Import (type-only) |

**Exports:**
- Classes: `RendererRegistry`
- Interfaces: `RendererRegistration`, `RendererCapabilityDeclaration`, `RendererCapabilityShortfall`, `RendererFallbackReport`, `RendererResolveOptions`
- Types: `RendererSelection`, `RendererCapabilityName`, `RendererFallbackReason`
- Functions: `validateCapabilityDeclaration`, `missingCapabilities`, `registerRenderer`, `registeredRenderers`, `clearRegisteredRenderers`, `resolveRenderer`
- Constants: `AUTO_RENDERER_ORDER`, `RENDERER_CAPABILITY_NAMES`

---

### `packages/render/src/gaussian-source.ts` - Type definitions (1 interfaces, 0 type aliases)

**Exports:**
- Interfaces: `GaussianRasterSource`

---

### `packages/render/src/texture-slice.ts` - texture-slice module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `OUTPUT_TRANSFORM_EFFECT, ScreenEffectRenderer` | Import |
| `./renderer.js` | `Renderer` | Import (type-only) |
| `./render-target.js` | `RenderTarget, RenderTargetOptions` | Import |
| `./texture.js` | `isNormalizedByteFormat, Texture` | Import |

**Exports:**
- Classes: `TextureSliceTarget`
- Interfaces: `TextureSlice`
- Functions: `textureSliceSize`, `validateTextureSliceCopy`

---

### `packages/render/src/texture.ts` - `Texture` (§77, §55, §61) — CPU-side texel data with a stable identity and a

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `textureBlockLayouts, TextureBlockFormat, TextureBlockLayout` |
| `@fourjs/materials` | `integerSampleType` |
| `@fourjs/core` | `Disposable` |
| `@fourjs/materials` | `MaterialTextureFilter, MaterialTextureMinFilter, MaterialTextureWrap, SpriteTexture` |
| `@fourjs/math` | `ColorSpace, Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture-updates.js` | `TextureUpdates` | Import |
| `./render-target.js` | `validateColorSpace` | Import |
| `./resource-memory.js` | `noteTexture, releaseRenderDisposable, trackRenderDisposable` | Import |

**Exports:**
- Classes: `Texture`
- Interfaces: `TextureSource`
- Types: `TextureFilter`, `TextureMinFilter`, `TextureWrap`, `TextureDimension`, `TextureMapRole`, `TextureFormat`, `Float32TextureSource`
- Functions: `compressedLevelBytes`, `textureChainBytes`, `isNormalizedByteFormat`, `expandNormalizedTexels`, `textureTexelBytes`, `validateTextureSource`
- Constants: `COMPRESSED_TEXTURE_FORMATS`, `COMPRESSED_BLOCK_BYTES`

---

### `packages/render/src/view-list.ts` - Per-view render lists (§64 stages 2–3, §66 sort key 4; R-8) — the frame's one

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Frustum, Matrix4, Vector3` |
| `@fourjs/scene` | `layersMatch, resolveWorldTransform, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bounds.js` | `computeWorldBoundingSphere, BoundingSphere` | Import |
| `./render-list.js` | `compareRenderItems, viewLayerMask, RenderItem` | Import |

**Exports:**
- Interfaces: `ViewRenderListOptions`
- Functions: `buildViewRenderList`, `buildUnculledViewRenderList`, `sortRenderListByDepth`

---

### `packages/render/src/material-face.ts` - material-face module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `resolveMaterialSide, MaterialSide` |
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-list.js` | `RenderItem` | Import (type-only) |

**Exports:**
- Functions: `materialFace`, `isViewMirrored`, `renderItemFace`, `orderedTransparentFaces`

---

### `packages/render/src/shader-packing.ts` - shader-packing module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderBinaryOp, ShaderIntegerType, ShaderUnaryOp` |

**Exports:**
- Functions: `shaderIntegerLiteral`, `shaderPackingExpression`

---

### `packages/render/src/shader-property-bindings.ts` - shader-property-bindings module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MaterialTexture, ShaderUniformArray` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-draw-hooks.js` | `ShaderDrawContext` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderPropertyBindings`
- Types: `ShaderPropertyValue`
- Functions: `createShaderPropertyUpdates`

---

### `packages/render/src/stereo-display.ts` - stereo-display module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `EffectRenderPass` | Import (type-only) |
| `./render-target.js` | `RenderTarget` | Import (type-only) |

**Exports:**
- Interfaces: `StereoDisplayInputs`, `AnaglyphOptions`
- Types: `ParallaxBarrierOptions`
- Functions: `createAnaglyphPass`, `createParallaxBarrierPass`

---

### `packages/render/src/composite-effects.ts` - composite-effects module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShaderGraphBuilder, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./effect-pass.js` | `COPY_EFFECT, CopyEffect, GraphEffect` | Import |
| `./render-target.js` | `RenderTargetTexture` | Import (type-only) |
| `./texture.js` | `Texture` | Import (type-only) |

**Exports:**
- Interfaces: `DepthVisualizationOptions`
- Functions: `createCopyEffect`, `createBlendEffect`, `createTextureOverlayEffect`, `createDepthVisualizationEffect`

---

<a id="packages-physics-dependencies"></a>

## Packages/physics Dependencies

### `packages/physics/src/applied-force-frame.ts` - applied-force-frame module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./body-access.js` | `SolverBodyAccess` | Import (type-only) |
| `./types.js` | `PhysicsBodyHandle` | Import (type-only) |

**Exports:**
- Classes: `AppliedForceFrame`

---

### `packages/physics/src/serializers.ts` - The §79 serializers for this package's two components — `RigidBody` (§23) and

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `SPACE_MODES, FourError, JsonValue, SpaceMode` |
| `@fourjs/math` | `Matrix3, Quaternion, Vector2, Vector3` |
| `@fourjs/motion` | `DEFAULT_CHARACTER_GRAVITY, ComponentSerializerShape` |
| `@fourjs/scene` | `Transform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collider.js` | `Collider, ColliderOptions` | Import |
| `./descriptors.js` | `RigidBodyDescriptor` | Import (type-only) |
| `./material.js` | `DEFAULT_DENSITY, DEFAULT_FRICTION, DEFAULT_RESTITUTION, PhysicsMaterial, PhysicsMaterialOptions` | Import |
| `./queries.js` | `ALL_COLLISION_GROUPS` | Import |
| `./rigid-body.js` | `RigidBody` | Import |
| `./swept-character-controller.js` | `DEFAULT_GROUND_SNAP_DISTANCE, DEFAULT_MAX_SLIDES, DEFAULT_PUSH_IMPULSE_SCALE, DEFAULT_PUSH_MASS, DEFAULT_SKIN_WIDTH, DEFAULT_SLOPE_LIMIT, DEFAULT_STEP_HEIGHT, SweptCharacterController` | Import |
| `./shapes.js` | `CollisionShape` | Import (type-only) |
| `./types.js` | `BODY_TYPES, CCD_MODES, DEFAULT_CCD_MODE` | Import |
| `./types.js` | `BodyType, CCDMode` | Import (type-only) |

**Exports:**
- Interfaces: `RigidBodyDocument`, `PhysicsMaterialDocument`, `ColliderDocument`
- Functions: `serializeCollisionShape`, `deserializeCollisionShape`
- Constants: `RIGID_BODY_SERIALIZER`, `COLLIDER_SERIALIZER`, `SWEPT_CHARACTER_CONTROLLER_SERIALIZER`

---

### `packages/physics/src/capabilities.ts` - This package's §81 capability token (RFC 0002; declared here since

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./solver-registry.js` | `SolverRegistry` | Import (type-only) |

**Exports:**
- Constants: `SOLVER_REGISTRY`

---

### `packages/physics/src/descriptors.ts` - The descriptors an adapter is built from (§37) and the §21 widening helpers

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEFAULT_GRAVITY_Y, FourError, SpaceMode` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/scene` | `Transform` |
| `@fourjs/core` | `DEFAULT_GRAVITY_Y` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `PhysicsMaterial` | Import (type-only) |
| `./shapes.js` | `CollisionShape` | Import (type-only) |
| `./types.js` | `AngularVelocityInput, BodyType, CCDMode, DeterminismLevel, PhysicsBodyHandle, PhysicsDimension, RotationInput, SleepingConfig, Vector3Input` | Import (type-only) |
| `./types.js` | `DEFAULT_SLEEPING_CONFIG` | Import |
| `./world-units.js` | `PhysicsWorldUnits` | Import (type-only) |

**Exports:**
- Interfaces: `RigidBodyDescriptor`, `ColliderDescriptor`, `JointLimits`, `AngularJointMotor`, `LinearJointMotor`, `SphericalJointLimits`, `JointDescriptorBase`, `FixedJointDescriptor`, `RevoluteJointDescriptor`, `PrismaticJointDescriptor`, `RopeJointDescriptor`, `SpringJointDescriptor`, `SphericalJointDescriptor`, `PhysicsWorldOptions`, `LocalPlane`
- Types: `JointType`, `ShippedJointType`, `StagedJointType`, `JointDescriptor`
- Functions: `jointTypeSupportsDimension`, `widenToVector3`, `resolveGravity`, `resolveRotation`, `resolveAngularVelocity`, `resolveSleepingConfig`
- Constants: `JOINT_TYPES`, `SHIPPED_JOINT_TYPES`, `SHIPPED_JOINT_TYPES_2D`, `SHIPPED_JOINT_TYPES_3D`, `STAGED_JOINT_TYPES`
- Re-exports: `DEFAULT_GRAVITY_Y`

---

### `packages/physics/src/physics-event-system.ts` - `PhysicsEventSystem` (§39 step 9, PH-21) — the optional occupant of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/motion` | `PRIORITY_EVENT_DISPATCH, SimulationSystem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./physics-system.js` | `PhysicsSystem` | Import (type-only) |
| `./world.js` | `PhysicsWorld` | Import (type-only) |

**Exports:**
- Classes: `PhysicsEventSystem`
- Interfaces: `PhysicsEventSystemOptions`

---

### `packages/physics/src/types.ts` - The physics vocabulary (§21, §22, §25, §31, §32, §33) and the opaque solver

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector2, Vector3` |

**Exports:**
- Interfaces: `SleepingConfig`, `PhysicsBodyHandle`, `PhysicsColliderHandle`, `PhysicsJointHandle`
- Types: `PhysicsDimension`, `BodyType`, `CCDMode`, `DeterminismLevel`, `CombineMode`, `Vector3Input`, `RotationInput`, `AngularVelocityInput`, `PhysicsHandle`
- Constants: `PHYSICS_DIMENSIONS`, `BODY_TYPES`, `CCD_MODES`, `DEFAULT_CCD_MODE`, `DEFAULT_ENABLED_CCD_MODE`, `DETERMINISM_LEVELS`, `DEFAULT_DETERMINISM_LEVEL`, `COMBINE_MODES`, `DEFAULT_SLEEPING_CONFIG`

---

### `packages/physics/src/stale-handle.ts` - §83's stale physics handle development warning (A-4/A-5).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV_WARNING_PREFIX, FourError, FourErrorCode` |

**Exports:**
- Types: `StalePhysicsHandleKind`
- Functions: `resetStaleHandleWarnings`, `rejectStalePhysicsHandle`

---

### `packages/physics/src/swept-character-controller.ts` - §12's **solver-backed** character controller — {@link SweptCharacterController}

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV_WARNING_PREFIX, FourError` |
| `@fourjs/core` | `Component, ComponentHost` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/motion` | `CharacterController, PRIORITY_KINEMATICS, FixedUpdateContext, SimulationSystem` |
| `@fourjs/scene` | `beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./queries.js` | `ALL_COLLISION_GROUPS` | Import |
| `./rigid-body.js` | `RigidBody` | Import (type-only) |
| `./shapes.js` | `CollisionShape` | Import (type-only) |
| `./types.js` | `PhysicsBodyHandle` | Import (type-only) |
| `./world.js` | `PhysicsWorld, WorldShapeCastHit` | Import (type-only) |

**Exports:**
- Classes: `SweptCharacterController`, `SweptCharacterSystem`
- Interfaces: `SweptCharacterControllerOptions`, `SweptCharacterSystemOptions`
- Constants: `DEFAULT_SLOPE_LIMIT`, `DEFAULT_STEP_HEIGHT`, `DEFAULT_SKIN_WIDTH`, `DEFAULT_GROUND_SNAP_DISTANCE`, `DEFAULT_MAX_SLIDES`, `DEFAULT_PUSH_MASS`, `DEFAULT_PUSH_IMPULSE_SCALE`

---

### `packages/physics/src/index.ts` - `@fourjs/physics` — the stable, solver-independent physics API (§101, Part IV).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./capabilities.js` | `SOLVER_REGISTRY` | Re-export |
| `./adapter.js` | `NO_TUNING_CAPABILITIES, resolveTuningCapabilities` | Re-export |
| `./body-access.js` | `missingSolverBodyTuning, missingSolverJointAccess, supportsSolverBodyTuning, supportsSolverJointAccess` | Re-export |
| `./collider.js` | `Collider` | Re-export |
| `./descriptors.js` | `DEFAULT_GRAVITY_Y, JOINT_TYPES, SHIPPED_JOINT_TYPES, SHIPPED_JOINT_TYPES_2D, SHIPPED_JOINT_TYPES_3D, STAGED_JOINT_TYPES, jointTypeSupportsDimension, resolveAngularVelocity, resolveGravity, resolveRotation, resolveSleepingConfig, widenToVector3` | Re-export |
| `./force-field.js` | `ForceFieldSystem` | Re-export |
| `./joints.js` | `BallJoint, FixedJoint, HingeJoint, Joint, PrismaticJoint, RevoluteJoint, RopeJoint, SliderJoint, SphericalJoint, SpringJoint, worldAnchorToLocal, worldAxisToLocal` | Re-export |
| `./physics-event-system.js` | `PhysicsEventSystem` | Re-export |
| `./physics-system.js` | `PhysicsSystem` | Re-export |
| `./stale-handle.js` | `rejectStalePhysicsHandle, resetStaleHandleWarnings` | Re-export |
| `./material.js` | `DEFAULT_DENSITY, DEFAULT_FRICTION, DEFAULT_FRICTION_COMBINE_MODE, DEFAULT_RESTITUTION, DEFAULT_RESTITUTION_COMBINE_MODE, PhysicsMaterial, combineFriction, combineRestitution, combineValues, resolveDensity` | Re-export |
| `./queries.js` | `ALL_COLLISION_GROUPS, passesQueryFilter, resolveQueryOptions, sortHitsByDistance` | Re-export |
| `./serializers.js` | `COLLIDER_SERIALIZER, RIGID_BODY_SERIALIZER, SWEPT_CHARACTER_CONTROLLER_SERIALIZER, deserializeCollisionShape, serializeCollisionShape` | Re-export |
| `./rigid-body.js` | `RigidBody` | Re-export |
| `./solver-registry.js` | `SolverRegistry, clearRegisteredSolvers, registerSolver, registeredSolvers, resolveSolver` | Re-export |
| `./shapes.js` | `COLLISION_SHAPE_TYPES_2D, COLLISION_SHAPE_TYPES_3D, COMPOSITE_COLLISION_SHAPE_TYPES, shapeIsConvex, shapeMaximumExtent, shapeSupportsDimension, validateCollisionShape, validateQueryShape` | Re-export |
| `./types.js` | `BODY_TYPES, CCD_MODES, COMBINE_MODES, DEFAULT_CCD_MODE, DEFAULT_DETERMINISM_LEVEL, DEFAULT_ENABLED_CCD_MODE, DEFAULT_SLEEPING_CONFIG, DETERMINISM_LEVELS, PHYSICS_DIMENSIONS` | Re-export |
| `./validation.js` | `validateAngularJointMotor, validateColliderDescriptor, validateInertiaTensor, validateJointBreakThreshold, validateJointDescriptor, validateJointLimits, validateLinearJointMotor, validateMass, validatePhysicsWorldOptions, validateRigidBodyDescriptor, validateSphericalJointLimits` | Re-export |
| `./swept-character-controller.js` | `DEFAULT_GROUND_SNAP_DISTANCE, DEFAULT_MAX_SLIDES, DEFAULT_PUSH_IMPULSE_SCALE, DEFAULT_PUSH_MASS, DEFAULT_SKIN_WIDTH, DEFAULT_SLOPE_LIMIT, DEFAULT_STEP_HEIGHT, SweptCharacterController, SweptCharacterSystem` | Re-export |
| `./local-plane.js` | `DEFAULT_LOCAL_PLANE, isDefaultLocalPlane, planeToWorld, planeToWorldVec, resolveLocalPlane, worldToPlane, worldToPlaneVec` | Re-export |
| `./world-units.js` | `fromSiLength, fromSiMass, resolvePhysicsWorldUnits, toSiLength, toSiMass` | Re-export |
| `./world.js` | `POSE_TARGET_CAPTURE_PRIORITY, PhysicsWorld, createPoseTargetCaptureSystem` | Re-export |
| `./resource-memory.js` | `liveSolverBodyCount, liveSolverColliderCount, liveSolverHandleCount, liveSolverJointCount` | Re-export |
| `./adapter.js` | `PhysicsCapabilities, PhysicsQueryCapabilities, PhysicsEventInterest, PhysicsSolverAdapter, PhysicsTuningCapabilities` | Re-export (type-only) |
| `./body-access.js` | `SolverBodyAccess, SolverBodyTuningAccess, SolverJointAccess, SolverJointMotor` | Re-export (type-only) |
| `./collider.js` | `ColliderEventMap, ColliderOptions, ColliderTriggerEvent, RigidBodyCollisionEvent` | Re-export (type-only) |
| `./descriptors.js` | `AngularJointMotor, ColliderDescriptor, FixedJointDescriptor, JointDescriptor, JointDescriptorBase, JointLimits, JointType, LinearJointMotor, LocalPlane, PhysicsWorldOptions, PrismaticJointDescriptor, RevoluteJointDescriptor, RigidBodyDescriptor, RopeJointDescriptor, ShippedJointType, SphericalJointDescriptor, SphericalJointLimits, SpringJointDescriptor, StagedJointType` | Re-export (type-only) |
| `./events.js` | `CollisionEvent, CollisionPhase, ContactPoint, JointBreakEvent, JointPhase, PhysicsEvent, PhysicsEventType, SleepEvent, SleepPhase, TriggerEvent, TriggerPhase` | Re-export (type-only) |
| `./force-field.js` | `ForceField, ForceFieldAddOptions, ForceFieldEntry, ForceFieldSystemOptions, ForceFieldUnits` | Re-export (type-only) |
| `./joints.js` | `HingeJointOptions, JointBinding, JointBreakPayload, JointCommands, JointEventMap, JointOptions, RopeJointOptions, SliderJointOptions, SphericalJointOptions, SpringJointOptions` | Re-export (type-only) |
| `./material.js` | `PhysicsMaterialOptions` | Re-export (type-only) |
| `./physics-event-system.js` | `PhysicsEventSystemOptions` | Re-export (type-only) |
| `./physics-system.js` | `PhysicsSystemOptions` | Re-export (type-only) |
| `./stale-handle.js` | `StalePhysicsHandleKind` | Re-export (type-only) |
| `./queries.js` | `OverlapHit, OverlapQuery, PointHit, PointQuery, QueryCandidate, QueryFilter, QueryHit, QueryHitMode, QueryOptions, RaycastHit, RaycastQuery, ResolvedQueryOptions, ShapeCastHit, ShapeCastQuery` | Re-export (type-only) |
| `./serializers.js` | `ColliderDocument, PhysicsMaterialDocument, RigidBodyDocument` | Re-export (type-only) |
| `./rigid-body.js` | `BlendWeights, PointLoad, RigidBodyCommands, RigidBodyEventMap, RigidBodySleepEvent, SleepCommand, TorqueInput` | Re-export (type-only) |
| `./solver-registry.js` | `SolverName, SolverRegistration, SolverRejectionReason, SolverRejectionReport, SolverResolveOptions, SolverSelection` | Re-export (type-only) |
| `./shapes.js` | `BoxShape, CapsuleShape, ChainShape, CircleShape, CollisionShape, CollisionShape2D, CollisionShape3D, CollisionShapeType, ConeShape, ConvexHullShape, CylinderShape, HeightFieldShape, PolygonShape, PolylineShape, RectangleShape, SphereShape, TriangleMeshShape` | Re-export (type-only) |
| `./types.js` | `AngularVelocityInput, BodyType, CCDMode, CombineMode, DeterminismLevel, PhysicsBodyHandle, PhysicsColliderHandle, PhysicsDimension, PhysicsHandle, PhysicsJointHandle, RotationInput, SleepingConfig, Vector3Input` | Re-export (type-only) |
| `./swept-character-controller.js` | `SweptCharacterControllerOptions, SweptCharacterSystemOptions` | Re-export (type-only) |
| `./local-plane.js` | `ResolvedLocalPlane` | Re-export (type-only) |
| `./world-units.js` | `PhysicsWorldUnits` | Re-export (type-only) |
| `./world.js` | `ActiveBodyVisitor, BodyControlModeOptions, PhysicsSnapshot, PhysicsSnapshotConfiguration, PhysicsWorldAdapter, PhysicsWorldInit, PoseTargetCaptureSystemOptions, WorldOverlapHit, WorldPhysicsEvent, WorldPointHit, WorldQueryHit, WorldRaycastHit, WorldShapeCastHit` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `SOLVER_REGISTRY`, `NO_TUNING_CAPABILITIES`, `resolveTuningCapabilities`, `missingSolverBodyTuning`, `missingSolverJointAccess`, `supportsSolverBodyTuning`, `supportsSolverJointAccess`, `Collider`, `DEFAULT_GRAVITY_Y`, `JOINT_TYPES`, `SHIPPED_JOINT_TYPES`, `SHIPPED_JOINT_TYPES_2D`, `SHIPPED_JOINT_TYPES_3D`, `STAGED_JOINT_TYPES`, `jointTypeSupportsDimension`, `resolveAngularVelocity`, `resolveGravity`, `resolveRotation`, `resolveSleepingConfig`, `widenToVector3`, `ForceFieldSystem`, `BallJoint`, `FixedJoint`, `HingeJoint`, `Joint`, `PrismaticJoint`, `RevoluteJoint`, `RopeJoint`, `SliderJoint`, `SphericalJoint`, `SpringJoint`, `worldAnchorToLocal`, `worldAxisToLocal`, `PhysicsEventSystem`, `PhysicsSystem`, `rejectStalePhysicsHandle`, `resetStaleHandleWarnings`, `DEFAULT_DENSITY`, `DEFAULT_FRICTION`, `DEFAULT_FRICTION_COMBINE_MODE`, `DEFAULT_RESTITUTION`, `DEFAULT_RESTITUTION_COMBINE_MODE`, `PhysicsMaterial`, `combineFriction`, `combineRestitution`, `combineValues`, `resolveDensity`, `ALL_COLLISION_GROUPS`, `passesQueryFilter`, `resolveQueryOptions`, `sortHitsByDistance`, `COLLIDER_SERIALIZER`, `RIGID_BODY_SERIALIZER`, `SWEPT_CHARACTER_CONTROLLER_SERIALIZER`, `deserializeCollisionShape`, `serializeCollisionShape`, `RigidBody`, `SolverRegistry`, `clearRegisteredSolvers`, `registerSolver`, `registeredSolvers`, `resolveSolver`, `COLLISION_SHAPE_TYPES_2D`, `COLLISION_SHAPE_TYPES_3D`, `COMPOSITE_COLLISION_SHAPE_TYPES`, `shapeIsConvex`, `shapeMaximumExtent`, `shapeSupportsDimension`, `validateCollisionShape`, `validateQueryShape`, `BODY_TYPES`, `CCD_MODES`, `COMBINE_MODES`, `DEFAULT_CCD_MODE`, `DEFAULT_DETERMINISM_LEVEL`, `DEFAULT_ENABLED_CCD_MODE`, `DEFAULT_SLEEPING_CONFIG`, `DETERMINISM_LEVELS`, `PHYSICS_DIMENSIONS`, `validateAngularJointMotor`, `validateColliderDescriptor`, `validateInertiaTensor`, `validateJointBreakThreshold`, `validateJointDescriptor`, `validateJointLimits`, `validateLinearJointMotor`, `validateMass`, `validatePhysicsWorldOptions`, `validateRigidBodyDescriptor`, `validateSphericalJointLimits`, `DEFAULT_GROUND_SNAP_DISTANCE`, `DEFAULT_MAX_SLIDES`, `DEFAULT_PUSH_IMPULSE_SCALE`, `DEFAULT_PUSH_MASS`, `DEFAULT_SKIN_WIDTH`, `DEFAULT_SLOPE_LIMIT`, `DEFAULT_STEP_HEIGHT`, `SweptCharacterController`, `SweptCharacterSystem`, `DEFAULT_LOCAL_PLANE`, `isDefaultLocalPlane`, `planeToWorld`, `planeToWorldVec`, `resolveLocalPlane`, `worldToPlane`, `worldToPlaneVec`, `fromSiLength`, `fromSiMass`, `resolvePhysicsWorldUnits`, `toSiLength`, `toSiMass`, `POSE_TARGET_CAPTURE_PRIORITY`, `PhysicsWorld`, `createPoseTargetCaptureSystem`, `liveSolverBodyCount`, `liveSolverColliderCount`, `liveSolverHandleCount`, `liveSolverJointCount`, `PhysicsCapabilities`, `PhysicsQueryCapabilities`, `PhysicsEventInterest`, `PhysicsSolverAdapter`, `PhysicsTuningCapabilities`, `SolverBodyAccess`, `SolverBodyTuningAccess`, `SolverJointAccess`, `SolverJointMotor`, `ColliderEventMap`, `ColliderOptions`, `ColliderTriggerEvent`, `RigidBodyCollisionEvent`, `AngularJointMotor`, `ColliderDescriptor`, `FixedJointDescriptor`, `JointDescriptor`, `JointDescriptorBase`, `JointLimits`, `JointType`, `LinearJointMotor`, `LocalPlane`, `PhysicsWorldOptions`, `PrismaticJointDescriptor`, `RevoluteJointDescriptor`, `RigidBodyDescriptor`, `RopeJointDescriptor`, `ShippedJointType`, `SphericalJointDescriptor`, `SphericalJointLimits`, `SpringJointDescriptor`, `StagedJointType`, `CollisionEvent`, `CollisionPhase`, `ContactPoint`, `JointBreakEvent`, `JointPhase`, `PhysicsEvent`, `PhysicsEventType`, `SleepEvent`, `SleepPhase`, `TriggerEvent`, `TriggerPhase`, `ForceField`, `ForceFieldAddOptions`, `ForceFieldEntry`, `ForceFieldSystemOptions`, `ForceFieldUnits`, `HingeJointOptions`, `JointBinding`, `JointBreakPayload`, `JointCommands`, `JointEventMap`, `JointOptions`, `RopeJointOptions`, `SliderJointOptions`, `SphericalJointOptions`, `SpringJointOptions`, `PhysicsMaterialOptions`, `PhysicsEventSystemOptions`, `PhysicsSystemOptions`, `StalePhysicsHandleKind`, `OverlapHit`, `OverlapQuery`, `PointHit`, `PointQuery`, `QueryCandidate`, `QueryFilter`, `QueryHit`, `QueryHitMode`, `QueryOptions`, `RaycastHit`, `RaycastQuery`, `ResolvedQueryOptions`, `ShapeCastHit`, `ShapeCastQuery`, `ColliderDocument`, `PhysicsMaterialDocument`, `RigidBodyDocument`, `BlendWeights`, `PointLoad`, `RigidBodyCommands`, `RigidBodyEventMap`, `RigidBodySleepEvent`, `SleepCommand`, `TorqueInput`, `SolverName`, `SolverRegistration`, `SolverRejectionReason`, `SolverRejectionReport`, `SolverResolveOptions`, `SolverSelection`, `BoxShape`, `CapsuleShape`, `ChainShape`, `CircleShape`, `CollisionShape`, `CollisionShape2D`, `CollisionShape3D`, `CollisionShapeType`, `ConeShape`, `ConvexHullShape`, `CylinderShape`, `HeightFieldShape`, `PolygonShape`, `PolylineShape`, `RectangleShape`, `SphereShape`, `TriangleMeshShape`, `AngularVelocityInput`, `BodyType`, `CCDMode`, `CombineMode`, `DeterminismLevel`, `PhysicsBodyHandle`, `PhysicsColliderHandle`, `PhysicsDimension`, `PhysicsHandle`, `PhysicsJointHandle`, `RotationInput`, `SleepingConfig`, `Vector3Input`, `SweptCharacterControllerOptions`, `SweptCharacterSystemOptions`, `ResolvedLocalPlane`, `PhysicsWorldUnits`, `ActiveBodyVisitor`, `BodyControlModeOptions`, `PhysicsSnapshot`, `PhysicsSnapshotConfiguration`, `PhysicsWorldAdapter`, `PhysicsWorldInit`, `PoseTargetCaptureSystemOptions`, `WorldOverlapHit`, `WorldPhysicsEvent`, `WorldPointHit`, `WorldQueryHit`, `WorldRaycastHit`, `WorldShapeCastHit`

---

### `packages/physics/src/material.ts` - Physics materials and the §25 combination rules.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./types.js` | `CombineMode` | Import (type-only) |

**Exports:**
- Classes: `PhysicsMaterial`
- Interfaces: `PhysicsMaterialOptions`
- Functions: `combineValues`, `combineFriction`, `combineRestitution`, `resolveDensity`
- Constants: `DEFAULT_FRICTION`, `DEFAULT_RESTITUTION`, `DEFAULT_DENSITY`, `DEFAULT_FRICTION_COMBINE_MODE`, `DEFAULT_RESTITUTION_COMBINE_MODE`

---

### `packages/physics/src/queries.ts` - Spatial queries (§30) — options, filter semantics, and result shapes.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shapes.js` | `CollisionShape` | Import (type-only) |
| `./types.js` | `PhysicsBodyHandle, PhysicsColliderHandle, RotationInput, Vector3Input` | Import (type-only) |

**Exports:**
- Interfaces: `QueryFilter`, `QueryOptions`, `ResolvedQueryOptions`, `QueryCandidate`, `RaycastQuery`, `ShapeCastQuery`, `OverlapQuery`, `PointQuery`, `QueryHit`, `RaycastHit`, `ShapeCastHit`, `PointHit`
- Types: `QueryHitMode`, `OverlapHit`
- Functions: `resolveQueryOptions`, `passesQueryFilter`, `sortHitsByDistance`
- Constants: `ALL_COLLISION_GROUPS`

---

### `packages/physics/src/world.ts` - `PhysicsWorld` (§20, §30, §32, §33, §34, §37, §39, §42, §43) — the object an

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEFAULT_SPACE_MODE, DEV_WARNING_PREFIX, FourError, isSimulationSpaceMode` |
| `@fourjs/math` | `Quaternion, Vector2, Vector3` |
| `@fourjs/motion` | `PRIORITY_ANIMATION_TARGETS, SimulationSystem` |
| `@fourjs/scene` | `PoseTarget, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict, Node, PoseBuffer, TransformAuthority` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./applied-force-frame.js` | `AppliedForceFrame` | Import |
| `./adapter.js` | `PhysicsSolverAdapter, PhysicsTuningCapabilities` | Import (type-only) |
| `./adapter.js` | `resolveTuningCapabilities` | Import |
| `./body-access.js` | `SolverBodyAccess, SolverBodyTuningAccess, SolverJointAccess` | Import (type-only) |
| `./body-access.js` | `missingSolverJointAccess, supportsSolverBodyTuning, supportsSolverJointAccess` | Import |
| `./collider.js` | `Collider` | Import |
| `./collider.js` | `ColliderTriggerEvent, RigidBodyCollisionEvent` | Import (type-only) |
| `./descriptors.js` | `PhysicsWorldOptions, RigidBodyDescriptor` | Import (type-only) |
| `./descriptors.js` | `resolveAngularVelocity, resolveGravity, resolveRotation, resolveSleepingConfig, widenToVector3` | Import |
| `./local-plane.js` | `planeToWorld, planeToWorldVec, resolveLocalPlane, worldToPlane, worldToPlaneVec, ResolvedLocalPlane` | Import |
| `./world-units.js` | `fromSiLength, fromSiMass, resolvePhysicsWorldUnits, toSiLength, toSiMass, PhysicsWorldUnits` | Import |
| `./events.js` | `JointBreakEvent, PhysicsEvent` | Import (type-only) |
| `./joints.js` | `Joint, JointBinding, JointBreakPayload` | Import (type-only) |
| `./joints.js` | `bindJoint, clearJointCommands, readJointAnchors, readJointLimits, readJointMotor, setJointBroken, unbindJoint, worldAnchorToLocal, worldAxisToLocal` | Import |
| `./queries.js` | `OverlapQuery, PointQuery, QueryOptions, RaycastQuery, ShapeCastQuery` | Import (type-only) |
| `./rigid-body.js` | `BlendWeights, RigidBodySleepEvent` | Import (type-only) |
| `./rigid-body.js` | `RIGID_BODY_CCD_DIRTY, RIGID_BODY_DAMPING_DIRTY, RIGID_BODY_GRAVITY_SCALE_DIRTY, RIGID_BODY_MASS_PROPERTIES_DIRTY, RigidBody, clearRigidBodyCommands, drainRigidBodySolverWrites, setRigidBodyDerivedMass, setRigidBodyRegistered, setRigidBodySleeping, setRigidBodyType` | Import |
| `./shapes.js` | `CollisionShape` | Import (type-only) |
| `./shapes.js` | `shapeMaximumExtent` | Import |
| `./solver-registry.js` | `SolverRegistry, SolverRejectionReport, SolverSelection` | Import (type-only) |
| `./solver-registry.js` | `resolveSolver` | Import |
| `./types.js` | `AngularVelocityInput, BodyType, DeterminismLevel, PhysicsBodyHandle, PhysicsColliderHandle, PhysicsDimension, PhysicsJointHandle, RotationInput, SleepingConfig, Vector3Input` | Import (type-only) |
| `./types.js` | `DEFAULT_DETERMINISM_LEVEL, DEFAULT_SLEEPING_CONFIG, DETERMINISM_LEVELS` | Import |
| `./validation.js` | `validateJointDescriptor, validateMass, validatePhysicsWorldOptions` | Import |
| `./resource-memory.js` | `noteSolverBody, noteSolverCollider, noteSolverJoint` | Import |

**Exports:**
- Classes: `PhysicsWorld`
- Interfaces: `PhysicsWorldInit`, `WorldQueryHit`, `WorldRaycastHit`, `WorldShapeCastHit`, `WorldPointHit`, `PhysicsSnapshot`, `PhysicsSnapshotConfiguration`, `BodyControlModeOptions`, `PoseTargetCaptureSystemOptions`
- Types: `PhysicsWorldAdapter`, `ActiveBodyVisitor`, `WorldOverlapHit`, `WorldPhysicsEvent`
- Functions: `createPoseTargetCaptureSystem`
- Constants: `POSE_TARGET_CAPTURE_PRIORITY`

---

### `packages/physics/src/resource-memory.ts` - §83 resource accounting for solver handles — how many bodies, colliders,

**Exports:**
- Functions: `noteSolverBody`, `noteSolverCollider`, `noteSolverJoint`, `liveSolverBodyCount`, `liveSolverColliderCount`, `liveSolverJointCount`, `liveSolverHandleCount`

---

### `packages/physics/src/shapes.ts` - Collision shapes (§24) and their §85 parameter validation.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Vector2, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./types.js` | `PhysicsDimension` | Import (type-only) |

**Exports:**
- Interfaces: `CircleShape`, `RectangleShape`, `CapsuleShape`, `PolygonShape`, `PolylineShape`, `ChainShape`, `SphereShape`, `BoxShape`, `CylinderShape`, `ConeShape`, `ConvexHullShape`, `TriangleMeshShape`, `HeightFieldShape`
- Types: `CollisionShape2D`, `CollisionShape3D`, `CollisionShape`, `CollisionShapeType`
- Functions: `shapeIsConvex`, `shapeSupportsDimension`, `shapeMaximumExtent`, `validateQueryShape`, `validateCollisionShape`
- Constants: `COLLISION_SHAPE_TYPES_2D`, `COLLISION_SHAPE_TYPES_3D`, `COMPOSITE_COLLISION_SHAPE_TYPES`, `MAXIMUM_SHAPE_POINTS`

---

### `packages/physics/src/rigid-body.ts` - The `RigidBody` component (§6a, §23) and its §26 force/impulse command

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEFAULT_SPACE_MODE, DEV_WARNING_PREFIX, EventEmitter, FourError, Component, ComponentHost, SpaceMode` |
| `@fourjs/math` | `Matrix3, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./descriptors.js` | `RigidBodyDescriptor` | Import (type-only) |
| `./descriptors.js` | `resolveAngularVelocity, resolveRotation, widenToVector3` | Import |
| `./events.js` | `SleepEvent` | Import (type-only) |
| `./types.js` | `BodyType, CCDMode, PhysicsDimension, Vector3Input` | Import (type-only) |
| `./types.js` | `DEFAULT_CCD_MODE, DEFAULT_ENABLED_CCD_MODE` | Import |
| `./validation.js` | `validateMass, validateRigidBodyDescriptor` | Import |

**Exports:**
- Classes: `RigidBody`
- Interfaces: `BlendWeights`, `PointLoad`, `RigidBodyCommands`, `RigidBodyEventMap`
- Types: `TorqueInput`, `SleepCommand`, `RigidBodySleepEvent`
- Functions: `clearRigidBodyCommands`, `setRigidBodyRegistered`, `drainRigidBodySolverWrites`, `setRigidBodyType`, `setRigidBodyDerivedMass`, `setRigidBodySleeping`
- Constants: `RIGID_BODY_MASS_PROPERTIES_DIRTY`, `RIGID_BODY_DAMPING_DIRTY`, `RIGID_BODY_GRAVITY_SCALE_DIRTY`, `RIGID_BODY_CCD_DIRTY`

---

### `packages/physics/src/adapter.ts` - The solver adapter contract (§37) — the seam every physics backend

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./descriptors.js` | `ColliderDescriptor, JointDescriptor, PhysicsWorldOptions, RigidBodyDescriptor` | Import (type-only) |
| `./events.js` | `PhysicsEvent` | Import (type-only) |
| `./queries.js` | `OverlapHit, OverlapQuery, PointHit, PointQuery, RaycastHit, RaycastQuery, ShapeCastHit, ShapeCastQuery` | Import (type-only) |
| `./types.js` | `CCDMode, DeterminismLevel, PhysicsBodyHandle, PhysicsColliderHandle, PhysicsDimension, PhysicsJointHandle` | Import (type-only) |

**Exports:**
- Interfaces: `PhysicsQueryCapabilities`, `PhysicsTuningCapabilities`, `PhysicsCapabilities`, `PhysicsEventInterest`, `PhysicsSolverAdapter`
- Functions: `resolveTuningCapabilities`
- Constants: `NO_TUNING_CAPABILITIES`

---

### `packages/physics/src/local-plane.ts` - §21's `"local-plane"` simulation frame (PH-12 remainder).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./descriptors.js` | `widenToVector3, LocalPlane` | Import |

**Exports:**
- Interfaces: `ResolvedLocalPlane`
- Functions: `isDefaultLocalPlane`, `resolveLocalPlane`, `planeToWorld`, `worldToPlane`, `planeToWorldVec`, `worldToPlaneVec`
- Constants: `DEFAULT_LOCAL_PLANE`

---

### `packages/physics/src/solver-registry.ts` - The §37 solver registry — how `solver: "auto"` becomes an adapter without

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./adapter.js` | `PhysicsSolverAdapter` | Import (type-only) |
| `./descriptors.js` | `PhysicsWorldOptions` | Import (type-only) |
| `./types.js` | `DeterminismLevel` | Import (type-only) |
| `./types.js` | `DEFAULT_DETERMINISM_LEVEL, DETERMINISM_LEVELS` | Import |
| `./world.js` | `PhysicsWorldAdapter` | Import (type-only) |

**Exports:**
- Classes: `SolverRegistry`
- Interfaces: `SolverRegistration`, `SolverRejectionReport`, `SolverResolveOptions`
- Types: `SolverName`, `SolverSelection`, `SolverRejectionReason`
- Functions: `registerSolver`, `registeredSolvers`, `clearRegisteredSolvers`, `resolveSolver`

---

### `packages/physics/src/events.ts` - Collision, trigger, and sleep event payloads (§29, §32, §37).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./types.js` | `PhysicsBodyHandle, PhysicsColliderHandle, PhysicsJointHandle` | Import (type-only) |

**Exports:**
- Interfaces: `ContactPoint`, `CollisionEvent`, `TriggerEvent`, `SleepEvent`, `JointBreakEvent`
- Types: `CollisionPhase`, `TriggerPhase`, `SleepPhase`, `JointPhase`, `PhysicsEventType`, `PhysicsEvent`

---

### `packages/physics/src/validation.ts` - Descriptor validation (§85), for the physics half of the checklist.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./descriptors.js` | `AngularJointMotor, ColliderDescriptor, JointDescriptor, JointLimits, LinearJointMotor, PhysicsWorldOptions, RigidBodyDescriptor, ShippedJointType, SphericalJointLimits` | Import (type-only) |
| `./descriptors.js` | `JOINT_TYPES, SHIPPED_JOINT_TYPES, STAGED_JOINT_TYPES, jointTypeSupportsDimension, resolveGravity, resolveRotation` | Import |
| `./shapes.js` | `validateCollisionShape` | Import |
| `./types.js` | `BodyType, PhysicsDimension, Vector3Input` | Import (type-only) |
| `./types.js` | `BODY_TYPES, CCD_MODES, DEFAULT_ENABLED_CCD_MODE, DETERMINISM_LEVELS, PHYSICS_DIMENSIONS` | Import |

**Exports:**
- Functions: `validateMass`, `validateInertiaTensor`, `validateRigidBodyDescriptor`, `validateColliderDescriptor`, `validateJointLimits`, `validateSphericalJointLimits`, `validateAngularJointMotor`, `validateLinearJointMotor`, `validateJointBreakThreshold`, `validateJointDescriptor`, `validatePhysicsWorldOptions`

---

### `packages/physics/src/body-access.ts` - Per-handle access to a solver's bodies — the seam §37's two `sync*` methods

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./types.js` | `AngularVelocityInput, BodyType, CCDMode, PhysicsBodyHandle, PhysicsColliderHandle, PhysicsJointHandle, RotationInput, Vector3Input` | Import (type-only) |

**Exports:**
- Interfaces: `SolverBodyAccess`, `SolverBodyTuningAccess`, `SolverJointMotor`, `SolverJointAccess`
- Functions: `supportsSolverJointAccess`, `missingSolverJointAccess`, `supportsSolverBodyTuning`, `missingSolverBodyTuning`

---

### `packages/physics/src/physics-system.ts` - `PhysicsSystem` (§39 step 6, plan P5-2) — the `SimulationSystem` that steps

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/motion` | `PRIORITY_PHYSICS_SOLVE, FixedUpdateContext, SimulationSystem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./world.js` | `PhysicsWorld` | Import (type-only) |

**Exports:**
- Classes: `PhysicsSystem`
- Interfaces: `PhysicsSystemOptions`

---

### `packages/physics/src/world-units.ts` - §40 scale factors a {@link PhysicsWorld} may apply at the authoring boundary.

**Exports:**
- Interfaces: `PhysicsWorldUnits`
- Functions: `resolvePhysicsWorldUnits`, `toSiLength`, `fromSiLength`, `toSiMass`, `fromSiMass`

---

### `packages/physics/src/collider.ts` - The `Collider` component (§6a, §24) and its §25 effective-material

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter, FourError, Component, ComponentHost` |
| `@fourjs/scene` | `Node, Transform, assertLayerMask, LayerMask` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./descriptors.js` | `ColliderDescriptor` | Import (type-only) |
| `./events.js` | `CollisionEvent, TriggerEvent` | Import (type-only) |
| `./material.js` | `PhysicsMaterial` | Import (type-only) |
| `./material.js` | `DEFAULT_FRICTION, DEFAULT_RESTITUTION, resolveDensity` | Import |
| `./queries.js` | `ALL_COLLISION_GROUPS` | Import |
| `./rigid-body.js` | `RigidBody` | Import |
| `./shapes.js` | `CollisionShape` | Import (type-only) |
| `./shapes.js` | `shapeSupportsDimension, validateCollisionShape` | Import |
| `./types.js` | `PhysicsBodyHandle, PhysicsDimension` | Import (type-only) |
| `./validation.js` | `validateColliderDescriptor` | Import |

**Exports:**
- Classes: `Collider`
- Interfaces: `ColliderEventMap`
- Types: `ColliderOptions`, `ColliderTriggerEvent`, `RigidBodyCollisionEvent`

---

### `packages/physics/src/force-field.ts` - §27 force fields for rigid bodies, through §26's force API (PH-8,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV_WARNING_PREFIX` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/motion` | `PRIORITY_FORCES, FixedUpdateContext, SimulationSystem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./rigid-body.js` | `RigidBody` | Import (type-only) |
| `./world.js` | `PhysicsWorld` | Import (type-only) |

**Exports:**
- Classes: `ForceFieldSystem`
- Interfaces: `ForceField`, `ForceFieldAddOptions`, `ForceFieldEntry`, `ForceFieldSystemOptions`
- Types: `ForceFieldUnits`

---

### `packages/physics/src/joints.ts` - The §28 joint classes — `FixedJoint`, `HingeJoint`, `SliderJoint`,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter, FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./body-access.js` | `SolverJointMotor` | Import (type-only) |
| `./descriptors.js` | `AngularJointMotor, FixedJointDescriptor, JointDescriptor, JointDescriptorBase, JointLimits, LinearJointMotor, PrismaticJointDescriptor, RevoluteJointDescriptor, RopeJointDescriptor, ShippedJointType, SphericalJointDescriptor, SphericalJointLimits, SpringJointDescriptor` | Import (type-only) |
| `./descriptors.js` | `widenToVector3` | Import |
| `./events.js` | `JointBreakEvent` | Import (type-only) |
| `./rigid-body.js` | `RigidBody` | Import (type-only) |
| `./types.js` | `PhysicsBodyHandle, PhysicsDimension, Vector3Input` | Import (type-only) |
| `./validation.js` | `validateAngularJointMotor, validateJointBreakThreshold, validateJointLimits, validateLinearJointMotor, validateSphericalJointLimits` | Import |

**Exports:**
- Classes: `FixedJoint`, `HingeJoint`, `SliderJoint`, `RopeJoint`, `SpringJoint`, `SphericalJoint`
- Interfaces: `JointEventMap`, `JointBinding`, `JointCommands`, `JointOptions`, `HingeJointOptions`, `SliderJointOptions`, `RopeJointOptions`, `SpringJointOptions`, `SphericalJointOptions`
- Types: `JointBreakPayload`, `RevoluteJoint`, `PrismaticJoint`, `BallJoint`
- Functions: `worldAnchorToLocal`, `worldAxisToLocal`, `bindJoint`, `unbindJoint`, `setJointBroken`, `clearJointCommands`, `readJointAnchors`, `readJointLimits`, `readJointMotor`
- Constants: `RevoluteJoint`, `PrismaticJoint`, `BallJoint`

---

<a id="packages-geometry-dependencies"></a>

## Packages/geometry Dependencies

### `packages/geometry/src/decal.ts` - Projects a decal onto the base triangles of a mesh. Clips against all six

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Interfaces: `DecalGeometryOptions`
- Functions: `decalGeometry`

---

### `packages/geometry/src/svg-path.ts` - §50's *"SVG import/export compatibility"*, at the **path-data tier**: the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path.js` | `Path, advance, arcPoint, newCursor, PathArcCommand, PathCursor` | Import |

**Exports:**
- Interfaces: `SvgPathFormatOptions`, `SvgPathParseOptions`
- Functions: `parseSvgPathData`, `formatSvgPathData`
- Constants: `DEFAULT_MAXIMUM_PATH_DATA_LENGTH`

---

### `packages/geometry/src/morph-colors.ts` - morph-colors module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute` | Import (type-only) |
| `./buffer-geometry.js` | `MAX_MORPH_TARGETS, BufferGeometry` | Import |

**Exports:**
- Functions: `setMorphColorTargets`

---

### `packages/geometry/src/box-lines.ts` - box-lines module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives.js` | `BoxGeometryOptions` | Import (type-only) |
| `./primitive-support.js` | `requirePositive, requireSegments` | Import |

**Exports:**
- Interfaces: `BoxLineOptions`
- Functions: `boxLineGeometry`

---

### `packages/geometry/src/svg-gradient.ts` - svg-gradient module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./svg-inline-style.js` | `applySvgInlineStyle` | Import |

**Exports:**
- Classes: `SvgGradientDefinition`
- Interfaces: `SvgGradientStop`
- Types: `SvgGradient`
- Functions: `resolveSvgGradients`, `svgGradientPaint`

---

### `packages/geometry/src/path-spline.ts` - Appends a uniform Catmull–Rom spline through the supplied knots, starting at

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path.js` | `advance, newCursor, Path` | Import |
| `./tessellation.js` | `Point2D` | Import (type-only) |

**Exports:**
- Functions: `appendPathSpline`

---

### `packages/geometry/src/meshlets.ts` - meshlets module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box3, Vector3, Sphere` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./primitive-support.js` | `createIndices, IndexArray` | Import |

**Exports:**
- Interfaces: `MeshletRange`, `MeshletSet`
- Functions: `buildMeshlets`, `clusterMeshletIndices`

---

### `packages/geometry/src/rounded-box.ts` - UV distance from the start of an axis-aligned face, through the arc and flat span.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, requirePositive, requireSegments, requireNonNegative` | Import |
| `./primitives.js` | `boxGeometry, BoxGeometryOptions` | Import |

**Exports:**
- Interfaces: `RoundedBoxGeometryOptions`
- Functions: `roundedBoxGeometry`

---

### `packages/geometry/src/curve-tube.ts` - curve-tube module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `computePathFrames, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, requireSegments` | Import |
| `./projected-extrusion.js` | `ExtrusionPath` | Import (type-only) |

**Exports:**
- Functions: `curveTubeGeometry`

---

### `packages/geometry/src/dashed-line.ts` - dashed-line module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Interfaces: `DashedLineOptions`
- Functions: `dashedLineGeometry`

---

### `packages/geometry/src/svg-document.ts` - §50's SVG **document** tier: a small XML tokenizer that turns `<svg>`

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./tessellation.js` | `StrokeLineCap, StrokeLineJoin` | Import (type-only) |
| `./svg-inline-style.js` | `applySvgStylesheet, readSvgStylesheet` | Import |
| `./svg-gradient.js` | `SvgGradientDefinition, resolveSvgGradients, SvgGradient` | Import |
| `./path.js` | `Path, FillRule` | Import |
| `./svg-path.js` | `DEFAULT_MAXIMUM_PATH_DATA_LENGTH, parseSvgPathData, SvgPathParseOptions` | Import |

**Exports:**
- Interfaces: `SvgDocumentParseOptions`, `SvgViewBox`, `SvgStrokeStyle`, `SvgDocumentPath`, `SvgDocument`
- Functions: `parseSvgDocument`, `parseTransform`
- Constants: `DEFAULT_MAXIMUM_SVG_DOCUMENT_LENGTH`

---

### `packages/geometry/src/fill-work.ts` - Operation counting for {@link Path.fillRings} — internal test instrumentation

**Exports:**
- Interfaces: `FillRingsWork`
- Functions: `countFillPoint`, `countFillVertexPair`, `countFillRetraceCheck`, `countFillRingPairCheck`, `countFillCorner`, `countFillPairCheck`, `countFillPredicate`, `countFillBandEdge`, `countFillTileOp`, `measureFillRingsWork`

---

### `packages/geometry/src/stl-export.ts` - stl-export module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-export-ranges.js` | `meshExportRanges` | Import |
| `./buffer-geometry.js` | `BufferGeometry, GeometryGroup` | Import (type-only) |

**Exports:**
- Interfaces: `StlMesh`
- Functions: `exportBinaryStl`, `exportAsciiStl`

---

### `packages/geometry/src/forest-placement.ts` - forest-placement module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `createMulberry32, improvedNoise, Matrix4, Quaternion, Vector3` |

**Exports:**
- Interfaces: `ForestTerrain`, `ForestPlacementOptions`, `ForestPlacement`
- Functions: `placeForest`

---

### `packages/geometry/src/obj-export.ts` - Writes Wavefront OBJ text for indexed or unindexed triangle, line and point meshes.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Vector3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-export-ranges.js` | `meshExportRanges` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Interfaces: `ObjMesh`
- Functions: `exportObj`

---

### `packages/geometry/src/extract-path-shapes.ts` - extract-path-shapes module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./contour-area.js` | `doubleSignedArea` | Import |
| `./path.js` | `groupPathRings, Path, PathFillRings` | Import |
| `./path-points.js` | `samplePathContours` | Import |
| `./tessellation.js` | `Point2D` | Import (type-only) |

**Exports:**
- Functions: `extractPathShapes`

---

### `packages/geometry/src/unsigned-normal.ts` - unsigned-normal module

**Exports:**
- Types: `UnsignedNormalEncoding`
- Functions: `packUnsignedNormals`, `unpackUnsignedNormals`

---

### `packages/geometry/src/sculpt-smooth.ts` - sculpt-smooth module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Functions: `smoothSculptVertices`

---

### `packages/geometry/src/meshlet-lods.ts` - meshlet-lods module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryStreams` | Import |
| `./merge-vertices.js` | `mergeVertices` | Import |
| `./meshlets.js` | `clusterMeshletIndices, MeshletSet` | Import |
| `./primitive-support.js` | `createIndices` | Import |
| `./simplify.js` | `reduceMeshIndices` | Import |

**Exports:**
- Interfaces: `MeshletLevel`, `MeshletLODs`
- Functions: `buildMeshletLODs`

---

### `packages/geometry/src/parametric.ts` - parametric module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, requireSegments` | Import |

**Exports:**
- Functions: `parametricGeometry`

---

### `packages/geometry/src/sculpt-topology.ts` - sculpt-topology module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Triangle, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryStreams` | Import |
| `./sculpt-relaxation.js` | `sculptNeighborhood, curvedMidpoint, relaxSubdivision, projectAverage` | Import |
| `./midpoint-streams.js` | `midpointGeometry` | Import |
| `./primitive-support.js` | `createIndices` | Import |
| `./simplify.js` | `reduceMeshIndices` | Import |

**Exports:**
- Functions: `subdivideSculptGeometry`, `decimateSculptGeometry`

---

### `packages/geometry/src/marching-cubes-cases.ts` - prettier-ignore

**Exports:**
- Constants: `marchingCubesCases`

---

### `packages/geometry/src/sculpt.ts` - sculpt module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./sculpt-selection.js` | `selectSculptSurface` | Import |
| `./sculpt-smooth.js` | `smoothSculptVertices` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Types: `SculptDeformation`
- Functions: `sculptGeometry`

---

### `packages/geometry/src/tessellation.ts` - Polygon tessellation (§52) — the isolated module that turns a closed 2D

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `GeometryIndexArray` | Import (type-only) |
| `./primitive-support.js` | `createIndices, requirePositive` | Import |

**Exports:**
- Interfaces: `Point2D`, `PolygonTessellator`, `Polyline2D`, `StrokeGeometryOptions`, `StrokeMesh`
- Types: `StrokeAlignment`, `StrokeLineCap`, `StrokeLineJoin`
- Functions: `triangulatePolygon`, `openPolygonRing`, `expandStroke`
- Constants: `earClippingTessellator`, `DEFAULT_MITER_LIMIT`

---

### `packages/geometry/src/parametric-surfaces.ts` - parametric-surfaces module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Functions: `planeSurface`, `kleinSurface`, `mobiusSurface`, `mobiusTubeSurface`

---

### `packages/geometry/src/transform-tangent.ts` - transform-tangent module

**Exports:**
- Functions: `transformTangent`

---

### `packages/geometry/src/oct-normal.ts` - Projects each xyz normal onto a folded octahedron and stores two signed

**Exports:**
- Functions: `packOctNormals`, `unpackOctNormals`

---

### `packages/geometry/src/marching-cubes.ts` - Each axis-oriented edge is listed from lower to higher grid coordinate.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `parseColorRGB, srgbToLinear, ColorRGB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./marching-cubes-cases.js` | `marchingCubesCases` | Import |

**Exports:**
- Classes: `MarchingCubesField`

---

### `packages/geometry/src/sculpt-relaxation.ts` - sculpt-relaxation module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Interfaces: `SculptFace`
- Functions: `sculptNeighborhood`, `curvedMidpoint`, `relaxSubdivision`, `projectAverage`

---

### `packages/geometry/src/mikk-tangents.ts` - Returns an independently owned, non-indexed mesh with one MikkTSpace frame

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Interfaces: `MikkTSpaceGenerator`
- Functions: `withMikkTangents`

---

### `packages/geometry/src/hull-predicate.ts` - IEEE binary64 inputs are integers times powers of two. Converting to their

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Functions: `exactHullPoints`, `hullCross`, `outsideHullPlane`, `hullUnitNormal`

---

### `packages/geometry/src/primitive-support.ts` - Shared building blocks of the §53 primitive builders — index allocation,

**Exports:**
- Types: `IndexArray`
- Functions: `createIndices`, `requirePositive`, `requireNonNegative`, `requireSegments`, `gridIndices`, `writeCap`

---

### `packages/geometry/src/polyhedron.ts` - prettier-ignore

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `requirePositive, requireSegments` | Import |

**Exports:**
- Interfaces: `SolidGeometryOptions`, `PolyhedronGeometryOptions`
- Functions: `polyhedronGeometry`, `tetrahedronGeometry`, `octahedronGeometry`, `icosahedronGeometry`, `dodecahedronGeometry`

---

### `packages/geometry/src/tube-brush.ts` - tube-brush module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./merge-geometries.js` | `mergeGeometries` | Import |
| `./primitive-support.js` | `createIndices, requireSegments` | Import |
| `./primitives-3d.js` | `tubeGeometry, Point3D` | Import |

**Exports:**
- Classes: `TubeBrush`

---

### `packages/geometry/src/city-layout.ts` - Placement adapted from Three.js r187 CityGenerator.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `createMulberry32, Matrix4, Quaternion, Vector3` |

**Exports:**
- Types: `CityOptions`
- Functions: `generateCity`

---

### `packages/geometry/src/ply-export.ts` - Writes native triangle and point geometries to a PLY 1.0 file. Triangle meshes

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `linearToSrgb, Matrix3, Vector3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-export-ranges.js` | `meshExportRanges` | Import |
| `./buffer-geometry.js` | `BufferGeometry, GeometryGroup` | Import (type-only) |

**Exports:**
- Interfaces: `PlyMesh`, `PlyExportOptions`
- Types: `PlyFormat`
- Functions: `exportPly`, `exportPly`, `exportPly`, `exportPly`

---

### `packages/geometry/src/roller-coaster.ts` - roller-coaster module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3, srgbToLinear` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `requirePositive, requireSegments` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Functions: `rollerCoasterShadowGeometry`, `rollerCoasterSkyGeometry`, `rollerCoasterTreesGeometry`, `rollerCoasterSupportsGeometry`, `rollerCoasterTrackGeometry`

---

### `packages/geometry/src/skyscraper.ts` - skyscraper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `createMulberry32, Matrix3, Matrix4, Vector2, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives.js` | `boxGeometry, planeGeometry` | Import |
| `./primitives-3d.js` | `extrudeGeometry, latheGeometry` | Import |
| `./tessellation.js` | `triangulatePolygon` | Import |
| `./transform-geometry.js` | `transformGeometry` | Import |
| `./merge-geometries.js` | `mergeGeometries` | Import |

**Exports:**
- Types: `SkyscraperOptions`
- Functions: `skyscraperGeometry`

---

### `packages/geometry/src/path.ts` - The §51 path model — the vector-level source data every 2D shape, stroke,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./contour-area.js` | `doubleSignedArea` | Import |
| `./fill-work.js` | `countFillBandEdge, countFillCorner, countFillPairCheck, countFillPoint, countFillPredicate, countFillRetraceCheck, countFillRingPairCheck, countFillTileOp, countFillVertexPair` | Import |
| `./path-boolean.js` | `booleanPolygons, BooleanOp` | Import |
| `./primitive-support.js` | `requirePositive` | Import |
| `./tessellation.js` | `DEFAULT_MITER_LIMIT, triangulatePolygon, Point2D, Polyline2D` | Import |
| `./path-boolean.js` | `BooleanOp` | Re-export (type-only) |

**Exports:**
- Classes: `Path`
- Interfaces: `PathMoveCommand`, `PathLineCommand`, `PathQuadraticCommand`, `PathCubicCommand`, `PathArcCommand`, `PathCloseCommand`, `PathOptions`, `PathFillRings`, `PathClosestPoint`, `PathOffsetOptions`, `PathCursor`
- Types: `FillRule`, `PathSegmentCommand`, `PathCommand`, `PathOffsetLineJoin`, `PathOffsetLineCap`
- Functions: `booleanOp`, `arcPoint`, `newCursor`, `advance`, `groupPathRings`
- Constants: `DEFAULT_FLATTEN_TOLERANCE`, `MAX_SUBDIVISION_DEPTH`
- Re-exports: `BooleanOp`

---

### `packages/geometry/src/mesh-edges.ts` - mesh-edges module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |

**Exports:**
- Functions: `wireframeGeometry`, `edgesGeometry`

---

### `packages/geometry/src/path-boolean.ts` - §51 Boolean operations on flattened closed contours.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path.js` | `FillRule` | Import (type-only) |
| `./tessellation.js` | `Point2D` | Import (type-only) |

**Exports:**
- Types: `BooleanOp`
- Functions: `booleanPolygons`, `isConvex`, `sutherlandHodgman`, `ringsContain`

---

### `packages/geometry/src/split-convex.ts` - split-convex module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./convex-hull.js` | `ConvexHull, ConvexHullFace` | Import (type-only) |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Interfaces: `ConvexCut`
- Types: `ConvexSolid`
- Functions: `splitConvexHull`, `measureConvexHull`

---

### `packages/geometry/src/sort-instance-attributes.ts` - sort-instance-attributes module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./interleave-attributes.js` | `remapVertexStream, VertexArray` | Import |

**Exports:**
- Functions: `sortInstanceAttributes`

---

### `packages/geometry/src/index.ts` - --- R-21: §53 geometry base + bounding volume (begin) ---

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `expandDrawIndices, ConnectedTopology` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./extrusion-layers.js` | `extrusionLayers` | Re-export |
| `./merge-groups.js` | `mergeGroups, splitGeometryByMaterial` | Re-export |
| `./unsigned-normal.js` | `packUnsignedNormals, unpackUnsignedNormals, UnsignedNormalEncoding` | Re-export |
| `./quantize-attribute.js` | `quantizeAttribute, quantizeUvs, dequantizeAttribute, QuantizedAttribute` | Re-export |
| `./buffer-geometry.js` | `BufferGeometry, geometryPrimitiveRange, setGeometryInstanceCount, MAX_MORPH_TARGETS` | Re-export |
| `./sort-instance-attributes.js` | `sortInstanceAttributes` | Re-export |
| `./geometry.js` | `Geometry` | Re-export |
| `./uv-layout.js` | `uvLayoutSvg, UvLayoutOptions` | Re-export |
| `./draco-export.js` | `exportDraco, DracoEncoderModule` | Re-export |
| `./stl-export.js` | `exportAsciiStl, exportBinaryStl, StlMesh` | Re-export |
| `./gaussian-raycast.js` | `raycastGaussianSplats, GaussianRayHit` | Re-export |
| `./fractal-lines.js` | `gosperGeometry, hilbertGeometry` | Re-export |
| `./meshlet-lods.js` | `buildMeshletLODs, MeshletLevel, MeshletLODs` | Re-export |
| `./decal.js` | `decalGeometry, DecalGeometryOptions` | Re-export |
| `./dashed-line.js` | `dashedLineGeometry, DashedLineOptions` | Re-export |
| `./meshlets.js` | `buildMeshlets, MeshletRange, MeshletSet` | Re-export |
| `./box-lines.js` | `boxLineGeometry, BoxLineOptions` | Re-export |
| `./mesh-edges.js` | `edgesGeometry, wireframeGeometry` | Re-export |
| `./glb-png.js` | `encodeRgbaPng` | Re-export |
| `./glb-export.js` | `exportGeometryGlb, exportMeshHierarchyGlb, prepareMeshHierarchyGlb, GlbPunctualLight, GlbCamera, GlbMeshNode, GlbExportScene, GlbSurface, GlbSkin, GlbAnimation, GlbAnimationChannel` | Re-export |
| `./polyhedron.js` | `tetrahedronGeometry, octahedronGeometry, icosahedronGeometry, dodecahedronGeometry, polyhedronGeometry` | Re-export |
| `./sphere-patch.js` | `spherePatchGeometry, SpherePatchGeometryOptions` | Re-export |
| `./torus-knot.js` | `torusKnotGeometry` | Re-export |
| `./primitives-3d.js` | `capsuleGeometry, coneGeometry, cylinderGeometry, extrudeGeometry, heightFieldGeometry, latheGeometry, sphereGeometry, torusGeometry, tubeGeometry` | Re-export |
| `./path.js` | `DEFAULT_FLATTEN_TOLERANCE, MAX_SUBDIVISION_DEPTH, Path, booleanOp` | Re-export |
| `./path-spline.js` | `appendPathSpline` | Re-export |
| `./path-points.js` | `samplePathContours, sampleSpacedPathPoints` | Re-export |
| `./svg-document.js` | `DEFAULT_MAXIMUM_SVG_DOCUMENT_LENGTH, parseSvgDocument` | Re-export |
| `./svg-path.js` | `DEFAULT_MAXIMUM_PATH_DATA_LENGTH, formatSvgPathData, parseSvgPathData` | Re-export |
| `./primitives.js` | `boxGeometry, circleGeometry2D, circleSectorGeometry2D, planeGeometry, polygonGeometry2D, ringGeometry` | Re-export |
| `./segmented-box.js` | `segmentedBoxGeometry, SegmentedBoxGeometryOptions` | Re-export |
| `./resource-memory.js` | `geometryMemoryBytes, liveGeometryCount` | Re-export |
| `./tessellation.js` | `DEFAULT_MITER_LIMIT, earClippingTessellator, expandStroke, triangulatePolygon` | Re-export |
| `./surface-sampler.js` | `MeshSurfaceSampler, SurfaceSampleAttributes` | Re-export |
| `./cpu-skinning.js` | `CpuSkinning, CpuMorphing, SkinDirections` | Re-export |
| `./guides.js` | `axesGeometry, setAxesColors, gridGeometry, polarGridGeometry, GridGuideOptions, PolarGridGuideOptions` | Re-export |
| `./camera-frustum.js` | `CameraFrustumGeometry, CameraFrustumGuideOptions` | Re-export |
| `./obj-export.js` | `exportObj, ObjMesh` | Re-export |
| `./wide-lines.js` | `wideLineGeometry, WideLineOptions` | Re-export |
| `./wide-line-caps.js` | `WIDE_LINE_ROUND_CAP_SEGMENTS, defaultWideLineCap, WideLineCap` | Re-export |
| `./ply-export.js` | `exportPly, PlyExportOptions, PlyFormat, PlyMesh` | Re-export |
| `./rounded-box.js` | `roundedBoxGeometry, RoundedBoxGeometryOptions` | Re-export |
| `./unwrap-uvs.js` | `unwrapUVs, UvAtlasInput, UvAtlasOptions, UvAtlas, UvAtlasMesh` | Re-export |
| `./split-edges.js` | `splitMeshEdges` | Re-export |
| `./creased-normals.js` | `creasedNormalsGeometry` | Re-export |
| `./tangent-frames.js` | `computeTangents` | Re-export |
| `./transform-geometry.js` | `transformGeometry, centerGeometry, orientGeometry` | Re-export |
| `./morph-bounds.js` | `computeMorphBoundingBox, computeMorphBoundingSphere` | Re-export |
| `./simplify-meshopt.js` | `simplifyGeometryByVertexCount` | Re-export |
| `./simplify.js` | `simplifyGeometry` | Re-export |
| `./marching-cubes.js` | `MarchingCubesField` | Re-export |
| `./parametric.js` | `parametricGeometry` | Re-export |
| `./parametric-surfaces.js` | `planeSurface, kleinSurface, mobiusSurface, mobiusTubeSurface` | Re-export |
| `./convex-hull.js` | `ConvexHull, convexGeometry, ConvexHullFace` | Re-export |
| `./extrusion-uvs.js` | `applyExtrusionUVs, ExtrusionUVMapper` | Re-export |
| `./merge-geometries.js` | `mergeAttributes, mergeGeometries` | Re-export |
| `./shape-geometry.js` | `shapeGeometry` | Re-export |
| `./tessellate-mesh.js` | `tessellateMesh` | Re-export |
| `./merge-vertices.js` | `mergeVertices` | Re-export |
| `./roller-coaster.js` | `rollerCoasterShadowGeometry, rollerCoasterSkyGeometry, rollerCoasterTreesGeometry, rollerCoasterTrackGeometry, rollerCoasterSupportsGeometry` | Re-export |
| `./sculpt-selection.js` | `selectSculptSurface` | Re-export |
| `./tube-brush.js` | `TubeBrush` | Re-export |
| `./sculpt.js` | `sculptGeometry, SculptDeformation` | Re-export |
| `./convex-impact.js` | `fractureConvexHull` | Re-export |
| `./split-convex.js` | `splitConvexHull, measureConvexHull, ConvexCut, ConvexSolid` | Re-export |
| `./teapot.js` | `teapotGeometry, TeapotGeometryOptions` | Re-export |
| `./loft.js` | `loftGeometry, LoftOptions` | Re-export |
| `./oct-normal.js` | `packOctNormals, unpackOctNormals` | Re-export |
| `./interleave-attributes.js` | `interleaveAttributes, deinterleaveAttribute, remapVertexStream, InterleavedVertices, VertexArray, VertexField, VertexStream` | Re-export |
| `./mikk-tangents.js` | `withMikkTangents, MikkTSpaceGenerator` | Re-export |
| `./float16-buffer-attribute.js` | `Float16BufferAttribute` | Re-export |
| `./buffer-attribute.js` | `BufferAttribute, GeometryAttributes, AttributeArray, AttributeRate, AttributeSize` | Re-export |
| `./world-wide-lines.js` | `worldWideLineGeometry, WorldWideLineOptions` | Re-export |
| `./three-geometry-json.js` | `parseThreeBufferGeometry, ThreeGeometryAsset` | Re-export |
| `./edit-attribute.js` | `markAttributeRangesDirty, setAttributeElement, copyAttributeElement, transformAttribute` | Re-export |
| `./interleaved-stream.js` | `InterleavedStream, deinterleaveGeometry` | Re-export |
| `./skyscraper.js` | `skyscraperGeometry, SkyscraperOptions` | Re-export |
| `./tree-geometry.js` | `treeGeometry, TreeGeometryOptions` | Re-export |
| `./forest-placement.js` | `placeForest, ForestTerrain, ForestPlacement, ForestPlacementOptions` | Re-export |
| `./forest-canopy.js` | `forestCanopyGeometry` | Re-export |
| `./terrain-generator.js` | `generateTerrain, TerrainOptions, GeneratedTerrain` | Re-export |
| `./city-layout.js` | `generateCity, CityOptions` | Re-export |
| `./sculpt-topology.js` | `subdivideSculptGeometry, decimateSculptGeometry` | Re-export |
| `./projected-extrusion.js` | `projectedExtrusionGeometry, ExtrusionPath` | Re-export |
| `./extract-path-shapes.js` | `extractPathShapes` | Re-export |
| `./path-relative-ellipse.js` | `appendRelativePathEllipse, RelativePathEllipseOptions` | Re-export |
| `./three-path-writer.js` | `serializeThreePath, serializeThreeShape` | Re-export |
| `./contour-area.js` | `signedContourArea, isContourClockwise` | Re-export |
| `./svg-gradient.js` | `svgGradientPaint, SvgGradient, SvgGradientStop` | Re-export |
| `./curve-tube.js` | `curveTubeGeometry` | Re-export |
| `./morph-colors.js` | `setMorphColorTargets` | Re-export |
| `./storage-buffer-attribute.js` | `StorageBufferAttribute, StorageInstancedBufferAttribute, StorageTypeClass` | Re-export |
| `./buffer-geometry.js` | `BufferGeometryOptions, GeometryDrawRange, GeometryGroup, GeometryBounds, GeometryDrawMode, GeometryIndexArray, MorphTargetStreams` | Re-export (type-only) |
| `./geometry.js` | `BoundingVolume` | Re-export (type-only) |
| `./polyhedron.js` | `PolyhedronGeometryOptions, SolidGeometryOptions` | Re-export (type-only) |
| `./torus-knot.js` | `TorusKnotGeometryOptions` | Re-export (type-only) |
| `./primitives-3d.js` | `CapsuleGeometryOptions, ExtrudeGeometryOptions, MultiShapeExtrudeGeometryOptions, HeightFieldGeometryOptions, LatheGeometryOptions, Point3D, SphereGeometryOptions, TaperedGeometryOptions, CylinderGeometryOptions, TorusGeometryOptions, TubeGeometryOptions` | Re-export (type-only) |
| `./path.js` | `BooleanOp, FillRule, PathArcCommand, PathClosestPoint, PathCloseCommand, PathCommand, PathCubicCommand, PathFillRings, PathLineCommand, PathMoveCommand, PathOffsetLineCap, PathOffsetLineJoin, PathOffsetOptions, PathOptions, PathQuadraticCommand, PathSegmentCommand` | Re-export (type-only) |
| `./svg-document.js` | `SvgDocument, SvgDocumentParseOptions, SvgDocumentPath, SvgStrokeStyle, SvgViewBox` | Re-export (type-only) |
| `./svg-path.js` | `SvgPathFormatOptions, SvgPathParseOptions` | Re-export (type-only) |
| `./primitives.js` | `BoxGeometryOptions, CircleGeometry2DOptions, CircleSectorGeometry2DOptions, PlaneGeometryOptions, RingGeometryOptions, PolygonGeometry2DOptions` | Re-export (type-only) |
| `./tessellation.js` | `Point2D, PolygonTessellator, Polyline2D, StrokeAlignment, StrokeGeometryOptions, StrokeLineCap, StrokeLineJoin, StrokeMesh` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `extrusionLayers`, `mergeGroups`, `splitGeometryByMaterial`, `packUnsignedNormals`, `unpackUnsignedNormals`, `UnsignedNormalEncoding`, `quantizeAttribute`, `quantizeUvs`, `dequantizeAttribute`, `QuantizedAttribute`, `BufferGeometry`, `geometryPrimitiveRange`, `setGeometryInstanceCount`, `MAX_MORPH_TARGETS`, `sortInstanceAttributes`, `Geometry`, `uvLayoutSvg`, `UvLayoutOptions`, `exportDraco`, `DracoEncoderModule`, `exportAsciiStl`, `exportBinaryStl`, `StlMesh`, `raycastGaussianSplats`, `GaussianRayHit`, `gosperGeometry`, `hilbertGeometry`, `buildMeshletLODs`, `MeshletLevel`, `MeshletLODs`, `decalGeometry`, `DecalGeometryOptions`, `dashedLineGeometry`, `DashedLineOptions`, `buildMeshlets`, `MeshletRange`, `MeshletSet`, `boxLineGeometry`, `BoxLineOptions`, `edgesGeometry`, `wireframeGeometry`, `encodeRgbaPng`, `exportGeometryGlb`, `exportMeshHierarchyGlb`, `prepareMeshHierarchyGlb`, `GlbPunctualLight`, `GlbCamera`, `GlbMeshNode`, `GlbExportScene`, `GlbSurface`, `GlbSkin`, `GlbAnimation`, `GlbAnimationChannel`, `tetrahedronGeometry`, `octahedronGeometry`, `icosahedronGeometry`, `dodecahedronGeometry`, `polyhedronGeometry`, `spherePatchGeometry`, `SpherePatchGeometryOptions`, `torusKnotGeometry`, `capsuleGeometry`, `coneGeometry`, `cylinderGeometry`, `extrudeGeometry`, `heightFieldGeometry`, `latheGeometry`, `sphereGeometry`, `torusGeometry`, `tubeGeometry`, `DEFAULT_FLATTEN_TOLERANCE`, `MAX_SUBDIVISION_DEPTH`, `Path`, `booleanOp`, `appendPathSpline`, `samplePathContours`, `sampleSpacedPathPoints`, `DEFAULT_MAXIMUM_SVG_DOCUMENT_LENGTH`, `parseSvgDocument`, `DEFAULT_MAXIMUM_PATH_DATA_LENGTH`, `formatSvgPathData`, `parseSvgPathData`, `boxGeometry`, `circleGeometry2D`, `circleSectorGeometry2D`, `planeGeometry`, `polygonGeometry2D`, `ringGeometry`, `segmentedBoxGeometry`, `SegmentedBoxGeometryOptions`, `geometryMemoryBytes`, `liveGeometryCount`, `DEFAULT_MITER_LIMIT`, `earClippingTessellator`, `expandStroke`, `triangulatePolygon`, `MeshSurfaceSampler`, `SurfaceSampleAttributes`, `CpuSkinning`, `CpuMorphing`, `SkinDirections`, `axesGeometry`, `setAxesColors`, `gridGeometry`, `polarGridGeometry`, `GridGuideOptions`, `PolarGridGuideOptions`, `CameraFrustumGeometry`, `CameraFrustumGuideOptions`, `exportObj`, `ObjMesh`, `wideLineGeometry`, `WideLineOptions`, `WIDE_LINE_ROUND_CAP_SEGMENTS`, `defaultWideLineCap`, `WideLineCap`, `exportPly`, `PlyExportOptions`, `PlyFormat`, `PlyMesh`, `roundedBoxGeometry`, `RoundedBoxGeometryOptions`, `unwrapUVs`, `UvAtlasInput`, `UvAtlasOptions`, `UvAtlas`, `UvAtlasMesh`, `splitMeshEdges`, `creasedNormalsGeometry`, `computeTangents`, `transformGeometry`, `centerGeometry`, `orientGeometry`, `computeMorphBoundingBox`, `computeMorphBoundingSphere`, `simplifyGeometryByVertexCount`, `simplifyGeometry`, `MarchingCubesField`, `parametricGeometry`, `planeSurface`, `kleinSurface`, `mobiusSurface`, `mobiusTubeSurface`, `ConvexHull`, `convexGeometry`, `ConvexHullFace`, `applyExtrusionUVs`, `ExtrusionUVMapper`, `mergeAttributes`, `mergeGeometries`, `shapeGeometry`, `tessellateMesh`, `mergeVertices`, `rollerCoasterShadowGeometry`, `rollerCoasterSkyGeometry`, `rollerCoasterTreesGeometry`, `rollerCoasterTrackGeometry`, `rollerCoasterSupportsGeometry`, `selectSculptSurface`, `TubeBrush`, `sculptGeometry`, `SculptDeformation`, `fractureConvexHull`, `splitConvexHull`, `measureConvexHull`, `ConvexCut`, `ConvexSolid`, `teapotGeometry`, `TeapotGeometryOptions`, `loftGeometry`, `LoftOptions`, `packOctNormals`, `unpackOctNormals`, `interleaveAttributes`, `deinterleaveAttribute`, `remapVertexStream`, `InterleavedVertices`, `VertexArray`, `VertexField`, `VertexStream`, `withMikkTangents`, `MikkTSpaceGenerator`, `expandDrawIndices`, `ConnectedTopology`, `Float16BufferAttribute`, `BufferAttribute`, `GeometryAttributes`, `AttributeArray`, `AttributeRate`, `AttributeSize`, `worldWideLineGeometry`, `WorldWideLineOptions`, `parseThreeBufferGeometry`, `ThreeGeometryAsset`, `markAttributeRangesDirty`, `setAttributeElement`, `copyAttributeElement`, `transformAttribute`, `InterleavedStream`, `deinterleaveGeometry`, `skyscraperGeometry`, `SkyscraperOptions`, `treeGeometry`, `TreeGeometryOptions`, `placeForest`, `ForestTerrain`, `ForestPlacement`, `ForestPlacementOptions`, `forestCanopyGeometry`, `generateTerrain`, `TerrainOptions`, `GeneratedTerrain`, `generateCity`, `CityOptions`, `subdivideSculptGeometry`, `decimateSculptGeometry`, `projectedExtrusionGeometry`, `ExtrusionPath`, `extractPathShapes`, `appendRelativePathEllipse`, `RelativePathEllipseOptions`, `serializeThreePath`, `serializeThreeShape`, `signedContourArea`, `isContourClockwise`, `svgGradientPaint`, `SvgGradient`, `SvgGradientStop`, `curveTubeGeometry`, `setMorphColorTargets`, `StorageBufferAttribute`, `StorageInstancedBufferAttribute`, `StorageTypeClass`, `BufferGeometryOptions`, `GeometryDrawRange`, `GeometryGroup`, `GeometryBounds`, `GeometryDrawMode`, `GeometryIndexArray`, `MorphTargetStreams`, `BoundingVolume`, `PolyhedronGeometryOptions`, `SolidGeometryOptions`, `TorusKnotGeometryOptions`, `CapsuleGeometryOptions`, `ExtrudeGeometryOptions`, `MultiShapeExtrudeGeometryOptions`, `HeightFieldGeometryOptions`, `LatheGeometryOptions`, `Point3D`, `SphereGeometryOptions`, `TaperedGeometryOptions`, `CylinderGeometryOptions`, `TorusGeometryOptions`, `TubeGeometryOptions`, `BooleanOp`, `FillRule`, `PathArcCommand`, `PathClosestPoint`, `PathCloseCommand`, `PathCommand`, `PathCubicCommand`, `PathFillRings`, `PathLineCommand`, `PathMoveCommand`, `PathOffsetLineCap`, `PathOffsetLineJoin`, `PathOffsetOptions`, `PathOptions`, `PathQuadraticCommand`, `PathSegmentCommand`, `SvgDocument`, `SvgDocumentParseOptions`, `SvgDocumentPath`, `SvgStrokeStyle`, `SvgViewBox`, `SvgPathFormatOptions`, `SvgPathParseOptions`, `BoxGeometryOptions`, `CircleGeometry2DOptions`, `CircleSectorGeometry2DOptions`, `PlaneGeometryOptions`, `RingGeometryOptions`, `PolygonGeometry2DOptions`, `Point2D`, `PolygonTessellator`, `Polyline2D`, `StrokeAlignment`, `StrokeGeometryOptions`, `StrokeLineCap`, `StrokeLineJoin`, `StrokeMesh`

---

### `packages/geometry/src/glb-png.ts` - glb-png module

**Exports:**
- Functions: `encodeRgbaPng`

---

### `packages/geometry/src/convex-hull.ts` - Triangulated three-dimensional convex hull computed from finite local-space

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Ray, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./hull-predicate.js` | `exactHullPoints, hullCross, hullUnitNormal, outsideHullPlane` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Classes: `ConvexHull`
- Interfaces: `ConvexHullFace`
- Functions: `convexGeometry`

---

### `packages/geometry/src/glb-export.ts` - glb-export module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `cloneJsonValue` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute` | Import (type-only) |
| `./buffer-geometry.js` | `geometryPrimitiveRange, GeometryDrawRange, BufferGeometry` | Import |
| `./glb-png.js` | `encodeRgbaPng` | Import |

**Exports:**
- Interfaces: `GlbSurface`, `GlbSkin`, `GlbAnimationChannel`, `GlbAnimation`, `GlbMeshNode`, `GlbExportScene`
- Types: `GlbCamera`, `GlbPunctualLight`
- Functions: `exportMeshHierarchyGlb`, `prepareMeshHierarchyGlb`, `exportGeometryGlb`

---

### `packages/geometry/src/float16-buffer-attribute.ts` - float16-buffer-attribute module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `decodeFloat16, encodeFloat16` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute, AttributeArray, AttributeRate, AttributeSize` | Import |

**Exports:**
- Classes: `Float16BufferAttribute`

---

### `packages/geometry/src/interleave-attributes.ts` - interleave-attributes module

**Exports:**
- Interfaces: `VertexStream`, `VertexField`, `InterleavedVertices`
- Types: `VertexArray`
- Functions: `interleaveAttributes`, `deinterleaveAttribute`, `remapVertexStream`, `remapVertexStream`, `remapVertexStream`

---

### `packages/geometry/src/projected-extrusion.ts` - projected-extrusion module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `computePathFrames, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./extrusion-layers.js` | `extrusionLayers, ExtrusionProfileOptions` | Import |
| `./tessellation.js` | `triangulatePolygon, Point2D` | Import |

**Exports:**
- Interfaces: `ExtrusionPath`
- Functions: `projectedExtrusionGeometry`

---

### `packages/geometry/src/sphere-patch.ts` - sphere-patch module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives-3d.js` | `SphereGeometryOptions` | Import (type-only) |
| `./primitive-support.js` | `createIndices, requirePositive, requireSegments` | Import |

**Exports:**
- Interfaces: `SpherePatchGeometryOptions`
- Functions: `spherePatchGeometry`

---

### `packages/geometry/src/fractal-lines.ts` - fractal-lines module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Functions: `hilbertGeometry`, `gosperGeometry`

---

### `packages/geometry/src/simplify.ts` - Simplifies a triangle surface using plane-quadric edge collapses to original

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryStreams` | Import |
| `./merge-vertices.js` | `mergeVertices` | Import |
| `./primitive-support.js` | `createIndices` | Import |

**Exports:**
- Functions: `reduceMeshIndices`, `simplifyGeometry`

---

### `packages/geometry/src/world-wide-lines.ts` - The convex hull of two projected spheres is the silhouette of their capsule.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./dashed-line.js` | `dashedLineGeometry, DashedLineOptions` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |
| `./wide-line-caps.js` | `WIDE_LINE_ROUND_CAP_SEGMENTS, appendCapFanIndices, defaultWideLineCap, WideLineCap` | Import |

**Exports:**
- Interfaces: `WorldWideLineOptions`
- Functions: `worldWideLineGeometry`

---

### `packages/geometry/src/three-geometry-json.ts` - three-geometry-json module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./morph-colors.js` | `setMorphColorTargets` | Import |
| `./buffer-attribute.js` | `BufferAttribute, AttributeArray, AttributeSize` | Import |
| `./buffer-geometry.js` | `BufferGeometry, MAX_MORPH_TARGETS, BufferGeometryOptions, GeometryDrawMode, MorphTargetStreams` | Import |

**Exports:**
- Interfaces: `ThreeGeometryAsset`
- Functions: `parseThreeBufferGeometry`

---

### `packages/geometry/src/path-points.ts` - path-points module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `cubicBezier, quadraticBezier` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path.js` | `advance, arcPoint, newCursor, Path` | Import |
| `./tessellation.js` | `Point2D` | Import (type-only) |

**Exports:**
- Functions: `sampleSpacedPathPoints`, `samplePathContours`

---

### `packages/geometry/src/resource-memory.ts` - §83 resource accounting for geometries — how many are live, and how many

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, disposeTracked, trackDisposable` |

**Exports:**
- Functions: `noteGeometry`, `geometryMemoryBytes`, `liveGeometryCount`, `trackGeometryDisposable`, `releaseGeometryDisposable`

---

### `packages/geometry/src/buffer-attribute.ts` - buffer-attribute module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./resource-memory.js` | `noteGeometry` | Import |

**Exports:**
- Classes: `BufferAttribute`, `GeometryAttributes`
- Types: `AttributeArray`, `AttributeSize`, `AttributeRate`

---

### `packages/geometry/src/primitives.ts` - Primitive geometry builders (§53) — the box, the plane, and the 2D circle.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, gridIndices, requireNonNegative, requirePositive, requireSegments` | Import |
| `./tessellation.js` | `triangulatePolygon, Point2D` | Import |

**Exports:**
- Interfaces: `BoxGeometryOptions`, `PlaneGeometryOptions`, `CircleGeometry2DOptions`, `CircleSectorGeometry2DOptions`, `RingGeometryOptions`, `PolygonGeometry2DOptions`
- Functions: `ringGeometry`, `boxGeometry`, `planeGeometry`, `circleGeometry2D`, `circleSectorGeometry2D`, `polygonGeometry2D`

---

### `packages/geometry/src/cpu-skinning.ts` - Reusable CPU linear-blend skinning (§54, RFC 0003).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./transform-tangent.js` | `transformTangent` | Import |
| `./buffer-geometry.js` | `BufferGeometry, MAX_MORPH_TARGETS` | Import |

**Exports:**
- Classes: `CpuMorphing`, `CpuSkinning`
- Types: `SkinDirections`

---

### `packages/geometry/src/simplify-meshopt.ts` - simplify-meshopt module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryStreams` | Import |
| `./merge-vertices.js` | `weldGeometryStreams` | Import |

**Exports:**
- Functions: `simplifyGeometryByVertexCount`

---

### `packages/geometry/src/loft.ts` - loft module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |
| `./tessellation.js` | `triangulatePolygon` | Import |

**Exports:**
- Interfaces: `LoftOptions`
- Functions: `loftGeometry`

---

### `packages/geometry/src/split-edges.ts` - split-edges module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryDrawState, copyGeometryStreams` | Import |
| `./merge-vertices.js` | `weldGeometryStreams` | Import |
| `./primitive-support.js` | `createIndices` | Import |

**Exports:**
- Functions: `splitMeshEdges`

---

### `packages/geometry/src/midpoint-streams.ts` - midpoint-streams module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |

**Exports:**
- Functions: `midpointGeometry`

---

### `packages/geometry/src/creased-normals.ts` - Returns an independent unindexed triangle mesh with angle-based smoothing boundaries.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Functions: `creasedNormalsGeometry`

---

### `packages/geometry/src/segmented-box.ts` - segmented-box module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, requirePositive, requireSegments` | Import |
| `./primitives.js` | `boxGeometry, BoxGeometryOptions` | Import |

**Exports:**
- Interfaces: `SegmentedBoxGeometryOptions`
- Functions: `segmentedBoxGeometry`

---

### `packages/geometry/src/guides.ts` - guides module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `srgbToLinear` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `requirePositive, requireSegments` | Import |

**Exports:**
- Interfaces: `GridGuideOptions`, `PolarGridGuideOptions`
- Functions: `setAxesColors`, `axesGeometry`, `gridGeometry`, `polarGridGeometry`

---

### `packages/geometry/src/gaussian-raycast.ts` - gaussian-raycast module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Ray` |

**Exports:**
- Interfaces: `GaussianRayHit`
- Functions: `raycastGaussianSplats`

---

### `packages/geometry/src/wide-line-caps.ts` - Solid polylines default to round ends. Dashed / path-distance / independent

**Exports:**
- Types: `WideLineCap`
- Functions: `defaultWideLineCap`, `appendCapFanIndices`
- Constants: `WIDE_LINE_ROUND_CAP_SEGMENTS`

---

### `packages/geometry/src/draco-export.ts` - draco-export module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `linearToSrgb` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./mesh-export-ranges.js` | `meshExportRanges` | Import |
| `./buffer-geometry.js` | `BufferGeometry, GeometryGroup` | Import (type-only) |

**Exports:**
- Interfaces: `DracoEncoderModule`
- Functions: `exportDraco`

---

### `packages/geometry/src/teapot-data.ts` - prettier-ignore

**Exports:**
- Constants: `patches`, `controlPoints`

---

### `packages/geometry/src/tree-geometry.ts` - tree-geometry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `createMulberry32, Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |

**Exports:**
- Interfaces: `TreeGeometryOptions`
- Functions: `treeGeometry`

---

### `packages/geometry/src/tessellate-mesh.ts` - tessellate-mesh module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./midpoint-streams.js` | `midpointGeometry` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import |

**Exports:**
- Functions: `tessellateMesh`

---

### `packages/geometry/src/uv-layout.ts` - uv-layout module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Interfaces: `UvLayoutOptions`
- Functions: `uvLayoutSvg`

---

### `packages/geometry/src/teapot.ts` - The first row of each cap patch collapses to a single pole.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, requirePositive, requireSegments` | Import |
| `./teapot-data.js` | `controlPoints, patches` | Import |

**Exports:**
- Interfaces: `TeapotGeometryOptions`
- Functions: `teapotGeometry`

---

### `packages/geometry/src/torus-knot.ts` - torus-knot module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, gridIndices, requirePositive, requireSegments` | Import |

**Exports:**
- Interfaces: `TorusKnotGeometryOptions`
- Functions: `torusKnotGeometry`

---

### `packages/geometry/src/buffer-geometry.ts` - `BufferGeometry` (§53) — CPU-side vertex data, in the one shape the MVP

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute, GeometryAttributes` | Import (type-only) |
| `./geometry.js` | `Geometry, BoundingVolume, MutableBoundingVolume` | Import |
| `./resource-memory.js` | `noteGeometry, releaseGeometryDisposable, trackGeometryDisposable` | Import |

**Exports:**
- Classes: `BufferGeometry`
- Interfaces: `GeometryDrawRange`, `GeometryGroup`, `BufferGeometryOptions`, `MorphTargetStreams`
- Types: `GeometryDrawMode`, `GeometryIndexArray`, `GeometryBounds`
- Functions: `geometryPrimitiveRange`, `copyGeometryStreams`, `setGeometryInstanceCount`, `copyGeometryDrawState`
- Constants: `MAX_MORPH_TARGETS`

---

### `packages/geometry/src/primitives-3d.ts` - The nine 3D primitives §53 requires beyond the box and the plane — sphere,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./contour-area.js` | `doubleSignedArea` | Import |
| `./extrusion-layers.js` | `extrusionLayers, extrusionRing, ExtrusionProfileOptions` | Import |
| `./projected-extrusion.js` | `projectedExtrusionGeometry, ExtrusionPath` | Import |
| `./merge-geometries.js` | `mergeGeometries` | Import |
| `./primitives.js` | `PolygonGeometry2DOptions` | Import (type-only) |
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices, gridIndices, requireNonNegative, requirePositive, requireSegments, writeCap, IndexArray` | Import |
| `./tessellation.js` | `triangulatePolygon, Point2D` | Import |

**Exports:**
- Interfaces: `Point3D`, `SphereGeometryOptions`, `TaperedGeometryOptions`, `CylinderGeometryOptions`, `CapsuleGeometryOptions`, `TorusGeometryOptions`, `LatheGeometryOptions`, `ExtrudeGeometryOptions`, `MultiShapeExtrudeGeometryOptions`, `TubeGeometryOptions`, `HeightFieldGeometryOptions`
- Functions: `sphereGeometry`, `cylinderGeometry`, `coneGeometry`, `capsuleGeometry`, `torusGeometry`, `latheGeometry`, `extrudeGeometry`, `tubeGeometry`, `heightFieldGeometry`

---

### `packages/geometry/src/terrain-generator.ts` - Height field and erosion adapted from Three.js r187 TerrainGenerator.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `createMulberry32, improvedNoise` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |

**Exports:**
- Interfaces: `GeneratedTerrain`
- Types: `TerrainOptions`
- Functions: `generateTerrain`

---

### `packages/geometry/src/mesh-export-ranges.ts` - mesh-export-ranges module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `geometryPrimitiveRange, BufferGeometry, GeometryGroup` | Import |

**Exports:**
- Functions: `meshExportRanges`

---

### `packages/geometry/src/transform-geometry.ts` - transform-geometry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./transform-tangent.js` | `transformTangent` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Functions: `transformGeometry`, `centerGeometry`, `orientGeometry`

---

### `packages/geometry/src/camera-frustum.ts` - camera-frustum module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector4, DepthRange, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |

**Exports:**
- Classes: `CameraFrustumGeometry`
- Interfaces: `CameraFrustumGuideOptions`

---

### `packages/geometry/src/edit-attribute.ts` - edit-attribute module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4, Vector2, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute` | Import (type-only) |

**Exports:**
- Functions: `setAttributeElement`, `copyAttributeElement`, `transformAttribute`, `markAttributeRangesDirty`

---

### `packages/geometry/src/unwrap-uvs.ts` - unwrap-uvs module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryStreams` | Import |
| `./primitive-support.js` | `createIndices` | Import |
| `./uv-charts.js` | `growCharts, parameterize, splitFaces, validateFloat32Chart, AtlasFace, AtlasRecord, Chart, ChartSettings` | Import |

**Exports:**
- Interfaces: `UvAtlasOptions`, `UvAtlasInput`, `UvAtlasMesh`, `UvAtlas`
- Functions: `unwrapUVs`

---

### `packages/geometry/src/surface-sampler.ts` - surface-sampler module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorRGBA, Vector2, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute` | Import (type-only) |
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Classes: `MeshSurfaceSampler`
- Interfaces: `SurfaceSampleAttributes`

---

### `packages/geometry/src/merge-geometries.ts` - merge-geometries module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute, AttributeArray` | Import |
| `./float16-buffer-attribute.js` | `Float16BufferAttribute` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitive-support.js` | `createIndices` | Import |

**Exports:**
- Functions: `mergeAttributes`, `mergeGeometries`

---

### `packages/geometry/src/extrusion-layers.ts` - extrusion-layers module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./primitive-support.js` | `requireNonNegative, requireSegments` | Import |
| `./tessellation.js` | `openPolygonRing, triangulatePolygon, Point2D` | Import |

**Exports:**
- Interfaces: `ExtrusionProfileOptions`
- Functions: `extrusionRing`, `extrusionLayers`

---

### `packages/geometry/src/contour-area.ts` - contour-area module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./tessellation.js` | `Point2D` | Import (type-only) |

**Exports:**
- Functions: `doubleSignedArea`, `signedContourArea`, `isContourClockwise`

---

### `packages/geometry/src/convex-impact.ts` - convex-impact module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./primitives-3d.js` | `Point3D` | Import (type-only) |
| `./split-convex.js` | `measureConvexHull, splitConvexHull, ConvexSolid` | Import |

**Exports:**
- Functions: `fractureConvexHull`

---

### `packages/geometry/src/merge-vertices.ts` - Welds vertices with matching base, skin and morph attributes into an indexed mesh.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry, copyGeometryDrawState, copyGeometryStreams` | Import |
| `./primitive-support.js` | `createIndices` | Import |

**Exports:**
- Functions: `mergeVertices`, `weldGeometryStreams`

---

### `packages/geometry/src/uv-charts.ts` - Strict interior intersection: shared edges and vertices are allowed.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box2, Vector2, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./uv-conformal.js` | `solveLSCM, triangleFrame` | Import |

**Exports:**
- Interfaces: `ChartSettings`, `AtlasFace`, `AtlasRecord`, `Chart`
- Functions: `growCharts`, `parameterize`, `splitFaces`, `validateFloat32Chart`

---

### `packages/geometry/src/morph-bounds.ts` - morph-bounds module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box3, Sphere` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Functions: `computeMorphBoundingBox`, `computeMorphBoundingSphere`

---

### `packages/geometry/src/wide-lines.ts` - wide-lines module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector4, DepthRange, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |
| `./wide-line-caps.js` | `WIDE_LINE_ROUND_CAP_SEGMENTS, defaultWideLineCap, WideLineCap` | Import |

**Exports:**
- Interfaces: `WideLineOptions`
- Functions: `wideLineGeometry`

---

### `packages/geometry/src/merge-groups.ts` - Reorders visible primitives into one indexed draw group per material.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `geometryPrimitiveRange, copyGeometryStreams, BufferGeometry, GeometryGroup` | Import |

**Exports:**
- Functions: `mergeGroups`, `splitGeometryByMaterial`

---

### `packages/geometry/src/geometry.ts` - §53's `Geometry` base and its `BoundingVolume` — the two declarations the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |
| `@fourjs/math` | `Vector3` |

**Exports:**
- Interfaces: `BoundingVolume`, `MutableBoundingVolume`
- Functions: `nextGeometryIdentifier`

---

### `packages/geometry/src/three-path-writer.ts` - three-path-writer module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path.js` | `advance, arcPoint, newCursor, Path` | Import |

**Exports:**
- Functions: `serializeThreePath`, `serializeThreeShape`

---

### `packages/geometry/src/shape-geometry.ts` - shape-geometry module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./contour-area.js` | `doubleSignedArea` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import |
| `./tessellation.js` | `openPolygonRing, Point2D` | Import |
| `./merge-geometries.js` | `mergeGeometries` | Import |
| `./primitives.js` | `polygonGeometry2D, PolygonGeometry2DOptions` | Import |

**Exports:**
- Functions: `shapeGeometry`

---

### `packages/geometry/src/tangent-frames.ts` - Builds a packed XYZW tangent stream for an indexed or unindexed triangle mesh.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |

**Exports:**
- Functions: `computeTangents`

---

### `packages/geometry/src/interleaved-stream.ts` - interleaved-stream module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./buffer-attribute.js` | `BufferAttribute, AttributeArray, AttributeRate, AttributeSize` | Import |

**Exports:**
- Classes: `InterleavedStream`
- Functions: `deinterleaveGeometry`

---

### `packages/geometry/src/quantize-attribute.ts` - Packs an interleaved position, UV or other float attribute to 8 or 16 bits

**Exports:**
- Interfaces: `QuantizedAttribute`
- Functions: `quantizeAttribute`, `dequantizeAttribute`, `quantizeUvs`

---

### `packages/geometry/src/forest-canopy.ts` - forest-canopy module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute` | Import |
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./polyhedron.js` | `icosahedronGeometry` | Import |
| `./merge-vertices.js` | `mergeVertices` | Import |

**Exports:**
- Functions: `forestCanopyGeometry`

---

### `packages/geometry/src/uv-conformal.ts` - Least squares conformal maps, solved with Jacobi-preconditioned conjugate gradients.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Functions: `triangleFrame`, `solveLSCM`

---

### `packages/geometry/src/extrusion-uvs.ts` - extrusion-uvs module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./tessellation.js` | `Point2D` | Import (type-only) |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Types: `ExtrusionUVMapper`
- Functions: `applyExtrusionUVs`

---

### `packages/geometry/src/svg-inline-style.ts` - svg-inline-style module

**Exports:**
- Functions: `applySvgInlineStyle`, `readSvgStylesheet`, `applySvgStylesheet`

---

### `packages/geometry/src/path-relative-ellipse.ts` - path-relative-ellipse module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path.js` | `advance, arcPoint, newCursor, Path, PathArcCommand` | Import |
| `./primitive-support.js` | `requirePositive` | Import |

**Exports:**
- Interfaces: `RelativePathEllipseOptions`
- Functions: `appendRelativePathEllipse`

---

### `packages/geometry/src/sculpt-selection.ts` - sculpt-selection module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-geometry.js` | `BufferGeometry` | Import (type-only) |
| `./primitives-3d.js` | `Point3D` | Import (type-only) |

**Exports:**
- Functions: `selectSculptSurface`

---

### `packages/geometry/src/storage-buffer-attribute.ts` - A typed-array constructor a storage attribute may allocate with. The

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./buffer-attribute.js` | `BufferAttribute, AttributeArray, AttributeSize` | Import |

**Exports:**
- Classes: `StorageBufferAttribute`, `StorageInstancedBufferAttribute`
- Types: `StorageTypeClass`

---

<a id="packages-materials-dependencies"></a>

## Packages/materials Dependencies

### `packages/materials/src/wood-noise.ts` - wood-noise module

**Exports:**
- Functions: `woodNoise`, `woodCells`

---

### `packages/materials/src/depth-material.ts` - depth-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./graph-displacement.js` | `graphDisplacedPosition, GraphDisplacementOptions` | Import |
| `./graph-texture-uv.js` | `graphTextureUv` | Import |
| `./texture-uv-transform.js` | `TextureUvTransform` | Import (type-only) |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./node-material-builder.js` | `NodeMaterialBuilder` | Import |
| `./node-material.js` | `NodeMaterial` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Interfaces: `DepthMaterialOptions`
- Types: `DepthPacking`
- Functions: `createDepthMaterial`

---

### `packages/materials/src/shader-code-nodes.ts` - r187 `nodes/code` — the `CodeNode`, `ExpressionNode`, `FunctionNode` and

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, ShaderValueType` | Import |

**Exports:**
- Classes: `ShaderCodeNode`, `ShaderFunctionNode`
- Interfaces: `ShaderSnippetInput`, `ShaderSnippetFunction`
- Types: `ShaderSnippetType`, `ShaderCodeLanguage`
- Functions: `shaderCodeNode`, `shaderExpressionNode`, `shaderFunctionNode`, `shaderFunctionCallNode`, `shaderCall`, `shaderCall`, `shaderCall`

---

### `packages/materials/src/shader-input-overrides.ts` - Instantiate one expression from a saved graph, replacing selected source nodes

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |
| `./shader-graph.js` | `MAX_SHADER_GRAPH_NODES, analyzeShaderGraph, forEachShaderNodeReference, resolveShaderSelect, ShaderGraph, ShaderNodeId` | Import |

**Exports:**
- Interfaces: `ShaderInputContext`
- Functions: `mergeShaderInputContexts`, `overrideShaderInputs`

---

### `packages/materials/src/shadow-material.ts` - shadow-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lit-material.js` | `LitMaterial, LitMaterialOptions` | Import |

**Exports:**
- Classes: `ShadowMaterial`

---

### `packages/materials/src/shader-js.ts` - r187 `js(src, includes)` — the host-only member of the `nodes/code` family

**Exports:**
- Classes: `ShaderJsNode`
- Functions: `shaderJs`
- Constants: `SHADER_JS_LANGUAGE`

---

### `packages/materials/src/shader-function.ts` - A reusable, data-declared operator lowered to the existing closed IR. No

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, isShaderIntegerType, analyzeShaderGraph, freezeShaderGraph, forEachShaderNodeReference, ShaderGraph, ShaderNodeId, ShaderValueType` | Import |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Classes: `ShaderFunction`
- Interfaces: `ShaderFunctionInput`, `ShaderFunctionDefinition`

---

### `packages/materials/src/materialx-coordinates.ts` - materialx-coordinates module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-uv.js` | `rotateMaterialXVector` | Import |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `MaterialXPlacement`
- Functions: `materialXAntialiasedStep`, `materialXDirectionalRamp`, `materialXFourCornerRamp`, `materialXPlace2d`, `materialXHeightToNormal`

---

### `packages/materials/src/normal-material.ts` - normal-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./graph-displacement.js` | `graphDisplacedPosition, GraphDisplacementOptions` | Import |
| `./graph-surface-normal.js` | `graphWorldSurfaceNormal, SurfaceNormalMaps` | Import |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./node-material-builder.js` | `NodeMaterialBuilder, ShaderExpression` | Import |
| `./node-material.js` | `NodeMaterial` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Interfaces: `NormalMaterialOptions`
- Functions: `createNormalMaterial`

---

### `packages/materials/src/capabilities.ts` - This package's §81 capability token (RFC 0002).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-operators.js` | `ShaderOperatorRegistry` | Import (type-only) |

**Exports:**
- Constants: `SHADER_OPERATORS`

---

### `packages/materials/src/unlit-material.ts` - `UnlitMaterial` (§57) — a flat RGBA color, optionally multiplied by a texture

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorRGBA` |
| `@fourjs/math` | `ColorRGBA` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `Material, MaterialOptions` | Import |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Classes: `UnlitMaterial`
- Interfaces: `UnlitMaterialOptions`
- Re-exports: `ColorRGBA`

---

### `packages/materials/src/shader-shadow-pcf.ts` - Inputs for {@link shaderPcfShadowFilter}, mirroring the r187

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-uv.js` | `interleavedGradientNoise, vogelDiskSample` | Import |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderPcfShadowFilterOptions`, `ShaderPointDiskShadowFilterOptions`
- Functions: `shaderPcfShadowFilter`, `shaderPointShadowFilter`

---

### `packages/materials/src/shader-mesh-normals.ts` - shader-mesh-normals module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialSide` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderMeshNormalInputs`
- Functions: `shaderTransformNormal`, `shaderMeshNormals`

---

### `packages/materials/src/shader-diagnostics.ts` - shader-diagnostics module

**Exports:**
- Classes: `ShaderStackTrace`, `ShaderGraphError`
- Interfaces: `ShaderAuthorFrame`

---

### `packages/materials/src/toon-shader-material.ts` - toon-shader-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./node-material-builder.js` | `NodeMaterialBuilder, ShaderExpression` | Import |
| `./node-material.js` | `NodeMaterial` | Import |

**Exports:**
- Interfaces: `ToonShaderMaterialOptions`
- Functions: `isToonShaderMaterial`, `createToonShaderMaterial`

---

### `packages/materials/src/shader-time-rtt.ts` - Uniform name a {@link shaderDeltaTime} graph reads: seconds elapsed on the

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderGraphBuilder` | Import |
| `./node-material-builder.js` | `ShaderExpression, ShaderOperand` | Import (type-only) |
| `./shader-graph.js` | `ShaderGraph` | Import (type-only) |

**Exports:**
- Classes: `ShaderFrameClock`
- Interfaces: `ShaderRTTOptions`, `ShaderRTTPass`, `ShaderRTT`
- Functions: `shaderDeltaTime`, `shaderFrameId`, `shaderRTT`
- Constants: `SHADER_DELTA_TIME_UNIFORM`, `SHADER_FRAME_ID_UNIFORM`, `SHADER_RTT_TEXTURE`

---

### `packages/materials/src/shader-loop-utils.ts` - r187 `nodes/utils` loop, event, debug, sampling, rotation and mip helpers

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `EulerOrder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-function.js` | `ShaderFunction` | Import |
| `./shader-uv.js` | `rotateShaderPosition` | Import |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Classes: `ShaderEventNode`
- Interfaces: `ShaderDebugReport`, `ShaderLoopNodeOptions`
- Types: `ShaderDebugStage`, `ShaderEventUpdateType`, `ShaderEventType`
- Functions: `shaderLoopNode`, `shaderFunctionOverloadingNode`, `shaderEventNode`, `shaderDebugNode`, `shaderSampleNode`, `shaderRotateNode`, `shaderMaxMipLevelNode`

---

### `packages/materials/src/node-material-builder.ts` - The fluent authoring surface over `shader-graph.ts`'s IR (§60; RFC 0001).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix2, Matrix3, Matrix4, Vector2, Vector3, Vector4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-diagnostics.js` | `ShaderGraphError, ShaderStackTrace` | Import |
| `./shader-graph.js` | `MAX_SHADER_GRAPH_NODES, isShaderIntegerType, SHADER_VALUE_COMPONENTS, analyzeShaderGraph, analyzeShaderNodeType, forEachShaderNodeReference, ShaderAttributeName, ShaderCustomAttribute, ShaderBinaryOp, ShaderPackedOp, ShaderIntegerType, ShaderInputType, ShaderPrecision, ShaderFloatType, ShaderComparisonOp, ShaderTernaryOp, ShaderDomain, ShaderGraph, ShaderLightMember, ShaderNode, ShaderNodeId, ShaderStorageElementType, ShaderUnaryOp, ShaderValueType` | Import |
| `./node-material.js` | `NodeMaterial, NodeMaterialOptions` | Import |
| `./shader-tsl-fn-call.js` | `isShaderTslFnCallResult, ShaderTslFnCallResult` | Import |
| `./texture.js` | `integerSampleType, MaterialTexture` | Import |

**Exports:**
- Classes: `ShaderExpression`, `ShaderVariable`, `ShaderGraphOutput`, `ShaderGraphBuilder`, `NodeMaterialBuilder`
- Interfaces: `ShaderFoldControl`
- Types: `ShaderOperand`, `ShaderInputValue`
- Functions: `shaderTypeForWidth`, `graphCameraBasis`

---

### `packages/materials/src/graph-texture-uv.ts` - graph-texture-uv module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `NodeMaterialBuilder, ShaderExpression` | Import (type-only) |
| `./texture-uv-transform.js` | `writeTextureUvTransform, TextureUvTransform` | Import |

**Exports:**
- Functions: `graphTextureUv`

---

### `packages/materials/src/shader-fog.ts` - shader-fog module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `shaderRangeFogFactor`, `shaderDensityFogFactor`, `shaderExponentialHeightFogFactor`, `shaderFog`

---

### `packages/materials/src/shader-bicubic.ts` - shader-bicubic module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `shaderTextureBicubicLevel`, `shaderTextureBicubic`

---

### `packages/materials/src/shader-viewport-texture.ts` - Depth attachment sampler for {@link shaderViewportDepthTexture}. Screen passes

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `shaderScreenUv`, `shaderViewportTexture`, `shaderViewportSharedTexture`, `shaderViewportDepthTexture`, `shaderViewportMipTexture`, `shaderViewportOpaqueMipTexture`
- Constants: `SHADER_VIEWPORT_COLOR_SAMPLER`, `SHADER_VIEWPORT_DEPTH_SAMPLER`, `SHADER_VIEWPORT_SHARED_SAMPLER`

---

### `packages/materials/src/stencil-state.ts` - `StencilState` (§57, §67) — the per-material stencil test, write mask, and

**Exports:**
- Classes: `StencilState`
- Interfaces: `StencilStateOptions`
- Types: `StencilFunc`, `StencilOp`
- Constants: `STENCIL_FUNCS`, `MAX_STENCIL_VALUE`

---

### `packages/materials/src/uniform-group.ts` - uniform-group module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, ShaderValueType` | Import |
| `./node-material.js` | `NodeMaterial` | Import (type-only) |

**Exports:**
- Classes: `MaterialUniformGroup`

---

### `packages/materials/src/shader-code-wrappers.ts` - r187 `nodes/tsl` `Fn` and `nodes/utils/Timer.js` `time` (three@0.187.0).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, ShaderValueType` | Import |
| `./shader-tsl-fn-call.js` | `ShaderTslFnCallResult` | Import |

**Exports:**
- Interfaces: `ShaderTslFnInput`
- Types: `ShaderTslFnCall`, `ShaderTslFnArgument`, `ShaderTslFnParameters`, `ShaderTslFnLayout`, `ShaderTslFn`
- Functions: `shaderTime`, `shaderTslFn`
- Constants: `SHADER_TIME_UNIFORM`

---

### `packages/materials/src/shader-color-adjustment.ts` - shader-color-adjustment module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderCdlOptions`
- Functions: `shaderLuminance`, `shaderGrayscale`, `shaderSaturation`, `shaderVibrance`, `shaderHue`, `shaderPosterize`, `shaderCdl`, `shaderRgbToHsv`, `shaderHsvToRgb`

---

### `packages/materials/src/materialx-noise.ts` - materialx-noise module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderExpression, ShaderOperand` | Import (type-only) |
| `./shader-uv.js` | `rotateMaterialXVector` | Import |

**Exports:**
- Functions: `materialXPerlin`, `materialXCell`, `materialXFractal`, `materialXWorley`, `materialXUnifiedNoise`

---

### `packages/materials/src/wood-field.ts` - wood-field module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `parseColorRGB, srgbToLinearRGB, ColorRGB, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./wood-noise.js` | `woodNoise, woodCells` | Import |
| `./wood-presets.js` | `woodPresets, WoodParameters, WoodSpecies` | Import |

**Exports:**
- Functions: `createWoodSampler`

---

### `packages/materials/src/shader-billboard.ts` - shader-billboard module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderExpression, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderBillboardOptions`
- Functions: `shaderBillboard`

---

### `packages/materials/src/shader-eon-sh.ts` - r187's `FON_DirectionalAlbedo` — the polynomial fit of the directional

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |
| `./shader-bsdf.js` | `shaderDFGLUT` | Import |

**Exports:**
- Interfaces: `ShaderBrdfEonInputs`, `ShaderEonDirectionalAlbedoInputs`, `ShaderEnvironmentBrdfInputs`, `ShaderGetShIrradianceAtInputs`
- Functions: `shaderBrdfEon`, `shaderEonDirectionalAlbedo`, `shaderEnvironmentBrdf`, `shaderGetShIrradianceAt`

---

### `packages/materials/src/shader-projection.ts` - Builds r187 `ViewportDepthNode` depth or linear-depth output for the active view-space Z

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `DepthRange` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderViewportDepthOptions`
- Types: `ShaderViewportDepthScope`
- Functions: `shaderScreenPositionFromClip`, `shaderScreenPosition`, `shaderViewPosition`, `shaderIsBackgroundDepth`, `shaderNormalFromDepth`, `shaderViewZToOrthographicDepth`, `shaderViewZToReversedOrthographicDepth`, `shaderOrthographicDepthToViewZ`, `shaderViewZToPerspectiveDepth`, `shaderViewZToReversedPerspectiveDepth`, `shaderPerspectiveDepthToViewZ`, `shaderViewZToLogarithmicDepth`, `shaderLogarithmicDepthToViewZ`, `shaderProjectionDepth`, `shaderViewportDepth`, `shaderViewportLinearDepth`

---

### `packages/materials/src/shader-color-space.ts` - shader-color-space module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorManagement` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderColorSpaceOptions`
- Functions: `shaderWorkingLuminanceCoefficients`, `shaderSrgbToLinear`, `shaderLinearToSrgb`, `shaderConvertColorSpace`, `shaderPremultiplyAlpha`, `shaderUnpremultiplyAlpha`

---

### `packages/materials/src/shader-math-nodes.ts` - shader-math-nodes module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |
| `./shader-graph.js` | `ShaderBinaryOp, ShaderTernaryOp, ShaderUnaryOp, ShaderValueType` | Import (type-only) |

**Exports:**
- Types: `TslShaderConstantName`
- Functions: `shaderTslConstant`, `shaderMathNode`, `shaderOperatorNode`, `shaderConditionalNode`, `shaderBitcastNode`, `shaderBitcountNode`, `shaderPackFloatNode`, `shaderUnpackFloatNode`, `shaderPacked4x8IntegerNode`
- Constants: `TSL_SHADER_EPSILON`, `TSL_SHADER_INFINITY`, `TSL_SHADER_PI`, `TSL_SHADER_HALF_PI`, `TSL_SHADER_PI2`, `TSL_SHADER_TWO_PI`

---

### `packages/materials/src/fit-texture-uv.ts` - fit-texture-uv module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture-uv-transform.js` | `TextureUvTransform` | Import (type-only) |

**Exports:**
- Functions: `fitTextureUv`

---

### `packages/materials/src/shader-range.ts` - TSL `nodes/geometry` `RangeNode` / `range` (three@0.187.0

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, isShaderIntegerType, ShaderValueType` | Import |
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderExpression, ShaderOperand` | Import (type-only) |

**Exports:**
- Classes: `ShaderRangeNode`
- Interfaces: `ShaderRangeOptions`
- Types: `ShaderRangeWidth`
- Functions: `shaderRange`, `shaderRangeType`

---

### `packages/materials/src/shader-shadow-basic.ts` - Options for the planar shadow filters, which mirror the r187

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderPlanarShadowFilterOptions`, `ShaderPointShadowFilterOptions`
- Functions: `shaderBasicShadowFilter`, `shaderBasicPointShadowFilter`, `shaderVSMShadowFilter`

---

### `packages/materials/src/shader-reference.ts` - TSL `nodes/accessors` `ReferenceBaseNode` and its `reference$1` factory

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `ShaderFloatType` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Classes: `ShaderReferenceNode`
- Interfaces: `ShaderReference`
- Types: `ShaderReferenceType`, `ShaderReferenceTarget`
- Functions: `shaderReference`

---

### `packages/materials/src/shader-variants.ts` - A finite, declarative family of compile-time graph alternatives. Each key

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `analyzeShaderGraph, freezeShaderGraph, ShaderGraph` | Import |

**Exports:**
- Classes: `ShaderVariantSet`

---

### `packages/materials/src/index.ts` - §81's materials / shader-node token (RFC 0002): declared here;

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-clipping.js` | `applyShaderClipping, ShaderClippingOptions` | Re-export |
| `./graph-surface-normal.js` | `shaderBumpMap, shaderBumpNormal, shaderNormalMap, ShaderBumpMapOptions, ShaderNormalMapOptions` | Re-export |
| `./shader-front-facing.js` | `shaderDirectionToFaceDirection, shaderNegateOnBackSide` | Re-export |
| `./shader-mesh-tangents.js` | `shaderMeshTangents, ShaderMeshTangentInputs` | Re-export |
| `./shader-mesh-normals.js` | `shaderMeshNormals, shaderTransformNormal, ShaderMeshNormalInputs` | Re-export |
| `./shader-mesh-positions.js` | `shaderMeshPositions, ShaderMeshPositionInputs` | Re-export |
| `./shader-texture-accessors.js` | `shaderVolumeNormal, shaderParallaxCorrectNormal, shaderBlurredTexture` | Re-export |
| `./shader-bsdf.js` | `shaderBrdfGgx, shaderBrdfLambert, shaderBrdfSheen, shaderDFGLUT, shaderDGGX, shaderDGGXAnisotropic, shaderFSchlick, shaderGetGeometryRoughness, shaderGetRoughness, shaderSchlickToF0, shaderVGGXSmithCorrelated, shaderVGGXSmithCorrelatedAnisotropic, ShaderBrdfGgxInputs` | Re-export |
| `./shader-viewport-texture.js` | `SHADER_VIEWPORT_COLOR_SAMPLER, SHADER_VIEWPORT_DEPTH_SAMPLER, SHADER_VIEWPORT_SHARED_SAMPLER, shaderScreenUv, shaderViewportTexture, shaderViewportSharedTexture, shaderViewportDepthTexture, shaderViewportMipTexture, shaderViewportOpaqueMipTexture` | Re-export |
| `./capabilities.js` | `SHADER_OPERATORS` | Re-export |
| `./shader-operators.js` | `ShaderOperatorRegistry` | Re-export |
| `./subsurface-material.js` | `createClassicLightingMaterial, shaderPhongShininess, ClassicLightingOptions, ClassicLightingInputs, SurfaceLightingModel, LightingSurface, RectAreaLightingFrame, IndirectLightingInputs, createSubsurfaceMaterial, SubsurfaceMaterialOptions` | Re-export |
| `./shadow-material.js` | `ShadowMaterial` | Re-export |
| `./lit-material.js` | `LitMaterial` | Re-export |
| `./material.js` | `Material, resolveMaterialSide` | Re-export |
| `./node-material.js` | `NodeMaterial` | Re-export |
| `./node-material-observer.js` | `NODE_MATERIAL_REFRESH_UNIFORMS, NodeMaterialObserver, NodeMaterialObservation` | Re-export |
| `./shader-range.js` | `ShaderRangeNode, shaderRange, shaderRangeType, ShaderRangeOptions, ShaderRangeWidth` | Re-export |
| `./shader-reference.js` | `ShaderReferenceNode, shaderReference, ShaderReference, ShaderReferenceTarget, ShaderReferenceType` | Re-export |
| `./shader-struct.js` | `ShaderStructType, ShaderStructValue` | Re-export |
| `./shader-diagnostics.js` | `ShaderGraphError, ShaderStackTrace, ShaderAuthorFrame` | Re-export |
| `./shader-uniform-array.js` | `ShaderUniformArray` | Re-export |
| `./shader-pmrem.js` | `shaderPmremLevel, shaderPmremTexture, ShaderPmremTextureOptions` | Re-export |
| `./node-material-builder.js` | `NodeMaterialBuilder, ShaderExpression, ShaderVariable, ShaderGraphBuilder, shaderTypeForWidth, ShaderGraphOutput` | Re-export |
| `./shader-graph.js` | `MAX_SHADER_GRAPH_NODES, MAX_SHADER_GRAPH_DEFINES, MAX_SHADER_GRAPH_STORAGE, MAX_SHADER_GRAPH_TEXTURES, MAX_SHADER_STORAGE_COUNT, shaderStorageStride, isShaderComparison, isShaderIntegerType, SHADER_ATTRIBUTE_TYPES, SHADER_LIGHT_ARRAY_TYPES, SHADER_LIGHT_SCALAR_TYPES, SHADER_LIGHT_SLOTS, SHADER_POSITIONAL_LIGHT_SLOTS, SHADER_VALUE_COMPONENTS, shaderColorAttachmentIndex, analyzeShaderGraph, shaderNodeUseCounts, graphForTangentStream, forEachShaderNodeReference, freezeShaderGraph, resolveShaderSelect, shaderDefineKey, specializeShaderGraph` | Re-export |
| `./shader-storage.js` | `ShaderStorageBuffer, createShaderComponentArray` | Re-export |
| `./sprite-material.js` | `SpriteMaterial, shaderSpriteNodeClipPosition` | Re-export |
| `./stencil-state.js` | `MAX_STENCIL_VALUE, StencilState` | Re-export |
| `./toon-material.js` | `ToonMaterial, ToonMaterialOptions` | Re-export |
| `./standard-material.js` | `StandardMaterial` | Re-export |
| `./texture.js` | `integerSampleType, shaderTextureValueType` | Re-export |
| `./texture-uv-transform.js` | `STANDARD_TEXTURE_SLOTS` | Re-export |
| `./unlit-material.js` | `UnlitMaterial` | Re-export |
| `./fit-texture-uv.js` | `fitTextureUv` | Re-export |
| `./map-texture-uv.js` | `mapTextureUv` | Re-export |
| `./resource-memory.js` | `liveMaterialCount` | Re-export |
| `./shader-fragment-scope.js` | `ShaderFragmentScope, ShaderFragmentFactory` | Re-export |
| `./shader-sub-builds.js` | `ShaderSubBuilds` | Re-export |
| `./shader-function.js` | `ShaderFunction` | Re-export |
| `./shader-constructors.js` | `shaderBool, shaderBvec2, shaderBvec3, shaderBvec4, shaderColor, shaderConvert, shaderDefined, shaderElement, shaderFloat, shaderInt, shaderIvec2, shaderIvec3, shaderIvec4, shaderMat2, shaderMat3, shaderMat4, shaderSplit, shaderUint, shaderUvec2, shaderUvec3, shaderUvec4, shaderVec2, shaderVec3, shaderVec4` | Re-export |
| `./shader-tsl-authoring.js` | `ShaderIfBuilder, ShaderTslStack, ShaderTslSwitchBuilder, shaderAddMethodChaining, shaderAddNodeElement, shaderAddNodeElementLog, shaderFn, shaderGetConstNodeType, shaderGetCurrentStack, shaderIf, shaderIfElseColor, shaderNodeArray, shaderNodeImmutable, shaderNodeObject, shaderNodeObjectAssignable, shaderNodeObjects, shaderNodeProxy, shaderNodeProxyAssignable, shaderNodeProxyConstructor, shaderSetCurrentStack, shaderShaderNode, shaderStack, shaderSwitch` | Re-export |
| `./shader-structural.js` | `shaderArrayElementNode, shaderConvertNode, shaderFlipNode, shaderJoinNode, shaderMemberNode, shaderSetNode, shaderSplitNode, shaderStorageElementNode` | Re-export |
| `./shader-loop-utils.js` | `ShaderEventNode, shaderDebugNode, shaderEventNode, shaderFunctionOverloadingNode, shaderLoopNode, shaderMaxMipLevelNode, shaderRotateNode, shaderSampleNode` | Re-export |
| `./shader-variants.js` | `ShaderVariantSet` | Re-export |
| `./shader-source-map.js` | `createShaderSourceMap, inspectShaderNode` | Re-export |
| `./hull-outline-material.js` | `HullOutlineMaterial, HullOutlineOptions` | Re-export |
| `./matcap-material.js` | `createMatcapMaterial, shaderMatcapUv, MatcapMaterialOptions` | Re-export |
| `./custom-blending.js` | `customBlending, CustomBlendState, CustomBlendOptions, BlendEquation, BlendFactor` | Re-export |
| `./shader-line-dash.js` | `shaderLineDashMask, shaderLineDashDistance` | Re-export |
| `./point-material.js` | `PointMaterial, ShaderPointMaterial, shaderPointSpriteClipPosition, shaderPointSpriteNodeClipPosition, PointMaterialOptions, ShaderPointNodeOverrides` | Re-export |
| `./shader-input-overrides.js` | `mergeShaderInputContexts, overrideShaderInputs` | Re-export |
| `./uniform-group.js` | `MaterialUniformGroup` | Re-export |
| `./toon-shader-material.js` | `createToonShaderMaterial, isToonShaderMaterial, ToonShaderMaterialOptions` | Re-export |
| `./wood-field.js` | `createWoodSampler` | Re-export |
| `./wood-presets.js` | `woodPresets, WoodSpecies, WoodParameters` | Re-export |
| `./distance-material.js` | `createDistanceMaterial, DistanceMaterialOptions` | Re-export |
| `./normal-material.js` | `createNormalMaterial, NormalMaterialOptions` | Re-export |
| `./depth-material.js` | `createDepthMaterial, DepthMaterialOptions, DepthPacking` | Re-export |
| `./shader-blend.js` | `blendShaderColors, ShaderBlendMode` | Re-export |
| `./shader-color-adjustment.js` | `shaderLuminance, shaderGrayscale, shaderSaturation, shaderVibrance, shaderHue, shaderPosterize, shaderCdl, shaderHsvToRgb, shaderRgbToHsv, ShaderCdlOptions` | Re-export |
| `./shader-display-reference.js` | `referenceBlendBurn, referenceBlendColor, referenceBlendDodge, referenceBlendOverlay, referenceBlendScreen, referenceShaderCdl, referenceShaderGrayscale, referenceShaderHue, referenceShaderLuminance, referenceShaderPosterize, referenceShaderSaturation, referenceShaderVibrance, SHADER_DISPLAY_REFERENCE_LUMA` | Re-export |
| `./shader-bicubic.js` | `shaderTextureBicubic, shaderTextureBicubicLevel` | Re-export |
| `./shader-tangent-frame.js` | `shaderCotangentFrame, shaderParallaxDirection, shaderParallaxUv, shaderAnisotropicBentNormal` | Re-export |
| `./shader-color-space.js` | `shaderSrgbToLinear, shaderLinearToSrgb, shaderConvertColorSpace, shaderWorkingLuminanceCoefficients, shaderPremultiplyAlpha, shaderUnpremultiplyAlpha, ShaderColorSpaceOptions` | Re-export |
| `./shader-triangle-noise.js` | `shaderTriangleNoise3d` | Re-export |
| `./shader-uv.js` | `depthSafeShaderUv, DepthSafeShaderUvOptions, rotateShaderUv, rotateShaderPosition, rotateMaterialXVector, spherizeShaderUv, shaderCoordinateRandom, ShaderRandomVariant, spriteSheetShaderUv, shaderChecker, shaderShapeCircle, equirectShaderUv, equirectShaderDirection, interleavedGradientNoise, vogelDiskSample` | Re-export |
| `./shader-billboard.js` | `shaderBillboard, ShaderBillboardOptions` | Re-export |
| `./shader-curves.js` | `shaderParabola, shaderGain, shaderPowerCurve, shaderSinc` | Re-export |
| `./shader-screen.js` | `shaderScreenNode, ShaderScreenScope` | Re-export |
| `./shader-projection.js` | `shaderScreenPositionFromClip, shaderScreenPosition, shaderViewPosition, shaderNormalFromDepth, shaderIsBackgroundDepth, shaderViewZToOrthographicDepth, shaderViewZToReversedOrthographicDepth, shaderOrthographicDepthToViewZ, shaderViewZToPerspectiveDepth, shaderViewZToReversedPerspectiveDepth, shaderPerspectiveDepthToViewZ, shaderViewZToLogarithmicDepth, shaderLogarithmicDepthToViewZ, shaderProjectionDepth, shaderViewportDepth, shaderViewportLinearDepth, ShaderViewportDepthScope, ShaderViewportDepthOptions` | Re-export |
| `./shader-fog.js` | `shaderRangeFogFactor, shaderDensityFogFactor, shaderExponentialHeightFogFactor, shaderFog` | Re-export |
| `./materialx-coordinates.js` | `materialXAntialiasedStep, materialXDirectionalRamp, materialXHeightToNormal, materialXFourCornerRamp, materialXPlace2d, MaterialXPlacement` | Re-export |
| `./materialx-numeric.js` | `materialXAtan2, materialXSafePower, materialXContrast, materialXSmoothstep, materialXConditional, materialXSeparate` | Re-export |
| `./materialx-noise.js` | `materialXPerlin, materialXCell, materialXFractal, materialXWorley, materialXUnifiedNoise` | Re-export |
| `./shader-math-nodes.js` | `TSL_SHADER_EPSILON, TSL_SHADER_HALF_PI, TSL_SHADER_INFINITY, TSL_SHADER_PI, TSL_SHADER_PI2, TSL_SHADER_TWO_PI, shaderBitcastNode, shaderBitcountNode, shaderConditionalNode, shaderMathNode, shaderOperatorNode, shaderPackFloatNode, shaderPacked4x8IntegerNode, shaderTslConstant, shaderUnpackFloatNode, TslShaderConstantName` | Re-export |
| `./shader-code-nodes.js` | `ShaderCodeNode, ShaderFunctionNode, shaderCall, shaderCodeNode, shaderExpressionNode, shaderFunctionCallNode, shaderFunctionNode` | Re-export |
| `./shader-js.js` | `ShaderJsNode, shaderJs` | Re-export |
| `./shader-ltc.js` | `shaderLtcEvaluate, shaderLtcEvaluateVolume, shaderLtcUv` | Re-export |
| `./shader-time-rtt.js` | `SHADER_DELTA_TIME_UNIFORM, SHADER_FRAME_ID_UNIFORM, SHADER_RTT_TEXTURE, ShaderFrameClock, shaderDeltaTime, shaderFrameId, shaderRTT, ShaderRTTOptions, ShaderRTTPass, ShaderRTT` | Re-export |
| `./shader-code-wrappers.js` | `SHADER_TIME_UNIFORM, shaderTslFn, shaderTime, ShaderTslFn, ShaderTslFnArgument, ShaderTslFnInput, ShaderTslFnParameters, ShaderTslFnLayout` | Re-export |
| `./shader-eon-sh.js` | `shaderBrdfEon, shaderEnvironmentBrdf, shaderEonDirectionalAlbedo, shaderGetShIrradianceAt` | Re-export |
| `./shader-shadow-basic.js` | `shaderBasicPointShadowFilter, shaderBasicShadowFilter, shaderVSMShadowFilter, ShaderPlanarShadowFilterOptions, ShaderPointShadowFilterOptions` | Re-export |
| `./shader-shadow-pcf.js` | `shaderPcfShadowFilter, shaderPointShadowFilter, ShaderPcfShadowFilterOptions, ShaderPointDiskShadowFilterOptions` | Re-export |
| `./shader-screen-bindings.js` | `shaderFrontFacing, shaderScreenCoordinate, shaderScreenSize, shaderViewport` | Re-export |
| `./shader-operators.js` | `ShaderOperatorFactory` | Re-export (type-only) |
| `./lit-material.js` | `LitMaterialOptions` | Re-export (type-only) |
| `./material.js` | `BlendMode, DepthFunc, PolygonOffset, MaterialOptions, MaterialSide` | Re-export (type-only) |
| `./node-material.js` | `NodeMaterialOptions` | Re-export (type-only) |
| `./node-material-builder.js` | `ShaderOperand, ShaderInputValue, ShaderFoldControl` | Re-export (type-only) |
| `./shader-graph.js` | `ShaderAttributeName, ShaderCustomAttribute, ShaderBinaryOp, ShaderComparisonOp, ShaderTernaryOp, ShaderDomain, ShaderGraph, ShaderGraphAnalysis, ShaderNode, ShaderNodeId, ShaderLightArrayMember, ShaderLightMember, ShaderLightScalarMember, ShaderReflection, ShaderStorageElementType, ShaderStorageReflection, ShaderTextureReflection, ShaderUnaryOp, ShaderIntegerType, ShaderInputType, ShaderPrecision, ShaderPackedOp, ShaderFloatType, ShaderUniformReflection, ShaderValueType` | Re-export (type-only) |
| `./sprite-material.js` | `ShaderSpriteNodeOverrides, SpriteMaterialOptions, SpriteTexture` | Re-export (type-only) |
| `./stencil-state.js` | `StencilFunc, StencilOp, StencilStateOptions` | Re-export (type-only) |
| `./standard-material.js` | `ColorRGB, StandardMaterialOptions` | Re-export (type-only) |
| `./texture.js` | `MaterialTexture, MaterialTextureFilter, MaterialTextureMinFilter, MaterialTextureWrap` | Re-export (type-only) |
| `./texture-uv-transform.js` | `StandardTextureSlot, StandardTextureTransforms, TextureUvTransform` | Re-export (type-only) |
| `./unlit-material.js` | `ColorRGBA, UnlitMaterialOptions` | Re-export (type-only) |
| `./shader-tsl-authoring.js` | `ShaderNodeProxyFactory, ShaderNodeProxySettings, ShaderTslAuthoringNode` | Re-export (type-only) |
| `./shader-function.js` | `ShaderFunctionDefinition, ShaderFunctionInput` | Re-export (type-only) |
| `./shader-loop-utils.js` | `ShaderDebugReport, ShaderDebugStage, ShaderEventType, ShaderEventUpdateType, ShaderLoopNodeOptions` | Re-export (type-only) |
| `./shader-source-map.js` | `ShaderNodeSnippet, ShaderSourceLocation, ShaderSourceMap` | Re-export (type-only) |
| `./shader-input-overrides.js` | `ShaderInputContext` | Re-export (type-only) |
| `./shader-code-nodes.js` | `ShaderCodeLanguage, ShaderSnippetFunction, ShaderSnippetInput, ShaderSnippetType` | Re-export (type-only) |
| `./shader-eon-sh.js` | `ShaderBrdfEonInputs, ShaderEnvironmentBrdfInputs, ShaderEonDirectionalAlbedoInputs, ShaderGetShIrradianceAtInputs` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `applyShaderClipping`, `ShaderClippingOptions`, `shaderBumpMap`, `shaderBumpNormal`, `shaderNormalMap`, `ShaderBumpMapOptions`, `ShaderNormalMapOptions`, `shaderDirectionToFaceDirection`, `shaderNegateOnBackSide`, `shaderMeshTangents`, `ShaderMeshTangentInputs`, `shaderMeshNormals`, `shaderTransformNormal`, `ShaderMeshNormalInputs`, `shaderMeshPositions`, `ShaderMeshPositionInputs`, `shaderVolumeNormal`, `shaderParallaxCorrectNormal`, `shaderBlurredTexture`, `shaderBrdfGgx`, `shaderBrdfLambert`, `shaderBrdfSheen`, `shaderDFGLUT`, `shaderDGGX`, `shaderDGGXAnisotropic`, `shaderFSchlick`, `shaderGetGeometryRoughness`, `shaderGetRoughness`, `shaderSchlickToF0`, `shaderVGGXSmithCorrelated`, `shaderVGGXSmithCorrelatedAnisotropic`, `ShaderBrdfGgxInputs`, `SHADER_VIEWPORT_COLOR_SAMPLER`, `SHADER_VIEWPORT_DEPTH_SAMPLER`, `SHADER_VIEWPORT_SHARED_SAMPLER`, `shaderScreenUv`, `shaderViewportTexture`, `shaderViewportSharedTexture`, `shaderViewportDepthTexture`, `shaderViewportMipTexture`, `shaderViewportOpaqueMipTexture`, `SHADER_OPERATORS`, `ShaderOperatorRegistry`, `createClassicLightingMaterial`, `shaderPhongShininess`, `ClassicLightingOptions`, `ClassicLightingInputs`, `SurfaceLightingModel`, `LightingSurface`, `RectAreaLightingFrame`, `IndirectLightingInputs`, `createSubsurfaceMaterial`, `SubsurfaceMaterialOptions`, `ShadowMaterial`, `LitMaterial`, `Material`, `resolveMaterialSide`, `NodeMaterial`, `NODE_MATERIAL_REFRESH_UNIFORMS`, `NodeMaterialObserver`, `NodeMaterialObservation`, `ShaderRangeNode`, `shaderRange`, `shaderRangeType`, `ShaderRangeOptions`, `ShaderRangeWidth`, `ShaderReferenceNode`, `shaderReference`, `ShaderReference`, `ShaderReferenceTarget`, `ShaderReferenceType`, `ShaderStructType`, `ShaderStructValue`, `ShaderGraphError`, `ShaderStackTrace`, `ShaderAuthorFrame`, `ShaderUniformArray`, `shaderPmremLevel`, `shaderPmremTexture`, `ShaderPmremTextureOptions`, `NodeMaterialBuilder`, `ShaderExpression`, `ShaderVariable`, `ShaderGraphBuilder`, `shaderTypeForWidth`, `ShaderGraphOutput`, `MAX_SHADER_GRAPH_NODES`, `MAX_SHADER_GRAPH_DEFINES`, `MAX_SHADER_GRAPH_STORAGE`, `MAX_SHADER_GRAPH_TEXTURES`, `MAX_SHADER_STORAGE_COUNT`, `shaderStorageStride`, `isShaderComparison`, `isShaderIntegerType`, `SHADER_ATTRIBUTE_TYPES`, `SHADER_LIGHT_ARRAY_TYPES`, `SHADER_LIGHT_SCALAR_TYPES`, `SHADER_LIGHT_SLOTS`, `SHADER_POSITIONAL_LIGHT_SLOTS`, `SHADER_VALUE_COMPONENTS`, `shaderColorAttachmentIndex`, `analyzeShaderGraph`, `shaderNodeUseCounts`, `graphForTangentStream`, `forEachShaderNodeReference`, `freezeShaderGraph`, `resolveShaderSelect`, `shaderDefineKey`, `specializeShaderGraph`, `ShaderStorageBuffer`, `createShaderComponentArray`, `SpriteMaterial`, `shaderSpriteNodeClipPosition`, `MAX_STENCIL_VALUE`, `StencilState`, `ToonMaterial`, `ToonMaterialOptions`, `StandardMaterial`, `integerSampleType`, `shaderTextureValueType`, `STANDARD_TEXTURE_SLOTS`, `UnlitMaterial`, `fitTextureUv`, `mapTextureUv`, `liveMaterialCount`, `ShaderFragmentScope`, `ShaderFragmentFactory`, `ShaderSubBuilds`, `ShaderFunction`, `shaderBool`, `shaderBvec2`, `shaderBvec3`, `shaderBvec4`, `shaderColor`, `shaderConvert`, `shaderDefined`, `shaderElement`, `shaderFloat`, `shaderInt`, `shaderIvec2`, `shaderIvec3`, `shaderIvec4`, `shaderMat2`, `shaderMat3`, `shaderMat4`, `shaderSplit`, `shaderUint`, `shaderUvec2`, `shaderUvec3`, `shaderUvec4`, `shaderVec2`, `shaderVec3`, `shaderVec4`, `ShaderIfBuilder`, `ShaderTslStack`, `ShaderTslSwitchBuilder`, `shaderAddMethodChaining`, `shaderAddNodeElement`, `shaderAddNodeElementLog`, `shaderFn`, `shaderGetConstNodeType`, `shaderGetCurrentStack`, `shaderIf`, `shaderIfElseColor`, `shaderNodeArray`, `shaderNodeImmutable`, `shaderNodeObject`, `shaderNodeObjectAssignable`, `shaderNodeObjects`, `shaderNodeProxy`, `shaderNodeProxyAssignable`, `shaderNodeProxyConstructor`, `shaderSetCurrentStack`, `shaderShaderNode`, `shaderStack`, `shaderSwitch`, `shaderArrayElementNode`, `shaderConvertNode`, `shaderFlipNode`, `shaderJoinNode`, `shaderMemberNode`, `shaderSetNode`, `shaderSplitNode`, `shaderStorageElementNode`, `ShaderEventNode`, `shaderDebugNode`, `shaderEventNode`, `shaderFunctionOverloadingNode`, `shaderLoopNode`, `shaderMaxMipLevelNode`, `shaderRotateNode`, `shaderSampleNode`, `ShaderVariantSet`, `createShaderSourceMap`, `inspectShaderNode`, `HullOutlineMaterial`, `HullOutlineOptions`, `createMatcapMaterial`, `shaderMatcapUv`, `MatcapMaterialOptions`, `customBlending`, `CustomBlendState`, `CustomBlendOptions`, `BlendEquation`, `BlendFactor`, `shaderLineDashMask`, `shaderLineDashDistance`, `PointMaterial`, `ShaderPointMaterial`, `shaderPointSpriteClipPosition`, `shaderPointSpriteNodeClipPosition`, `PointMaterialOptions`, `ShaderPointNodeOverrides`, `mergeShaderInputContexts`, `overrideShaderInputs`, `MaterialUniformGroup`, `createToonShaderMaterial`, `isToonShaderMaterial`, `ToonShaderMaterialOptions`, `createWoodSampler`, `woodPresets`, `WoodSpecies`, `WoodParameters`, `createDistanceMaterial`, `DistanceMaterialOptions`, `createNormalMaterial`, `NormalMaterialOptions`, `createDepthMaterial`, `DepthMaterialOptions`, `DepthPacking`, `blendShaderColors`, `ShaderBlendMode`, `shaderLuminance`, `shaderGrayscale`, `shaderSaturation`, `shaderVibrance`, `shaderHue`, `shaderPosterize`, `shaderCdl`, `shaderHsvToRgb`, `shaderRgbToHsv`, `ShaderCdlOptions`, `referenceBlendBurn`, `referenceBlendColor`, `referenceBlendDodge`, `referenceBlendOverlay`, `referenceBlendScreen`, `referenceShaderCdl`, `referenceShaderGrayscale`, `referenceShaderHue`, `referenceShaderLuminance`, `referenceShaderPosterize`, `referenceShaderSaturation`, `referenceShaderVibrance`, `SHADER_DISPLAY_REFERENCE_LUMA`, `shaderTextureBicubic`, `shaderTextureBicubicLevel`, `shaderCotangentFrame`, `shaderParallaxDirection`, `shaderParallaxUv`, `shaderAnisotropicBentNormal`, `shaderSrgbToLinear`, `shaderLinearToSrgb`, `shaderConvertColorSpace`, `shaderWorkingLuminanceCoefficients`, `shaderPremultiplyAlpha`, `shaderUnpremultiplyAlpha`, `ShaderColorSpaceOptions`, `shaderTriangleNoise3d`, `depthSafeShaderUv`, `DepthSafeShaderUvOptions`, `rotateShaderUv`, `rotateShaderPosition`, `rotateMaterialXVector`, `spherizeShaderUv`, `shaderCoordinateRandom`, `ShaderRandomVariant`, `spriteSheetShaderUv`, `shaderChecker`, `shaderShapeCircle`, `equirectShaderUv`, `equirectShaderDirection`, `interleavedGradientNoise`, `vogelDiskSample`, `shaderBillboard`, `ShaderBillboardOptions`, `shaderParabola`, `shaderGain`, `shaderPowerCurve`, `shaderSinc`, `shaderScreenNode`, `ShaderScreenScope`, `shaderScreenPositionFromClip`, `shaderScreenPosition`, `shaderViewPosition`, `shaderNormalFromDepth`, `shaderIsBackgroundDepth`, `shaderViewZToOrthographicDepth`, `shaderViewZToReversedOrthographicDepth`, `shaderOrthographicDepthToViewZ`, `shaderViewZToPerspectiveDepth`, `shaderViewZToReversedPerspectiveDepth`, `shaderPerspectiveDepthToViewZ`, `shaderViewZToLogarithmicDepth`, `shaderLogarithmicDepthToViewZ`, `shaderProjectionDepth`, `shaderViewportDepth`, `shaderViewportLinearDepth`, `ShaderViewportDepthScope`, `ShaderViewportDepthOptions`, `shaderRangeFogFactor`, `shaderDensityFogFactor`, `shaderExponentialHeightFogFactor`, `shaderFog`, `materialXAntialiasedStep`, `materialXDirectionalRamp`, `materialXHeightToNormal`, `materialXFourCornerRamp`, `materialXPlace2d`, `MaterialXPlacement`, `materialXAtan2`, `materialXSafePower`, `materialXContrast`, `materialXSmoothstep`, `materialXConditional`, `materialXSeparate`, `materialXPerlin`, `materialXCell`, `materialXFractal`, `materialXWorley`, `materialXUnifiedNoise`, `TSL_SHADER_EPSILON`, `TSL_SHADER_HALF_PI`, `TSL_SHADER_INFINITY`, `TSL_SHADER_PI`, `TSL_SHADER_PI2`, `TSL_SHADER_TWO_PI`, `shaderBitcastNode`, `shaderBitcountNode`, `shaderConditionalNode`, `shaderMathNode`, `shaderOperatorNode`, `shaderPackFloatNode`, `shaderPacked4x8IntegerNode`, `shaderTslConstant`, `shaderUnpackFloatNode`, `TslShaderConstantName`, `ShaderCodeNode`, `ShaderFunctionNode`, `shaderCall`, `shaderCodeNode`, `shaderExpressionNode`, `shaderFunctionCallNode`, `shaderFunctionNode`, `ShaderJsNode`, `shaderJs`, `shaderLtcEvaluate`, `shaderLtcEvaluateVolume`, `shaderLtcUv`, `SHADER_DELTA_TIME_UNIFORM`, `SHADER_FRAME_ID_UNIFORM`, `SHADER_RTT_TEXTURE`, `ShaderFrameClock`, `shaderDeltaTime`, `shaderFrameId`, `shaderRTT`, `ShaderRTTOptions`, `ShaderRTTPass`, `ShaderRTT`, `SHADER_TIME_UNIFORM`, `shaderTslFn`, `shaderTime`, `ShaderTslFn`, `ShaderTslFnArgument`, `ShaderTslFnInput`, `ShaderTslFnParameters`, `ShaderTslFnLayout`, `shaderBrdfEon`, `shaderEnvironmentBrdf`, `shaderEonDirectionalAlbedo`, `shaderGetShIrradianceAt`, `shaderBasicPointShadowFilter`, `shaderBasicShadowFilter`, `shaderVSMShadowFilter`, `ShaderPlanarShadowFilterOptions`, `ShaderPointShadowFilterOptions`, `shaderPcfShadowFilter`, `shaderPointShadowFilter`, `ShaderPcfShadowFilterOptions`, `ShaderPointDiskShadowFilterOptions`, `shaderFrontFacing`, `shaderScreenCoordinate`, `shaderScreenSize`, `shaderViewport`, `ShaderOperatorFactory`, `LitMaterialOptions`, `BlendMode`, `DepthFunc`, `PolygonOffset`, `MaterialOptions`, `MaterialSide`, `NodeMaterialOptions`, `ShaderOperand`, `ShaderInputValue`, `ShaderFoldControl`, `ShaderAttributeName`, `ShaderCustomAttribute`, `ShaderBinaryOp`, `ShaderComparisonOp`, `ShaderTernaryOp`, `ShaderDomain`, `ShaderGraph`, `ShaderGraphAnalysis`, `ShaderNode`, `ShaderNodeId`, `ShaderLightArrayMember`, `ShaderLightMember`, `ShaderLightScalarMember`, `ShaderReflection`, `ShaderStorageElementType`, `ShaderStorageReflection`, `ShaderTextureReflection`, `ShaderUnaryOp`, `ShaderIntegerType`, `ShaderInputType`, `ShaderPrecision`, `ShaderPackedOp`, `ShaderFloatType`, `ShaderUniformReflection`, `ShaderValueType`, `ShaderSpriteNodeOverrides`, `SpriteMaterialOptions`, `SpriteTexture`, `StencilFunc`, `StencilOp`, `StencilStateOptions`, `ColorRGB`, `StandardMaterialOptions`, `MaterialTexture`, `MaterialTextureFilter`, `MaterialTextureMinFilter`, `MaterialTextureWrap`, `StandardTextureSlot`, `StandardTextureTransforms`, `TextureUvTransform`, `ColorRGBA`, `UnlitMaterialOptions`, `ShaderNodeProxyFactory`, `ShaderNodeProxySettings`, `ShaderTslAuthoringNode`, `ShaderFunctionDefinition`, `ShaderFunctionInput`, `ShaderDebugReport`, `ShaderDebugStage`, `ShaderEventType`, `ShaderEventUpdateType`, `ShaderLoopNodeOptions`, `ShaderNodeSnippet`, `ShaderSourceLocation`, `ShaderSourceMap`, `ShaderInputContext`, `ShaderCodeLanguage`, `ShaderSnippetFunction`, `ShaderSnippetInput`, `ShaderSnippetType`, `ShaderBrdfEonInputs`, `ShaderEnvironmentBrdfInputs`, `ShaderEonDirectionalAlbedoInputs`, `ShaderGetShIrradianceAtInputs`

---

### `packages/materials/src/material.ts` - `Material` (§57) — the abstract base every material family member extends,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Disposable` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./custom-blending.js` | `isCustomBlending, CustomBlendState` | Import |
| `./resource-memory.js` | `noteMaterial, releaseMaterialDisposable, trackMaterialDisposable` | Import |
| `./stencil-state.js` | `STENCIL_FUNCS, StencilFunc, StencilState` | Import |

**Exports:**
- Interfaces: `PolygonOffset`, `MaterialOptions`
- Types: `BlendMode`, `DepthFunc`, `MaterialSide`
- Functions: `resolveMaterialSide`

---

### `packages/materials/src/node-material.ts` - `NodeMaterial` (§57, §60) — the material family member that carries a

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `Material, MaterialOptions` | Import |
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, analyzeShaderGraph, freezeShaderGraph, ShaderGraph, ShaderReflection, ShaderValueType` | Import |
| `./shader-storage.js` | `ShaderStorageBuffer` | Import (type-only) |
| `./texture.js` | `integerSampleType, MaterialTexture` | Import |

**Exports:**
- Classes: `NodeMaterial`
- Interfaces: `NodeMaterialOptions`

---

### `packages/materials/src/shader-constructors.ts` - TSL `nodes/tsl` constructor and conversion helpers (r187 §60 / three@0.187.0).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-graph.js` | `SHADER_VALUE_COMPONENTS, isShaderIntegerType, ShaderIntegerType, ShaderValueType` | Import |

**Exports:**
- Functions: `shaderFloat`, `shaderInt`, `shaderUint`, `shaderBool`, `shaderColor`, `shaderVec2`, `shaderIvec2`, `shaderUvec2`, `shaderBvec2`, `shaderVec3`, `shaderIvec3`, `shaderUvec3`, `shaderBvec3`, `shaderVec4`, `shaderIvec4`, `shaderUvec4`, `shaderBvec4`, `shaderMat2`, `shaderMat3`, `shaderMat4`, `shaderConvert`, `shaderElement`, `shaderSplit`, `shaderDefined`

---

### `packages/materials/src/shader-mesh-tangents.ts` - shader-mesh-tangents module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialSide` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |
| `./shader-tangent-frame.js` | `shaderCotangentFrame` | Import |

**Exports:**
- Interfaces: `ShaderMeshTangentInputs`
- Functions: `shaderMeshTangents`

---

### `packages/materials/src/standard-material.ts` - `StandardMaterial` (§59) — the metallic-roughness workflow, at the tier this

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorRGB, ColorRGBA` |
| `@fourjs/math` | `ColorRGB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./factor-map.js` | `FactorMap` | Import |
| `./material.js` | `Material, MaterialOptions` | Import |
| `./texture-uv-transform.js` | `STANDARD_TEXTURE_SLOTS, writeTextureUvTransform, StandardTextureSlot, StandardTextureTransforms, TextureUvTransform` | Import |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Classes: `StandardMaterial`
- Interfaces: `StandardMaterialOptions`
- Re-exports: `ColorRGB`

---

### `packages/materials/src/texture-uv-transform.ts` - texture-uv-transform module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3` |

**Exports:**
- Interfaces: `TextureUvTransform`
- Types: `StandardTextureSlot`, `StandardTextureTransforms`
- Functions: `writeTextureUvTransform`
- Constants: `STANDARD_TEXTURE_SLOTS`

---

### `packages/materials/src/materialx-numeric.ts` - materialx-numeric module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `materialXAtan2`, `materialXSafePower`, `materialXContrast`, `materialXSmoothstep`, `materialXConditional`, `materialXSeparate`

---

### `packages/materials/src/shader-sub-builds.ts` - Construct an expression once for each participating layer and once for

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Classes: `ShaderSubBuilds`

---

### `packages/materials/src/shader-curves.ts` - shader-curves module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `shaderParabola`, `shaderGain`, `shaderPowerCurve`, `shaderSinc`

---

### `packages/materials/src/shader-source-map.ts` - Maps the compiler's deterministic local declarations without changing shader

**Exports:**
- Interfaces: `ShaderSourceLocation`, `ShaderNodeSnippet`
- Types: `ShaderSourceMap`
- Functions: `createShaderSourceMap`, `inspectShaderNode`

---

### `packages/materials/src/hull-outline-material.ts` - hull-outline-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material.js` | `NodeMaterial` | Import |
| `./node-material-builder.js` | `NodeMaterialBuilder` | Import |

**Exports:**
- Classes: `HullOutlineMaterial`
- Interfaces: `HullOutlineOptions`

---

### `packages/materials/src/shader-uniform-array.ts` - shader-uniform-array module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `isShaderIntegerType, MAX_SHADER_GRAPH_NODES, SHADER_VALUE_COMPONENTS, ShaderValueType, ShaderFloatType` | Import |
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderOperand, ShaderExpression` | Import (type-only) |
| `./node-material.js` | `NodeMaterial` | Import (type-only) |

**Exports:**
- Classes: `ShaderUniformArray`

---

### `packages/materials/src/shader-structural.ts` - TSL `nodes/utils` structural node classes (r187; three@0.187.0).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-constructors.js` | `shaderConvert` | Import |
| `./shader-graph.js` | `isShaderStorageElementType, SHADER_VALUE_COMPONENTS, ShaderStorageElementType, ShaderValueType` | Import |
| `./shader-struct.js` | `ShaderStructValue` | Import |

**Exports:**
- Functions: `shaderArrayElementNode`, `shaderConvertNode`, `shaderSplitNode`, `shaderFlipNode`, `shaderJoinNode`, `shaderMemberNode`, `shaderSetNode`, `shaderStorageElementNode`

---

### `packages/materials/src/shader-triangle-noise.ts` - shader-triangle-noise module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `shaderTriangleNoise3d`

---

### `packages/materials/src/shader-tangent-frame.ts` - Derivative axes before applying the common tangent-frame scale.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialSide` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `derivativeTangentAxes`, `shaderTangentViewFrame`, `shaderCotangentFrame`, `shaderTbnViewMatrix`, `shaderParallaxDirection`, `shaderParallaxUv`, `shaderAnisotropicBentNormal`

---

### `packages/materials/src/shader-blend.ts` - shader-blend module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Types: `ShaderBlendMode`
- Functions: `blendShaderColors`

---

### `packages/materials/src/subsurface-material.ts` - subsurface-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./graph-surface-normal.js` | `graphSurfaceNormal, SurfaceNormalMaps` | Import |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |
| `./node-material.js` | `NodeMaterial, NodeMaterialOptions` | Import (type-only) |
| `./node-material-builder.js` | `graphCameraBasis, NodeMaterialBuilder, ShaderExpression` | Import |
| `./shader-graph.js` | `SHADER_LIGHT_SLOTS, SHADER_POSITIONAL_LIGHT_SLOTS` | Import |

**Exports:**
- Interfaces: `SubsurfaceMaterialOptions`, `IndirectLightingInputs`, `ClassicLightingOptions`, `LightingSurface`, `RectAreaLightingFrame`, `SurfaceLightingModel`, `ClassicLightingInputs`
- Functions: `shaderPhongShininess`, `createClassicLightingMaterial`, `createSubsurfaceMaterial`

---

### `packages/materials/src/shader-struct.ts` - Initializes a record with validated field expressions.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-tsl-fn-call.js` | `isShaderTslFnCallResult` | Import |
| `./shader-graph.js` | `isShaderIntegerType, SHADER_VALUE_COMPONENTS, ShaderValueType` | Import |

**Exports:**
- Classes: `ShaderStructType`, `ShaderStructValue`

---

### `packages/materials/src/shader-operators.ts` - The §81 materials / shader-node registry — a named map of operator

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-function.js` | `ShaderFunction, ShaderFunctionDefinition` | Import |
| `./shader-graph.js` | `ShaderNode, ShaderNodeId` | Import (type-only) |

**Exports:**
- Classes: `ShaderOperatorRegistry`
- Types: `ShaderOperatorFactory`

---

### `packages/materials/src/resource-memory.ts` - §83 resource accounting for materials — how many are live (A-5 follow-up).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, disposeTracked, trackDisposable` |

**Exports:**
- Functions: `noteMaterial`, `liveMaterialCount`, `trackMaterialDisposable`, `releaseMaterialDisposable`

---

### `packages/materials/src/wood-presets.ts` - wood-presets module

**Exports:**
- Types: `WoodSpecies`, `WoodParameters`
- Constants: `woodPresets`

---

### `packages/materials/src/shader-mesh-positions.ts` - shader-mesh-positions module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderMeshPositionInputs`
- Functions: `shaderMeshPositions`

---

### `packages/materials/src/shader-texture-accessors.ts` - shader-texture-accessors module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `MaterialTexture` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Functions: `shaderVolumeNormal`, `shaderBlurredTexture`, `shaderParallaxCorrectNormal`

---

### `packages/materials/src/shader-front-facing.ts` - r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/display/FrontFacingNode.js | negateOnBackSide}:

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialSide` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Functions: `shaderNegateOnBackSide`, `shaderDirectionToFaceDirection`

---

### `packages/materials/src/node-material-observer.ts` - `NodeMaterialObserver` (three@0.187.0

**Exports:**
- Classes: `NodeMaterialObserver`
- Interfaces: `NodeMaterialObservation`
- Constants: `NODE_MATERIAL_REFRESH_UNIFORMS`

---

### `packages/materials/src/shader-tsl-authoring.ts` - r187 `nodes/tsl` control-flow and node-authoring helpers (three@0.187.0).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import |
| `./shader-graph.js` | `ShaderValueType` | Import (type-only) |

**Exports:**
- Classes: `ShaderIfBuilder`, `ShaderTslSwitchBuilder`, `ShaderTslStack`
- Interfaces: `ShaderNodeProxySettings`, `ShaderTslAuthoringNode`
- Types: `ShaderNodeProxyFactory`
- Functions: `shaderGetCurrentStack`, `shaderSetCurrentStack`, `shaderGetConstNodeType`, `shaderNodeObject`, `shaderNodeObjectAssignable`, `shaderNodeArray`, `shaderNodeObjects`, `shaderNodeImmutable`, `shaderNodeProxy`, `shaderNodeProxyAssignable`, `shaderNodeProxyConstructor`, `shaderAddMethodChaining`, `shaderAddNodeElement`, `shaderShaderNode`, `shaderFn`, `shaderIf`, `shaderSwitch`, `shaderStack`, `shaderIfElseColor`
- Constants: `shaderAddNodeElementLog`

---

### `packages/materials/src/custom-blending.ts` - custom-blending module

**Exports:**
- Interfaces: `CustomBlendOptions`
- Types: `BlendEquation`, `BlendFactor`, `CustomBlendState`
- Functions: `isCustomBlending`, `customBlending`

---

### `packages/materials/src/shader-screen-bindings.ts` - r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/display/FrontFacingNode.js | frontFacing}:

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Functions: `shaderFrontFacing`, `shaderScreenCoordinate`, `shaderScreenSize`, `shaderViewport`

---

### `packages/materials/src/matcap-material.ts` - r187 `matcapUV`: projects a view-space normal onto the captured sphere.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./graph-displacement.js` | `graphDisplacedPosition, GraphDisplacementOptions` | Import |
| `./graph-surface-normal.js` | `graphWorldSurfaceNormal, SurfaceNormalMaps` | Import |
| `./graph-texture-uv.js` | `graphTextureUv` | Import |
| `./texture-uv-transform.js` | `TextureUvTransform` | Import (type-only) |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./node-material-builder.js` | `graphCameraBasis, NodeMaterialBuilder, ShaderExpression` | Import |
| `./subsurface-material.js` | `ClassicLightingInputs` | Import (type-only) |
| `./node-material.js` | `NodeMaterial` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Interfaces: `MatcapMaterialOptions`
- Functions: `shaderMatcapUv`, `createMatcapMaterial`

---

### `packages/materials/src/graph-surface-normal.ts` - r187 `bumpMap()` / `BumpMapNode` view-space perturbation from red-channel height samples.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialSide` | Import (type-only) |
| `./shader-tangent-frame.js` | `derivativeTangentAxes, shaderTbnViewMatrix` | Import |
| `./shader-mesh-normals.js` | `shaderTransformNormal` | Import |
| `./graph-texture-uv.js` | `graphTextureUv` | Import |
| `./texture-uv-transform.js` | `TextureUvTransform` | Import (type-only) |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |
| `./node-material-builder.js` | `NodeMaterialBuilder, ShaderGraphBuilder, ShaderExpression, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderNormalMapOptions`, `ShaderBumpMapOptions`, `SurfaceNormalMaps`
- Functions: `graphSurfaceNormal`, `shaderBumpMap`, `shaderNormalMap`, `shaderBumpNormal`, `graphWorldSurfaceNormal`

---

### `packages/materials/src/shader-bsdf.ts` - `F_Schlick` — Epic's `exp2` Fresnel fit, `f0 (1 - F) + f90 F` with

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderBrdfGgxInputs`
- Functions: `shaderBrdfLambert`, `shaderDGGX`, `shaderFSchlick`, `shaderSchlickToF0`, `shaderVGGXSmithCorrelated`, `shaderDGGXAnisotropic`, `shaderVGGXSmithCorrelatedAnisotropic`, `shaderBrdfGgx`, `shaderBrdfSheen`, `shaderDFGLUT`, `shaderGetGeometryRoughness`, `shaderGetRoughness`

---

### `packages/materials/src/shader-clipping.ts` - shader-clipping module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderOperand, ShaderExpression` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderClippingOptions`
- Functions: `applyShaderClipping`

---

### `packages/materials/src/factor-map.ts` - factor-map module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Classes: `FactorMap`

---

### `packages/materials/src/shader-uv.ts` - shader-uv module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `EulerOrder` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `DepthSafeShaderUvOptions`
- Types: `ShaderRandomVariant`
- Functions: `rotateShaderUv`, `rotateShaderPosition`, `spherizeShaderUv`, `spriteSheetShaderUv`, `equirectShaderUv`, `equirectShaderDirection`, `interleavedGradientNoise`, `vogelDiskSample`, `depthSafeShaderUv`, `shaderCoordinateRandom`, `shaderChecker`, `shaderShapeCircle`, `rotateMaterialXVector`

---

### `packages/materials/src/shader-display-reference.ts` - shader-display-reference module

**Exports:**
- Functions: `referenceBlendBurn`, `referenceBlendDodge`, `referenceBlendScreen`, `referenceBlendOverlay`, `referenceBlendColor`, `referenceShaderLuminance`, `referenceShaderGrayscale`, `referenceShaderSaturation`, `referenceShaderVibrance`, `referenceShaderHue`, `referenceShaderPosterize`, `referenceShaderCdl`
- Constants: `SHADER_DISPLAY_REFERENCE_LUMA`

---

### `packages/materials/src/toon-material.ts` - toon-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./standard-material.js` | `StandardMaterial, StandardMaterialOptions` | Import |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Classes: `ToonMaterial`
- Interfaces: `ToonMaterialOptions`

---

### `packages/materials/src/sprite-material.ts` - `SpriteMaterial` (§55, §57) — one texture, one tint.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `Material, MaterialOptions` | Import |
| `./texture.js` | `MaterialTexture` | Import (type-only) |
| `./unlit-material.js` | `ColorRGBA` | Import (type-only) |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |
| `./shader-uv.js` | `rotateShaderPosition` | Import |

**Exports:**
- Classes: `SpriteMaterial`
- Interfaces: `SpriteMaterialOptions`, `ShaderSpriteNodeOverrides`
- Types: `SpriteTexture`
- Functions: `shaderSpriteNodeClipPosition`

---

### `packages/materials/src/shader-pmrem.ts` - TSL `nodes/pmrem` `PMREMNode` / `pmremTexture` (three@0.187.0

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderGraphBuilder, ShaderExpression, ShaderOperand` | Import (type-only) |

**Exports:**
- Interfaces: `ShaderPmremTextureOptions`
- Functions: `shaderPmremLevel`, `shaderPmremTexture`

---

### `packages/materials/src/point-material.ts` - Project a centered unit quad around a local-space particle center. Assign this

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material.js` | `NodeMaterial, NodeMaterialOptions` | Import |
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |
| `./shader-graph.js` | `ShaderGraph` | Import (type-only) |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./standard-material.js` | `StandardMaterial, StandardMaterialOptions` | Import |

**Exports:**
- Classes: `PointMaterial`, `ShaderPointMaterial`
- Interfaces: `PointMaterialOptions`, `ShaderPointNodeOverrides`
- Functions: `shaderPointSpriteClipPosition`, `shaderPointSpriteNodeClipPosition`

---

### `packages/materials/src/shader-ltc.ts` - `LTC_Uv` — the lookup coordinate into r187's 64×64 LTC table, from the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder, ShaderOperand` | Import (type-only) |
| `./shader-constructors.js` | `shaderMat3` | Import |

**Exports:**
- Functions: `shaderLtcUv`, `shaderLtcEvaluate`, `shaderLtcEvaluateVolume`

---

### `packages/materials/src/graph-displacement.ts` - graph-displacement module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./graph-texture-uv.js` | `graphTextureUv` | Import |
| `./node-material-builder.js` | `NodeMaterialBuilder` | Import (type-only) |
| `./texture-uv-transform.js` | `TextureUvTransform` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Interfaces: `GraphDisplacementOptions`
- Functions: `graphDisplacedPosition`

---

### `packages/materials/src/shader-line-dash.ts` - shader-line-dash module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderOperand, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Functions: `shaderLineDashDistance`, `shaderLineDashMask`

---

### `packages/materials/src/shader-storage.ts` - CPU-side data for a read-only storage buffer a node-material graph reads

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `isShaderStorageElementType, MAX_SHADER_STORAGE_COUNT, SHADER_VALUE_COMPONENTS, ShaderStorageElementType, ShaderValueType` | Import |

**Exports:**
- Classes: `ShaderStorageBuffer`
- Functions: `createShaderComponentArray`, `createShaderComponentArray`

---

### `packages/materials/src/distance-material.ts` - distance-material module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./graph-displacement.js` | `graphDisplacedPosition, GraphDisplacementOptions` | Import |
| `./graph-texture-uv.js` | `graphTextureUv` | Import |
| `./material.js` | `MaterialOptions` | Import (type-only) |
| `./node-material-builder.js` | `NodeMaterialBuilder` | Import |
| `./node-material.js` | `NodeMaterial` | Import (type-only) |
| `./texture-uv-transform.js` | `TextureUvTransform` | Import (type-only) |
| `./texture.js` | `MaterialTexture` | Import (type-only) |

**Exports:**
- Interfaces: `DistanceMaterialOptions`
- Functions: `createDistanceMaterial`

---

### `packages/materials/src/map-texture-uv.ts` - map-texture-uv module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Vector2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./texture.js` | `MaterialTexture, MaterialTextureWrap` | Import (type-only) |

**Exports:**
- Functions: `mapTextureUv`

---

### `packages/materials/src/shader-graph.ts` - The shader graph (§60) — a backend-independent, JSON-serializable shader IR

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-diagnostics.js` | `ShaderGraphError` | Import |

**Exports:**
- Interfaces: `ShaderCustomAttribute`, `ShaderGraph`, `ShaderUniformReflection`, `ShaderTextureReflection`, `ShaderReflection`, `ShaderStorageReflection`, `ShaderGraphAnalysis`
- Types: `ShaderNodeId`, `ShaderFloatType`, `ShaderIntegerType`, `ShaderValueType`, `ShaderInputType`, `ShaderPrecision`, `ShaderPackedOp`, `ShaderDomain`, `ShaderAttributeName`, `ShaderUnaryOp`, `ShaderComparisonOp`, `ShaderBinaryOp`, `ShaderTernaryOp`, `ShaderNode`, `ShaderStorageElementType`, `ShaderLightScalarMember`, `ShaderLightArrayMember`, `ShaderLightMember`
- Functions: `isShaderIntegerType`, `isShaderComparison`, `isShaderStorageElementType`, `shaderStorageStride`, `forEachShaderNodeReference`, `analyzeShaderGraph`, `shaderNodeUseCounts`, `analyzeShaderNodeType`, `resolveShaderSelect`, `shaderDefineKey`, `specializeShaderGraph`, `freezeShaderGraph`, `shaderColorAttachmentIndex`, `graphForTangentStream`
- Constants: `MAX_SHADER_GRAPH_NODES`, `MAX_SHADER_GRAPH_TEXTURES`, `MAX_SHADER_GRAPH_STORAGE`, `MAX_SHADER_STORAGE_COUNT`, `MAX_SHADER_GRAPH_DEFINES`, `SHADER_POSITIONAL_LIGHT_SLOTS`, `SHADER_LIGHT_SLOTS`, `SHADER_LIGHT_SCALAR_TYPES`, `SHADER_LIGHT_ARRAY_TYPES`, `SHADER_VALUE_COMPONENTS`, `SHADER_ATTRIBUTE_TYPES`

---

### `packages/materials/src/shader-fragment-scope.ts` - shader-fragment-scope module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Classes: `ShaderFragmentScope`
- Types: `ShaderFragmentFactory`

---

### `packages/materials/src/shader-tsl-fn-call.ts` - A deferred `shaderTslFn` call. At runtime a proxy chains expression methods

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `ShaderNodeId` | Import (type-only) |

**Exports:**
- Classes: `ShaderTslFnCallResult`
- Interfaces: `ShaderTslFnHost`, `ShaderTslFnResolved`
- Functions: `isShaderTslFnCallResult`

---

### `packages/materials/src/shader-screen.ts` - Builds r187 `ScreenNode` output for the selected scope using native screen

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./node-material-builder.js` | `ShaderExpression, ShaderGraphBuilder` | Import (type-only) |

**Exports:**
- Types: `ShaderScreenScope`
- Functions: `shaderScreenNode`
- Constants: `SHADER_SCREEN_COORDINATE`, `SHADER_SCREEN_VIEWPORT`, `SHADER_SCREEN_SIZE`, `SHADER_SCREEN_UV`

---

### `packages/materials/src/texture.ts` - The read surface of a texture as a **material** and a rendering backend see

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorSpace, Rectangle2` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./shader-graph.js` | `ShaderValueType` | Import (type-only) |

**Exports:**
- Interfaces: `MaterialTexture`
- Types: `MaterialTextureFilter`, `MaterialTextureMinFilter`, `MaterialTextureWrap`
- Functions: `integerSampleType`, `shaderTextureValueType`

---

### `packages/materials/src/lit-material.ts` - `LitMaterial` (§57, §68, §120) — one RGBA color that responds to lights.

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./material.js` | `Material, MaterialOptions` | Import |
| `./texture.js` | `MaterialTexture` | Import (type-only) |
| `./unlit-material.js` | `ColorRGBA` | Import (type-only) |

**Exports:**
- Classes: `LitMaterial`
- Interfaces: `LitMaterialOptions`

---

<a id="packages-fourjs-dependencies"></a>

## Packages/fourjs Dependencies

### `packages/fourjs/src/bvh.ts` - bvh module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationClip, AnimationTrack, quaternionAdapter, vector3Adapter, AnimationTrackLike` |
| `@fourjs/assets` | `BvhAsset` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/scene` | `Bone, Skeleton` |

**Exports:**
- Interfaces: `BvhInstance`
- Functions: `instantiateBvh`

---

### `packages/fourjs/src/materials.ts` - materials module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/materials`

---

### `packages/fourjs/src/three-mf-images.ts` - three-mf-images module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `createTextureDecoder, TextureAsset, TextureLoaderOptions, ThreeMfAsset, ThreeMfTexture` |
| `@fourjs/render` | `Texture, TextureWrap` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-mf.js` | `instantiateThreeMf, ThreeMfInstance` | Import |

**Exports:**
- Functions: `instantiateTexturedThreeMf`

---

### `packages/fourjs/src/three-shader-node.ts` - three-shader-node module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MAX_SHADER_GRAPH_NODES, createNormalMaterial, createMatcapMaterial, MatcapMaterialOptions, createClassicLightingMaterial, ClassicLightingOptions, NormalMaterialOptions, integerSampleType, MaterialTexture, TextureUvTransform, NodeMaterialBuilder, NodeMaterial, MaterialOptions, ShaderGraphBuilder, ShaderExpression, ShaderBinaryOp` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-object-data.js` | `byId, doc, id, records, unique, Doc` | Import |
| `./three-texture.js` | `ThreeTextureResources` | Import (type-only) |

**Exports:**
- Interfaces: `ThreeShaderExpression`
- Functions: `indexThreeShaderNodes`, `parseThreeShaderNode`, `buildThreeNodeMaterial`, `buildThreeNormalNodeMaterial`, `buildThreeMatcapNodeMaterial`, `buildThreeClassicNodeMaterial`, `parseThreeSurfaceConstants`

---

### `packages/fourjs/src/vox.ts` - vox module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `VoxAsset` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Interfaces: `VoxInstance`
- Functions: `instantiateVox`

---

### `packages/fourjs/src/usdz-animation.ts` - usdz-animation module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationTrackLike` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-morph-clips.js` | `collectMorphTracks` | Import |
| `./export-transform-clips.js` | `MeshSceneClip` | Import (type-only) |

**Exports:**
- Functions: `usdAnimation`

---

### `packages/fourjs/src/inspector-color-grade.ts` - inspector-color-grade module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `DEFAULT_MAXIMUM_BYTES, parseCubeLut, sampleCubeLut, CubeLut` |
| `@fourjs/math` | `hsvToRGB, rgbToHSV, ColorRGB` |
| `@fourjs/render` | `ColorLutEffect, OutputTransformEffect, RenderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-grade-graph.js` | `bindGradeGraph` | Import |
| `./inspector-grade-wheel.js` | `mountGradeWheel` | Import |
| `./inspector-grade-export.js` | `gradeCube, gradePng, saveGradeFile` | Import |
| `./inspector-grade-project.js` | `readGradeProject, writeGradeProject, toneChoices, InspectorToneMapping` | Import |
| `./inspector-parameters.js` | `ParameterInspector, ParameterElement` | Import |
| `./inspector-grade-curves.js` | `addGradeCurveControls, copyGradeCurves, gradeCurveTransform` | Import |
| `./inspector-grade-presets.js` | `INSPECTOR_GRADE_PRESETS, presetStages, InspectorGradePreset` | Import |
| `./inspector-grade-stages.js` | `gradeStageDefinitions, gradeWheelFields, EditableGradeCurves, InspectorCurveChannel, InspectorGradeOperation, InspectorGradeStage` | Import |
| `./inspector-grade-stages.js` | `InspectorGradeOperation, InspectorGradeStage` | Re-export (type-only) |

**Exports:**
- Classes: `ColorGradingInspector`
- Re-exports: `InspectorGradeOperation`, `InspectorGradeStage`

---

### `packages/fourjs/src/inspector-settings.ts` - inspector-settings module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterInspector, ParameterElement` | Import |

**Exports:**
- Classes: `InspectorSettings`
- Interfaces: `InspectorStorage`

---

### `packages/fourjs/src/inspector-texture-display.ts` - inspector-texture-display module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Classes: `TextureInspectorDisplay`
- Interfaces: `PreviewImage`, `PreviewContext`, `PreviewHost`, `TextureInspectorViewport`
- Types: `TextureInspectorMode`

---

### `packages/fourjs/src/curve-flow.ts` - curve-flow module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/motion` | `computePathFrames, ArcLengthPath, PathFrames` |

**Exports:**
- Classes: `CurveFlow`
- Interfaces: `CurveFlowOptions`

---

### `packages/fourjs/src/tree-bark.ts` - tree-bark module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `srgbToLinear, ColorRGB` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-gradient.js` | `materialXGradientNoise` | Import |

**Exports:**
- Interfaces: `TreeBarkOptions`
- Functions: `treeBarkGrain`, `createTreeMaterial`

---

### `packages/fourjs/src/three-camera-writer.ts` - three-camera-writer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Group, OrthographicCamera, PerspectiveCamera, CameraViewOffset, Node` |

**Exports:**
- Interfaces: `ThreeCameraRecord`
- Functions: `threeNodeUp`, `threeUpDirection`, `writeThreeCamera`, `threeCameraLens`

---

### `packages/fourjs/src/fbx-animation.ts` - fbx-animation module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationClip, AnimationTrack, numberAdapter, quaternionAdapter, vector3Adapter, AnimationTrackLike` |
| `@fourjs/assets` | `FbxAsset, FbxCurve, FbxAnimationTrack, FbxModel` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Interfaces: `FbxAnimationTarget`
- Functions: `bindFbxAnimations`

---

### `packages/fourjs/src/materialx.ts` - materialx module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `MaterialXImage, MaterialXSurface` |
| `@fourjs/materials` | `StandardMaterial, NodeMaterial, StandardMaterialOptions, TextureUvTransform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-sampled.js` | `createMaterialXUnlitGraph, sampledMaterialXFactors, MaterialXImageResolver` | Import |

**Exports:**
- Functions: `instantiateMaterialXSurface`, `instantiateMaterialXSurface`, `instantiateMaterialXSurface`

---

### `packages/fourjs/src/water.ts` - water module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `NodeMaterial` |
| `@fourjs/math` | `Matrix4, Plane, Vector3` |
| `@fourjs/render` | `Mesh, RenderTarget, Renderer` |
| `@fourjs/scene` | `Camera, Node, PlanarReflectionCamera, PlanarRefractionCamera, copyCameraProjection, createFullscreenViewport, resolveWorldTransforms, resolveWorldTransform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./water-material.js` | `buildWaterMaterial, WaterShadingOptions` | Import |

**Exports:**
- Classes: `WaterSurface`
- Types: `WaterSurfaceOptions`

---

### `packages/fourjs/src/materialx-sampled.ts` - materialx-sampled module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `MaterialXExpression, MaterialXImage, MaterialXSurface` |
| `@fourjs/materials` | `materialXConditional, materialXAtan2, materialXSafePower, materialXContrast, materialXSmoothstep, NodeMaterialBuilder, shaderHsvToRgb, shaderRgbToHsv, rotateMaterialXVector, materialXDirectionalRamp, materialXHeightToNormal, shaderSrgbToLinear, materialXFourCornerRamp, materialXPlace2d, MaterialTexture, ShaderExpression` |
| `@fourjs/render` | `setShaderDrawHooks` |

**Exports:**
- Types: `MaterialXImageResolver`
- Functions: `sampledMaterialXFactors`, `createMaterialXUnlitGraph`

---

### `packages/fourjs/src/light-guides.ts` - light-guides module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `DebugColor, DebugDrawBuffer` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, DirectionalLight, HemisphereLight, RectAreaLight, PointLight, SpotLight` |

**Exports:**
- Interfaces: `LightGuideOptions`
- Functions: `collectLightGuide`

---

### `packages/fourjs/src/three-scene-writer.ts` - three-scene-writer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `writeThreeAnimationClip, AnimationClip` |
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |
| `@fourjs/materials` | `Material, PointMaterial, ShadowMaterial, SpriteMaterial, StandardMaterial, ToonMaterial, UnlitMaterial` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `Fog, FogExp2, BatchedMesh, Mesh, PointCloud, Renderable, Sprite, Texture, getSceneFog` |
| `@fourjs/scene` | `Bone, Group, isLODGroup, MorphWeights, Scene, PerspectiveCamera, OrthographicCamera, Node, Skeleton, LightImageTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-node-export.js` | `readNodeMaterialSource` | Import |
| `./three-toon-node-material.js` | `ThreeToonNodeMaterial` | Import |
| `./three-shadow-node-material.js` | `ThreeShadowNodeMaterial` | Import |
| `./three-morph-weights.js` | `writeThreeMorphIndices, writeThreeGeometryMorphs` | Import |
| `./three-color.js` | `writeThreeColor` | Import |
| `./three-environment-writer.js` | `createThreeEnvironmentWriter` | Import |
| `./three-light-writer.js` | `finiteScaled, writeThreeLight` | Import |
| `./three-instance-sources.js` | `threePrimitiveSources, threeAuthoredGeometry, threeLineDashPatterns` | Import |
| `./three-object-data.js` | `importedNodeAnimations` | Import |
| `./three-object-rigs.js` | `threeInstanceExport, threeSkinBinding, threeSkeletonId` | Import |
| `./three-sprite-material.js` | `ThreeSpriteMaterial` | Import |
| `./three-batch.js` | `threeBatchExport` | Import |
| `./three-camera-writer.js` | `threeCameraLens, threeNodeUp` | Import |

**Exports:**
- Interfaces: `ThreeSceneWriteOptions`
- Functions: `writeThreeObject`

---

### `packages/fourjs/src/three-texture.ts` - r187 mints a `TextureSource` UUID at construction, so a source's identity

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `AssetLoader, jsonLoader` |
| `@fourjs/materials` | `MaterialTexture` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/render` | `Texture, encodeFloat16, float16Words, TextureSource` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-texture-sampling.js` | `filters, wraps` | Import |
| `./three-cube-faces.js` | `packThreeCubeFaces` | Import |

**Exports:**
- Interfaces: `ThreeHostImage`, `ThreeTextureImportOptions`, `ThreeTextureBinding`, `ThreeTextureResources`, `ThreeTextureUv`, `ThreeTextureWriteOptions`, `ThreeTextureJSONMeta`
- Functions: `threeImageSourceUuid`, `threeImageURL`, `writeThreeTexture`, `writeThreeTextureRecord`, `parseThreeTextureResources`, `createThreeTextureLoader`

---

### `packages/fourjs/src/audio-cone-guide.ts` - audio-cone-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `DebugColor, DebugDrawBuffer` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Exports:**
- Interfaces: `AudioConeGuideOptions`
- Types: `EmitterForwardAxis`
- Functions: `collectAudioConeGuide`

---

### `packages/fourjs/src/plugins.ts` - The §81 capability tokens (RFC 0002, accepted 2026-08-21; gap `A-3`) —

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `ASSET_LOADERS` |
| `@fourjs/materials` | `SHADER_OPERATORS` |
| `@fourjs/motion` | `PATH_PLANNERS, SIMULATION_SYSTEMS` |
| `@fourjs/physics` | `SOLVER_REGISTRY` |
| `@fourjs/render` | `COMPUTE_WORKLOADS, RENDERER_REGISTRY, RENDER_GRAPH` |
| `@fourjs/serialization` | `COMPONENT_SERIALIZERS, SCENE_MIGRATIONS` |
| `@fourjs/ui` | `UI_CONTROLS` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./capabilities.js` | `EDITOR_TOOLS` | Re-export |
| `./editor-tools.js` | `EditorToolRegistry` | Re-export |
| `./editor-tools.js` | `EditorToolFactory` | Re-export (type-only) |

**Exports:**
- Re-exports: `ASSET_LOADERS`, `SHADER_OPERATORS`, `PATH_PLANNERS`, `SIMULATION_SYSTEMS`, `SOLVER_REGISTRY`, `COMPUTE_WORKLOADS`, `RENDERER_REGISTRY`, `RENDER_GRAPH`, `COMPONENT_SERIALIZERS`, `SCENE_MIGRATIONS`, `UI_CONTROLS`, `EDITOR_TOOLS`, `EditorToolRegistry`, `EditorToolFactory`

---

### `packages/fourjs/src/obj-loader.ts` - obj-loader module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `createObjLoader, createMtlLoader, resolveAssetUri, AssetLoader, FetchResponse, AssetLoadContext, MtlLoaderOptions, MtlMaterial` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./obj-import.js` | `instantiateObj, ObjTextureResolver` | Import |

**Exports:**
- Interfaces: `NativeObjLoaderOptions`
- Functions: `createNativeObjLoader`

---

### `packages/fourjs/src/merge-ldraw.ts` - merge-ldraw module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `LdrawAsset, LdrawBatch, LdrawPart` |
| `@fourjs/math` | `Matrix3, Matrix4, Vector3` |

**Exports:**
- Functions: `mergeLdrawParts`

---

### `packages/fourjs/src/directional-light-helper.ts` - directional-light-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3, ColorRGB` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, setNodeWorldMatrix, DirectionalLight, Node` |

**Exports:**
- Classes: `DirectionalLightHelper`

---

### `packages/fourjs/src/three-object-rigs.ts` - r187 serializes a mesh-level `morphTargetInfluences` array on an

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `MAX_SKINNING_JOINTS, Mesh, RenderableOptions` |
| `@fourjs/scene` | `Bone, Group, MorphWeights, Node, resolveWorldTransform, Skeleton` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-instance-sources.js` | `threeInstanceHosts, threeInstanceSources` | Import |
| `./three-object-data.js` | `byId, doc, finite, id, records, unique, vector, Doc` | Import |
| `./three-material.js` | `ThreeMaterialAsset` | Import (type-only) |
| `./three-morph-weights.js` | `readThreeMorphWeights` | Import |

**Exports:**
- Classes: `ThreeObjectRigs`
- Functions: `threeSkinBinding`, `threeSkeletonId`, `threeInstanceExport`, `instantiateThreeInstances`

---

### `packages/fourjs/src/city-car.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector2, Vector3, Matrix4, srgbToLinear` |
| `@fourjs/geometry` | `BufferGeometry, loftGeometry, LoftOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-part.js` | `CityPart, cityPrimitive, part, mergeCityParts` | Import |
| `./three-primitive.js` | `parseObjectGeometry` | Import |

**Exports:**
- Functions: `carBodySpec`, `carGeometry`, `carInstances`
- Constants: `carParts`

---

### `packages/fourjs/src/motion.ts` - motion module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/motion` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/motion`

---

### `packages/fourjs/src/webxr-anchors.ts` - webxr-anchors module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-types.js` | `WebXRFrame, WebXRHitResult, WebXRNativeAnchor, WebXRTransform` | Import (type-only) |
| `./webxr-hits.js` | `WebXREnvironmentHit` | Import (type-only) |

**Exports:**
- Interfaces: `WebXRAnchor`
- Types: `WebXRAnchorOptions`
- Functions: `trackWebXRAnchors`

---

### `packages/fourjs/src/meshlet-view.ts` - meshlet-view module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `copyCameraProjection` |
| `@fourjs/geometry` | `MeshletLODs` |
| `@fourjs/math` | `Frustum, Matrix4, Vector3, DepthRange` |
| `@fourjs/scene` | `resolveWorldTransform, Camera, Node` |

**Exports:**
- Classes: `MeshletView`

---

### `packages/fourjs/src/ldraw.ts` - ldraw module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `LdrawAsset, LdrawBatch, LdrawPart` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, UnlitMaterial` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `Mesh, RenderItem` |
| `@fourjs/scene` | `Group, resolveWorldTransform, Camera, Viewport` |

**Exports:**
- Interfaces: `LdrawInstance`
- Functions: `instantiateLdraw`

---

### `packages/fourjs/src/capabilities.ts` - The umbrella's own §81 capability token (RFC 0002).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./editor-tools.js` | `EditorToolRegistry` | Import (type-only) |

**Exports:**
- Constants: `EDITOR_TOOLS`

---

### `packages/fourjs/src/scene.ts` - scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/scene`

---

### `packages/fourjs/src/render-webgl.ts` - render-webgl module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-webgl` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/render-webgl`

---

### `packages/fourjs/src/inspector-methods.ts` - inspector-methods module

**Exports:**
- Functions: `observeInspectorMethods`

---

### `packages/fourjs/src/tree.ts` - tree module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `treeGeometry, TreeGeometryOptions` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./tree-bark.js` | `createTreeMaterial, TreeBarkOptions` | Import |

**Exports:**
- Functions: `createTree`

---

### `packages/fourjs/src/skeleton-guide.ts` - skeleton-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3, ColorRGB` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, Node, Skeleton` |

**Exports:**
- Classes: `SkeletonGuide`

---

### `packages/fourjs/src/export-morph-clips.ts` - export-morph-clips module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationTrack, AnimationTrackLike` |
| `@fourjs/geometry` | `GlbAnimationChannel` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Functions: `packMorphChannels`, `collectMorphTracks`

---

### `packages/fourjs/src/usdz.ts` - usdz module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `geometryPrimitiveRange, BufferGeometry, GeometryDrawRange` |
| `@fourjs/render` | `Mesh, Renderable` |
| `@fourjs/materials` | `LitMaterial, StandardMaterial, UnlitMaterial` |
| `@fourjs/scene` | `OrthographicCamera, PerspectiveCamera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-texture-pixels.js` | `textureConversions, DecompressTexture, DeferTexturePixels` | Import |
| `./usdz-blend-shapes.js` | `usdExportShapes` | Import |
| `./usdz-skeleton.js` | `writeUsdRig, usdSkinBindings` | Import |
| `./usdz-animation.js` | `usdAnimation` | Import |
| `./export-transform-clips.js` | `MeshSceneClip` | Import (type-only) |
| `./usdz-package.js` | `packageUsdz, UsdzEntry` | Import |
| `./usdz-material.js` | `usdMaterialWriter` | Import |

**Exports:**
- Interfaces: `UsdzExportOptions`, `UsdzExportAsyncOptions`
- Functions: `exportMeshSceneUsdz`, `exportMeshSceneUsdzAsync`

---

### `packages/fourjs/src/rhino-text-dot.ts` - rhino-text-dot module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `RhinoObject` |
| `@fourjs/materials` | `SpriteMaterial` |
| `@fourjs/render` | `Texture` |

**Exports:**
- Functions: `rasterRhinoTextDot`

---

### `packages/fourjs/src/inspector-textures.ts` - inspector-textures module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `planeGeometry` |
| `@fourjs/materials` | `integerSampleType, shaderTextureValueType, NodeMaterialBuilder, MaterialTexture, NodeMaterial, ShaderExpression` |
| `@fourjs/render` | `Mesh, OUTPUT_TRANSFORM_EFFECT, SHADOW_CUBE_FACES, RenderTarget, ShaderRenderTexture, GraphEffect, RenderTargetTexture, Renderer, ScreenEffectRenderer` |
| `@fourjs/scene` | `Scene, OrthographicCamera, createFullscreenViewport, resolveWorldTransforms` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-expression.js` | `createInspectorExpression` | Import |
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |
| `./inspector-texture-display.js` | `TextureInspectorDisplay, PreviewHost, PreviewContext, TextureInspectorMode, TextureInspectorViewport` | Import |
| `./inspector-texture-display.js` | `TextureInspectorMode, TextureInspectorViewport` | Re-export (type-only) |

**Exports:**
- Classes: `TextureInspector`
- Interfaces: `TexturePreviewRenderer`
- Re-exports: `TextureInspectorMode`, `TextureInspectorViewport`

---

### `packages/fourjs/src/inspector-grade-curves.ts` - r187 uses endpoint secants and the mean of neighboring secants at each interior knot.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorRGB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterInspector` | Import |
| `./inspector-curve-canvas.js` | `mountCurveCanvas` | Import |
| `./inspector-grade-stages.js` | `gradeCurveChannels, EditableGradeCurves, InspectorCurveChannel, InspectorGradeCurves, InspectorCurvePoint` | Import |
| `./inspector-grade-stages.js` | `InspectorCurveChannel, InspectorCurvePoint, InspectorGradeCurves` | Re-export (type-only) |

**Exports:**
- Functions: `copyGradeCurves`, `gradeCurveTransform`, `addGradeCurveControls`
- Re-exports: `InspectorCurveChannel`, `InspectorCurvePoint`, `InspectorGradeCurves`

---

### `packages/fourjs/src/text-node.ts` - `Text` (§49, §56) — a string, a font atlas and a material become **one** draw

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/text` | `TextLayoutOptions` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/render` | `Renderable, RenderableOptions` |
| `@fourjs/text` | `layoutText, GlyphAtlas, TextAlign, TextLayout` |
| `@fourjs/core` | `Disposable` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./sdf-text-material.js` | `SdfTextMaterial` | Import (type-only) |

**Exports:**
- Classes: `Text`
- Interfaces: `TextOptions`

---

### `packages/fourjs/src/scene-voxel-volume.ts` - scene-voxel-volume module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box3, Vector3` |
| `@fourjs/render` | `VoxelConeTracer, VoxelIrradianceVolume, VoxelMipLevel, VoxelShadowVisibility` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./voxel-directional.js` | `directionalVoxelMips` | Import |
| `./pcg-hash.js` | `pcgHash` | Import |
| `./voxel-direct-light.js` | `voxelEmitters, injectVoxelLight` | Import |
| `./voxel-solid.js` | `voxelSolidInterior` | Import |
| `./voxel-scene.js` | `collectVoxelSceneTriangles, voxelTriangleBounds, VoxelSceneOptions, VoxelSceneTriangle` | Import |

**Exports:**
- Interfaces: `SceneVoxelVolumeOptions`
- Functions: `createSceneVoxelVolume`

---

### `packages/fourjs/src/usd-optics.ts` - Linear RGB blackbody chromaticities sampled from OpenUSD 26.11 at 500 K intervals.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdPrim` |
| `@fourjs/scene` | `DirectionalLight, RectAreaLight, OrthographicCamera, PerspectiveCamera, PointLight, SpotLight` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-geometry.js` | `usdNumbers` | Import |

**Exports:**
- Functions: `usdOptics`

---

### `packages/fourjs/src/manifest-catalog.ts` - Preload a §79 manifest into a synchronous {@link SceneResourceCatalog}

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `loadFromManifest, AssetLoader, AssetManager, AssetManifest, ManifestLoadOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./scene-serializers.js` | `resourceCatalog, SceneResourceCatalog` | Import |

**Exports:**
- Interfaces: `PreloadManifestIntoCatalogOptions`
- Functions: `preloadManifestIntoCatalog`, `preloadManifestIntoCatalog`, `preloadManifestIntoCatalog`

---

### `packages/fourjs/src/amf.ts` - amf module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `AmfAsset` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Interfaces: `AmfInstance`
- Functions: `instantiateAmf`

---

### `packages/fourjs/src/webgpu-visibility-pass.ts` - webgpu-visibility-pass module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Matrix3, Matrix4, ColorRGBA` |
| `@fourjs/materials` | `LitMaterial, StandardMaterial, UnlitMaterial` |
| `@fourjs/render` | `Mesh, collectSceneLights, createSceneLights, SceneLights, RenderTarget` |
| `@fourjs/render-webgpu` | `LIGHT_UNIFORM_STRIDE_FLOATS, depthCompareFor, depthBiasFor, writeLightUniforms, LIGHT_UNIFORM_WGSL, HEMISPHERE_IRRADIANCE_WGSL, PUNCTUAL_LIGHT_WGSL, GPU_BUFFER_USAGE, GPU_SHADER_STAGE, GPU_TEXTURE_USAGE, GpuBindGroup, GpuBindGroupEntry, GpuBindGroupLayoutEntry, GpuBindGroupLayout, GpuBuffer, GpuDevice, GpuRenderPipeline, GpuTexture, WebgpuRenderer` |
| `@fourjs/scene` | `copyCameraProjection, resolveWorldTransform, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./visibility-standard.js` | `standardVisibilityShade, writeVisibilityStandard` | Import |
| `./webgpu-meshlet-draw.js` | `WebgpuMeshletDraw` | Import |
| `./visibility-shader.js` | `visibilityIdShader, visibilityResolveShader` | Import |

**Exports:**
- Classes: `WebgpuVisibilityPass`
- Interfaces: `VisibilityDraw`

---

### `packages/fourjs/src/texture-helper.ts` - texture-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `boxGeometry, BufferGeometry, planeGeometry` |
| `@fourjs/materials` | `NodeMaterialBuilder, NodeMaterial` |
| `@fourjs/render` | `Mesh, Texture` |

**Exports:**
- Classes: `TextureHelper`

---

### `packages/fourjs/src/three-environment-writer.ts` - three-environment-writer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `getCubeBackgroundSettings, getEnvironmentIntensity, getEnvironmentLight, getSceneBackgroundColor, getSceneBackgroundDefaults, getSceneTextureBackground, Texture, TextureSource` |
| `@fourjs/scene` | `Scene` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-color.js` | `writeThreeColor` | Import |
| `./three-texture.js` | `threeImageSourceUuid, threeImageURL, writeThreeTextureRecord, ThreeTextureUv` | Import |

**Exports:**
- Functions: `createThreeEnvironmentWriter`

---

### `packages/fourjs/src/meshlet-draw.ts` - meshlet-draw module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, MeshletLODs` |
| `@fourjs/math` | `DepthRange` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./meshlet-view.js` | `MeshletView` | Import |

**Exports:**
- Classes: `MeshletDraw`

---

### `packages/fourjs/src/scene-serializers.ts` - §79 node types and component serializers for the classes the engine itself

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Vector3, EulerOrder` |
| `@fourjs/core` | `FourError, JsonValue` |
| `@fourjs/geometry` | `Path, BufferGeometry, Point2D` |
| `@fourjs/materials` | `Material, MaterialTexture, SpriteMaterial, UnlitMaterial` |
| `@fourjs/motion` | `CAMERA_SHAKE_SERIALIZER, CHARACTER_CONTROLLER_SERIALIZER, CameraShake, CharacterController, FIRST_PERSON_LOOK_SERIALIZER, FOLLOW_RIG_SERIALIZER, FirstPersonLook, FollowRig, KINEMATIC_CONTROLLER_SERIALIZER, KinematicController, LOOK_AT_CONSTRAINT_SERIALIZER, LookAtConstraint, MOTION_COMPONENT_SERIALIZER, MotionComponent, ORBIT_RIG_SERIALIZER, OrbitRig` |
| `@fourjs/physics` | `COLLIDER_SERIALIZER, Collider, RIGID_BODY_SERIALIZER, RigidBody, SWEPT_CHARACTER_CONTROLLER_SERIALIZER, SweptCharacterController` |
| `@fourjs/physics-soft` | `SOFT_BODY_SERIALIZER, SoftBody` |
| `@fourjs/render` | `Arc, Circle, Ellipse, Line, Mesh, PathShape, Polygon, Polyline, Rectangle, RegularPolygon, Renderable, Ring, Sector, Shape2D, Sprite, Star, getCubeBackgroundSettings, getEnvironmentIntensity, getEnvironmentLight, getSceneTextureBackground, setCubeBackground, setEnvironmentLight, setSceneTextureBackground, Texture, getSceneFog, setSceneFog, getSceneBackgroundColor, getSceneBackgroundDefaults, setSceneBackgroundDefaults, setSceneBackgroundColor, resolveShapePaintSupport, restoreMeshSkeleton` |
| `@fourjs/render` | `GradientStop, Paint, ResolvedPaint, ResolvedShapeFill, ResolvedStrokeStyle, ScissorRect` |
| `@fourjs/scene` | `Bone, DirectionalLight, SunLight, HemisphereLight, RectAreaLight, LightProbe, MORPH_WEIGHTS_SERIALIZER, MorphWeights, NODE_SPACE_SERIALIZER, NodeSpace, OrthographicCamera, PerspectiveCamera, PointLight, SCREEN_ORIGINS, SCREEN_UNITS, ScreenCamera, Scene, SpotLight, setSpotShadowProjection, restoreNodeId, HitTestMode, Node` |
| `@fourjs/serialization` | `ComponentSerializerRegistry, createDefaultComponentSerializers, InstantiateSceneOptions, SceneNodeDocument, SerializeSceneOptions` |
| `@fourjs/text` | `GlyphAtlas, TextAlign` |
| `@fourjs/ui` | `Button, CanvasViewWidget, Checkbox, ImageWidget, Label, Panel, ProgressIndicator, RadioButton, Slider, Toggle, UIWidget, CheckableWidget, UIWidgetOptions, WidgetAccessibility` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./sdf-text-material.js` | `SdfTextMaterial` | Import (type-only) |
| `./text-node.js` | `Text` | Import |

**Exports:**
- Interfaces: `SceneResourceCatalog`, `SceneNodeTypeOptions`, `SceneNodeTypeSupport`, `SceneSerializationSupport`
- Types: `UnknownResourcePolicy`
- Functions: `resourceCatalog`, `registerUISerializers`, `registerRenderSerializers`, `registerShapeSerializers`, `registerTextSerializers`, `composeSceneNodeTypes`, `registerPhysicsSerializers`, `registerSceneNodeTypes`
- Constants: `PANEL_NODE_TYPE`, `LABEL_NODE_TYPE`, `BUTTON_NODE_TYPE`, `TOGGLE_NODE_TYPE`, `CHECKBOX_NODE_TYPE`, `RADIO_BUTTON_NODE_TYPE`, `SLIDER_NODE_TYPE`, `PROGRESS_NODE_TYPE`, `IMAGE_NODE_TYPE`, `CANVAS_VIEW_NODE_TYPE`, `RENDERABLE_NODE_TYPE`, `SPRITE_NODE_TYPE`, `MESH_NODE_TYPE`, `BONE_NODE_TYPE`, `TEXT_NODE_TYPE`, `PERSPECTIVE_CAMERA_NODE_TYPE`, `ORTHOGRAPHIC_CAMERA_NODE_TYPE`, `SCREEN_CAMERA_NODE_TYPE`, `DIRECTIONAL_LIGHT_NODE_TYPE`, `POINT_LIGHT_NODE_TYPE`, `SPOT_LIGHT_NODE_TYPE`, `LIGHT_PROBE_NODE_TYPE`, `HEMISPHERE_LIGHT_NODE_TYPE`, `RECT_AREA_LIGHT_NODE_TYPE`, `CIRCLE_NODE_TYPE`, `ELLIPSE_NODE_TYPE`, `RECTANGLE_NODE_TYPE`, `REGULAR_POLYGON_NODE_TYPE`, `POLYGON_NODE_TYPE`, `STAR_NODE_TYPE`, `SECTOR_NODE_TYPE`, `RING_NODE_TYPE`, `PATH_SHAPE_NODE_TYPE`, `LINE_NODE_TYPE`, `POLYLINE_NODE_TYPE`, `ARC_NODE_TYPE`

---

### `packages/fourjs/src/scene-collision.ts` - scene-collision module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `StaticBoxContact` |
| `@fourjs/input` | `StaticTriangleIndex, StaticMeshContact, TrianglePickSurface, TriangleCandidateQuery` |
| `@fourjs/math` | `Box3, Capsule, Vector3, Triangle, Sphere` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Renderable` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Exports:**
- Classes: `SceneCollisionIndex`
- Interfaces: `SceneTriangleSource`

---

### `packages/fourjs/src/export-texture-pixels.ts` - export-texture-pixels module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `MaterialTexture` |

**Exports:**
- Interfaces: `ExportTexturePixels`
- Types: `DecompressTexture`, `DeferTexturePixels`
- Functions: `textureConversions`

---

### `packages/fourjs/src/collada-joints.ts` - collada-joints module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `composeColladaJointMatrix, ColladaJoint, ColladaScene, ColladaSceneNode` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Interfaces: `ColladaJointControl`
- Functions: `bindColladaJoints`

---

### `packages/fourjs/src/transform-gizmo.ts` - transform-gizmo module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `boxGeometry, coneGeometry, torusGeometry, BufferGeometry` |
| `@fourjs/input` | `Pickable, PointerInput, TransformAxis, TransformControls, TransformMode` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group, resolveWorldTransform` |

**Exports:**
- Classes: `TransformGizmo`

---

### `packages/fourjs/src/city-person-surface.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `ColorRGB` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-surface-color.js` | `rgb, mix, scale, clamp, smooth` | Import |

**Exports:**
- Functions: `mapPersonGeometry`, `cityPersonMaterial`

---

### `packages/fourjs/src/three-color.ts` - three-color module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `linearToSrgb, srgbToLinear, ColorRGB` |

**Exports:**
- Functions: `readThreeColor`, `writeThreeColor`

---

### `packages/fourjs/src/city-part.ts` - city-part module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry, mergeGeometries, mergeVertices, transformGeometry` |
| `@fourjs/math` | `Matrix4, Quaternion` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-primitive.js` | `parseObjectGeometry` | Import |

**Exports:**
- Classes: `CityPart`
- Functions: `part`, `mergeCityParts`
- Constants: `cityPrimitive`

---

### `packages/fourjs/src/md2-character.ts` - md2-character module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `createMorphSequenceClip, AnimationMixer` |
| `@fourjs/assets` | `Md2Asset` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `LitMaterial, MaterialTexture` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Classes: `Md2Character`
- Interfaces: `Md2CharacterParts`

---

### `packages/fourjs/src/render-svg.ts` - render-svg module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-svg` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/render-svg`

---

### `packages/fourjs/src/interactive-group.ts` - interactive-group module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `createMeshPickable, pick, pickFromNode, samplePickAttribute, TrianglePickPool, PickHit, SurfaceRect` |
| `@fourjs/math` | `Vector2` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-input.js` | `WebXRController` | Import (type-only) |

**Exports:**
- Classes: `InteractiveGroup`
- Interfaces: `SurfaceInteraction`

---

### `packages/fourjs/src/collada-images.ts` - collada-images module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `createKmzLoader, createColladaSceneLoader, createTextureDecoder, AssetLoader, ColladaScene, KmzAsset, ColladaTextureBinding, TextureAsset, TextureLoaderOptions` |
| `@fourjs/render` | `Texture, TextureMinFilter, TextureWrap` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada.js` | `instantiateCollada, ColladaInstance` | Import |

**Exports:**
- Interfaces: `ColladaImageOptions`, `KmzSceneLoaderOptions`
- Functions: `instantiateTexturedCollada`, `createKmzSceneLoader`, `createNativeColladaLoader`

---

### `packages/fourjs/src/unwrap-mesh-uvs.ts` - unwrap-mesh-uvs module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `UvAtlasMesh, unwrapUVs, UvAtlas, UvAtlasOptions, UvAtlasInput` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransforms, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./posed-positions.js` | `posedPositions` | Import |

**Exports:**
- Interfaces: `SceneUvAtlas`
- Functions: `unwrapMeshUVs`

---

### `packages/fourjs/src/serialization.ts` - serialization module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/serialization` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/serialization`

---

### `packages/fourjs/src/point-light-helper.ts` - point-light-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `octahedronGeometry, wireframeGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `ColorRGB` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, setNodeWorldMatrix, PointLight` |

**Exports:**
- Classes: `PointLightHelper`

---

### `packages/fourjs/src/scene-raycaster.ts` - scene-raycaster module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `geometryPrimitiveRange, BufferGeometry` |
| `@fourjs/input` | `createPickRay, PrimitivePickGeometry, samplePickAttribute, triangleParameter, TrianglePickSurface, PickHit` |
| `@fourjs/math` | `Matrix4, Ray, Vector2, Vector3` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `BatchedMesh, CameraFacingSprite, Mesh, Renderable, Sprite` |
| `@fourjs/scene` | `resolveWorldTransform, LOD, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-instance-sources.js` | `threePrimitiveSources, threeInstanceHosts, threeInstanceSources` | Import |

**Exports:**
- Classes: `SceneRaycaster`
- Interfaces: `SceneRayHit`, `SceneRaycastObject`

---

### `packages/fourjs/src/map-controls.ts` - map-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `createPickRay` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/motion` | `OrbitRig` |
| `@fourjs/scene` | `OrthographicCamera, PerspectiveCamera` |

**Exports:**
- Classes: `MapControls`, `OrbitControls`
- Interfaces: `MapControlSurface`

---

### `packages/fourjs/src/inspector-parameters.ts` - inspector-parameters module

**Exports:**
- Classes: `ParameterInspector`
- Interfaces: `ParameterElement`, `InspectorRange`, `InspectorControl`

---

### `packages/fourjs/src/particles.ts` - particles module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/particles` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/particles`

---

### `packages/fourjs/src/usd-loader.ts` - usd-loader module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `composeUsd, createUsdLoader, AssetLoader, UsdComposeOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd.js` | `instantiateUsd, UsdInstance` | Import |
| `./usd-textures.js` | `instantiateTexturedUsd, UsdImageOptions` | Import |

**Exports:**
- Interfaces: `UsdSceneLoaderOptions`
- Functions: `createUsdSceneLoader`

---

### `packages/fourjs/src/physics-soft.ts` - physics-soft module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics-soft` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/physics-soft`

---

### `packages/fourjs/src/animation.ts` - animation module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/animation`

---

### `packages/fourjs/src/view-helper.ts` - view-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `cylinderGeometry, circleGeometry2D, planeGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/render` | `Mesh, Texture, Renderer, RenderTarget` |
| `@fourjs/scene` | `Group, OrthographicCamera, resolveWorldTransform, resolveWorldTransforms, Camera` |

**Exports:**
- Classes: `ViewHelper`
- Types: `ViewDirection`

---

### `packages/fourjs/src/skyscraper-interior.ts` - skyscraper-interior module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterialBuilder, ShaderNode, ShaderExpression` |
| `@fourjs/render` | `bindNodeEnvironment, encodeFloat16, Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./skyscraper-palette.js` | `linearSwatchFromHex, mix` | Import |

**Exports:**
- Types: `RoomRandom`
- Functions: `furnishRoom`, `createRoomAtlas`, `createStockAtlas`, `createRoomMaterial`

---

### `packages/fourjs/src/math.ts` - math module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/math`

---

### `packages/fourjs/src/webxr-composition.ts` - webxr-composition module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `VideoTextureSource` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-types.js` | `WebXRFrame` | Import (type-only) |
| `./webxr-types.js` | `WebXRProjectionSubImage` | Import (type-only) |

**Exports:**
- Interfaces: `WebXRCompositionLayer`, `WebXRShapeBinding`, `WebXRShape`, `WebXRMediaShape`, `WebXRMediaBinding`
- Types: `WebXRShapeInit`, `WebXRMediaInit`, `WebXRLayerRequest`
- Functions: `trackWebXRShapes`

---

### `packages/fourjs/src/rhino.ts` - rhino module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `RhinoAsset, RhinoObject` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, UnlitMaterial` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `CameraFacingSprite, Mesh` |
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./rhino-text-dot.js` | `rasterRhinoTextDot` | Import |
| `./rhino-light.js` | `instantiateRhinoLight` | Import |

**Exports:**
- Functions: `instantiateRhino`

---

### `packages/fourjs/src/vertex-direction-guide.ts` - vertex-direction-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix3, Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform` |

**Exports:**
- Functions: `createVertexDirectionGuide`

---

### `packages/fourjs/src/rhino-light.ts` - rhino-light module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `RhinoLight` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `DirectionalLight, PointLight, RectAreaLight, SpotLight` |

**Exports:**
- Functions: `instantiateRhinoLight`

---

### `packages/fourjs/src/usdz-material.ts` - usdz-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `textureBlockLayouts` |
| `@fourjs/render` | `isNormalizedByteFormat, expandNormalizedTexels` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/geometry` | `encodeRgbaPng` |
| `@fourjs/materials` | `LitMaterial, StandardMaterial, MaterialTexture, UnlitMaterial` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-texture-pixels.js` | `DeferTexturePixels, ExportTexturePixels` | Import (type-only) |
| `./resize-rgba8.js` | `resizeRgba8` | Import |
| `./texture-transform-export.js` | `decomposeTextureAxes` | Import |
| `./usdz-package.js` | `UsdzEntry` | Import (type-only) |

**Exports:**
- Functions: `usdMaterialWriter`

---

### `packages/fourjs/src/webgpu-depth-pyramid.ts` - webgpu-depth-pyramid module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `RenderTarget` |
| `@fourjs/render-webgpu` | `WebgpuRenderer, WgpuComputeBuffer` |
| `@fourjs/scene` | `copyCameraProjection, Camera` |

**Exports:**
- Classes: `WebgpuDepthPyramid`

---

### `packages/fourjs/src/inspector-graph-canvas.ts` - inspector-graph-canvas module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `forEachShaderNodeReference, ShaderGraph` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Classes: `InspectorGraphCanvas`

---

### `packages/fourjs/src/skyscraper.ts` - skyscraper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `skyscraperGeometry, SkyscraperOptions, BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, NodeMaterial` |
| `@fourjs/math` | `ColorRGB` |
| `@fourjs/render` | `Mesh, Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./skyscraper-weather.js` | `SkyscraperWeather` | Import |
| `./skyscraper-palette.js` | `hash, linearSwatchFromHex, mix, roomRandom, times` | Import |
| `./skyscraper-interior.js` | `furnishRoom, createStockAtlas, createRoomAtlas, createRoomMaterial` | Import |

**Exports:**
- Classes: `Skyscraper`
- Interfaces: `SkyscraperSurfaceOptions`
- Functions: `skyscraperColor`, `createSkyscraper`, `createSkyscraper`, `createSkyscraper`

---

### `packages/fourjs/src/three-instance-sources.ts` - The authored geometry a primitive view was expanded from, when the view

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/input` | `PickPrimitiveKind` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Functions: `threeAuthoredGeometry`
- Constants: `threeInstanceSources`, `threeInstanceHosts`, `threePrimitiveSources`, `threeLineDashPatterns`

---

### `packages/fourjs/src/inspector-grade-presets.ts` - The source extension restores its default module order for neutral and loads only active

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-grade-stages.js` | `InspectorGradeStage` | Import (type-only) |
| `./inspector-grade-stages.js` | `InspectorCurvePoint` | Import (type-only) |

**Exports:**
- Types: `InspectorGradePreset`
- Functions: `presetStages`
- Constants: `INSPECTOR_GRADE_PRESETS`

---

### `packages/fourjs/src/usd-skeleton.ts` - usd-skeleton module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdAsset, UsdPrim, UsdValue` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Bone, Group, Skeleton` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/materials` | `StandardMaterial` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-geometry.js` | `usdNumbers` | Import |
| `./usd-time.js` | `usdSamples` | Import |

**Exports:**
- Functions: `inherited`, `usdSkeletons`

---

### `packages/fourjs/src/posed-positions.ts` - posed-positions module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `CpuSkinning` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh` |

**Exports:**
- Functions: `posedPositions`

---

### `packages/fourjs/src/three-toon-node-material.ts` - three-toon-node-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ToonMaterial` |

**Exports:**
- Classes: `ThreeToonNodeMaterial`

---

### `packages/fourjs/src/inspector-grade-stages.ts` - inspector-grade-stages module

**Exports:**
- Interfaces: `InspectorCurvePoint`, `InspectorGradeStage`
- Types: `InspectorCurveChannel`, `InspectorGradeCurves`, `EditableGradeCurves`, `InspectorGradeOperation`
- Constants: `gradeCurveChannels`, `gradeWheelFields`, `gradeStageDefinitions`

---

### `packages/fourjs/src/room-environment.ts` - Position, scale and yaw of each prop in room-local coordinates.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `boxGeometry` |
| `@fourjs/materials` | `StandardMaterial, UnlitMaterial, Material` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `PointLight, Scene` |

**Exports:**
- Classes: `RoomEnvironment`

---

### `packages/fourjs/src/sculptor.ts` - sculptor module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter` |
| `@fourjs/geometry` | `BufferGeometry, mergeVertices, sculptGeometry, selectSculptSurface, subdivideSculptGeometry, decimateSculptGeometry, SculptDeformation` |
| `@fourjs/input` | `createPickRay` |
| `@fourjs/math` | `Matrix4, Ray, Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./sculpt-pick.js` | `localSculptRay, pickSculptFace, sculptHitNormal, sculptFrameNormals` | Import |

**Exports:**
- Classes: `Sculptor`
- Interfaces: `SculptSurface`
- Types: `SculptTool`

---

### `packages/fourjs/src/three-animation-loader.ts` - three-animation-loader module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `parseThreeAnimationClip, ThreeAnimationOptions, ThreeAnimationClip` |
| `@fourjs/assets` | `jsonLoader, AssetLoader` |

**Exports:**
- Functions: `createThreeAnimationLoader`

---

### `packages/fourjs/src/arcball-gizmo.ts` - arcball-gizmo module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./arcball-controls.js` | `ArcballControls` | Import (type-only) |

**Exports:**
- Classes: `ArcballGizmo`

---

### `packages/fourjs/src/text.ts` - text module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/text` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/text`

---

### `packages/fourjs/src/usd-linear-geometry.ts` - usd-linear-geometry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdPrim` |
| `@fourjs/geometry` | `BufferGeometry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-geometry.js` | `usdNumbers, usdStream` | Import |

**Exports:**
- Functions: `usdLinearGeometry`

---

### `packages/fourjs/src/webxr-layers.ts` - webxr-layers module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-webgl` | `WebglRenderer` |
| `@fourjs/scene` | `Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-multiview.js` | `createXRMultiview` | Import |
| `./webxr-composition.js` | `WebXRShapeBinding` | Import (type-only) |
| `./webxr-types.js` | `WebXRProjectionSubImage, WebXRSession, WebXRView` | Import (type-only) |
| `./webxr-types.js` | `WebXRProjectionSubImage` | Re-export (type-only) |

**Exports:**
- Interfaces: `WebXRProjectionLayer`, `WebXRProjectionBinding`, `WebXRProjectionOptions`
- Functions: `createProjectionTarget`
- Re-exports: `WebXRProjectionSubImage`

---

### `packages/fourjs/src/fbx-cpu-morph.ts` - fbx-cpu-morph module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `FbxShapeTarget` |
| `@fourjs/geometry` | `BufferGeometry` |

**Exports:**
- Functions: `fbxCpuMorph`

---

### `packages/fourjs/src/three-object.ts` - three-object module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `parseThreeAnimationClip, setAnimationEulerRotation, SceneAnimationTarget, ThreeAnimationClip` |
| `@fourjs/assets` | `jsonLoader, AssetLoader` |
| `@fourjs/geometry` | `BufferGeometry, expandDrawIndices, ThreeGeometryAsset` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/materials` | `PointMaterial, NodeMaterial` |
| `@fourjs/render` | `CameraFacingSprite, Mesh, PointCloud, setSceneFog, Texture` |
| `@fourjs/scene` | `Bone, Group, LOD, MorphWeights, Node, Scene, Skeleton, restoreNodeId` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-shader-node.js` | `indexThreeShaderNodes` | Import |
| `./three-instance-sources.js` | `threePrimitiveSources, threeLineDashPatterns` | Import |
| `./three-object-optics.js` | `threeObjectOptics` | Import |
| `./three-primitive.js` | `parseObjectGeometry, ThreeGeometryReader` | Import |
| `./three-morph-weights.js` | `readThreeMorphWeights, readThreeGeometryMorphNames, importedMorphIndices` | Import |
| `./three-euler.js` | `parseThreeEuler` | Import |
| `./three-environment.js` | `bindThreeEnvironment` | Import |
| `./three-color.js` | `readThreeColor` | Import |
| `./three-material.js` | `parseThreeMaterial, ThreeMaterialAsset, ThreeMaterialImportOptions` | Import |
| `./three-sprite-material.js` | `ThreeSpriteMaterial` | Import |
| `./three-batch.js` | `importThreeBatch, rememberThreeBatch` | Import |
| `./three-line-dashes.js` | `threeLineDashes` | Import |
| `./three-object-data.js` | `Doc, importedNodeAnimations, doc, records, id, unique, byId, finite, vector` | Import |
| `./three-object-rigs.js` | `ThreeObjectRigs, instantiateThreeInstances` | Import |
| `./three-texture.js` | `parseThreeTextureResources, ThreeTextureImportOptions, ThreeTextureResources` | Import |

**Exports:**
- Interfaces: `ThreeObjectAsset`
- Types: `ThreeObjectImportOptions`
- Functions: `parseThreeObject`, `createThreeObjectLoader`

---

### `packages/fourjs/src/graphics-availability-message.ts` - graphics-availability-message module

**Exports:**
- Functions: `createGraphicsAvailabilityMessage`

---

### `packages/fourjs/src/water-material.ts` - water-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterialBuilder, MaterialTexture, NodeMaterial, ShaderExpression` |

**Exports:**
- Interfaces: `SunlitWaterOptions`, `FlowWaterOptions`
- Types: `WaterShadingOptions`
- Functions: `buildWaterMaterial`

---

### `packages/fourjs/src/three-object-optics.ts` - Object3D.toJSON fields shared with ordinary scene containers. Unknown payload

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, SphericalHarmonics3, Vector3` |
| `@fourjs/scene` | `DirectionalLight, HemisphereLight, Group, LightProbe, OrthographicCamera, PerspectiveCamera, PointLight, RectAreaLight, SpotLight, setSpotShadowProjection, resolveWorldTransform, CameraViewOffset, Node, IesAngularTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-object-data.js` | `vector` | Import |
| `./three-color.js` | `readThreeColor` | Import |

**Exports:**
- Functions: `threeObjectOptics`, `threeLightTarget`, `threeDirectionalLens`, `threeLightAdapter`

---

### `packages/fourjs/src/planar-surface.ts` - planar-surface module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `NodeMaterialBuilder, MaterialTexture, NodeMaterial` |
| `@fourjs/math` | `Matrix4, Plane, Vector3` |
| `@fourjs/render` | `Mesh, RenderTarget, Renderer` |
| `@fourjs/scene` | `Camera, Node, PlanarReflectionCamera, PlanarRefractionCamera, createFullscreenViewport, resolveWorldTransform, resolveWorldTransforms` |

**Exports:**
- Classes: `PlanarSurface`
- Interfaces: `PlanarSurfaceOptions`

---

### `packages/fourjs/src/export-transform-clips.ts` - export-transform-clips module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationTrack, AnimationClip` |
| `@fourjs/geometry` | `GlbAnimation, GlbAnimationChannel` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-morph-clips.js` | `packMorphChannels` | Import |

**Exports:**
- Interfaces: `MeshSceneClip`
- Functions: `exportTransformClips`

---

### `packages/fourjs/src/usdz-blend-shapes.ts` - usdz-blend-shapes module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationTrackLike` |
| `@fourjs/render` | `Mesh` |

**Exports:**
- Functions: `usdExportShapes`

---

### `packages/fourjs/src/grounded-skybox.ts` - grounded-skybox module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `sphereGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/render` | `Mesh, Texture` |

**Exports:**
- Functions: `createGroundedSkybox`

---

### `packages/fourjs/src/webxr-multiview.ts` - webxr-multiview module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `buildRenderList, FrustumArray, getCubeBackgroundSettings, getSceneFog, getSceneTextureBackground, isViewMirrored, viewLayerMask, RenderItem` |
| `@fourjs/render-webgl` | `createStereoUnlitProgram, WebglContext, WebglRenderer` |
| `@fourjs/scene` | `copyCameraProjection, Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-types.js` | `WebXRProjectionSubImage` | Import (type-only) |

**Exports:**
- Functions: `createXRMultiview`

---

### `packages/fourjs/src/css-renderer.ts` - Preserve the browser's HTML element type when DOM declarations are available.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Quaternion, Vector2, Vector3, Vector4` |
| `@fourjs/scene` | `Camera, OrthographicCamera, PerspectiveCamera, Node, layersMatch, copyCameraProjection, resolveWorldTransforms` |

**Exports:**
- Classes: `CSS2DObject`, `CSS2DRenderer`, `CSS3DObject`, `CSS3DSprite`, `CSS3DRenderer`
- Interfaces: `CssElement`, `CssRendererOptions`

---

### `packages/fourjs/src/three-tube.ts` - three-tube module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `curveTubeGeometry` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/motion` | `ArcLengthPath, cardinalSplineTrajectory, ParametricTrajectory, CubicBezierTrajectory, LinearTrajectory, Trajectory` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-primitive-surface.js` | `RecordData, scalar, segments, reserve` | Import |

**Exports:**
- Functions: `curvePath`, `tube`

---

### `packages/fourjs/src/three-euler.ts` - three-euler module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Euler, EulerOrder` |

**Exports:**
- Functions: `parseThreeEuler`

---

### `packages/fourjs/src/retarget-clip.ts` - retarget-clip module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationClip, AnimationMixer, AnimationTrack, quaternionAdapter, vector3Adapter, AnimationTrackLike` |
| `@fourjs/scene` | `Bone, Group, Skeleton, SkeletonRetarget, Node, RetargetOptions` |
| `@fourjs/math` | `Quaternion, Vector3` |

**Exports:**
- Interfaces: `BakeRetargetOptions`
- Functions: `bakeRetargetClip`

---

### `packages/fourjs/src/input.ts` - input module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/input`

---

### `packages/fourjs/src/pick-provider.ts` - The four-line adapter RFC 0005 §2 promised (§71, §45; 2026-08-28): a

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `PickProvider` |
| `@fourjs/render` | `PickingService` |
| `@fourjs/scene` | `Viewport` |

**Exports:**
- Functions: `createPickProvider`

---

### `packages/fourjs/src/usd-primitives.ts` - usd-primitives module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdPrim` |
| `@fourjs/geometry` | `boxGeometry, sphereGeometry, coneGeometry, cylinderGeometry, capsuleGeometry, transformGeometry` |
| `@fourjs/math` | `Matrix4` |

**Exports:**
- Functions: `usdPrimitive`

---

### `packages/fourjs/src/city-surface-color.ts` - city-surface-color module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorRGB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./skyscraper-palette.js` | `linearSwatchFromHex` | Import |
| `./skyscraper-palette.js` | `mix, times` | Re-export |

**Exports:**
- Functions: `rgb`, `smooth`
- Constants: `clamp`
- Re-exports: `mix`, `times`

---

### `packages/fourjs/src/inspector-grade-graph.ts` - inspector-grade-graph module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderTarget, RenderGraph, EffectRenderPass, ColorLutEffect, OutputTransformEffect` |

**Exports:**
- Functions: `bindGradeGraph`

---

### `packages/fourjs/src/ssr-ground-reflector.ts` - ssr-ground-reflector module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `ShaderGraphBuilder` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `RenderTarget, Renderer` |
| `@fourjs/scene` | `copyCameraProjection, Node, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./planar-surface.js` | `PlanarSurface` | Import |

**Exports:**
- Classes: `SsrGroundReflector`

---

### `packages/fourjs/src/obj-scene.ts` - obj-scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `exportObj, ObjMesh` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh, Renderable` |
| `@fourjs/scene` | `resolveWorldTransforms, Node` |

**Exports:**
- Functions: `exportMeshSceneObj`

---

### `packages/fourjs/src/index.ts` - The umbrella package (§98): one namespace per workspace package, plus the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `StaticBoxContact` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./sculptor.js` | `Sculptor, SculptTool, SculptSurface` | Re-export |
| `./tile-creased-normals.js` | `TileCreasedNormalsPlugin` | Re-export |
| `./vertex-direction-guide.js` | `createVertexDirectionGuide` | Re-export |
| `./city-scene.js` | `createCity, CitySurface` | Re-export |
| `./materialx-sampled.js` | `createMaterialXUnlitGraph` | Re-export |
| `./materialx.js` | `instantiateMaterialXSurface` | Re-export |
| `./lwo.js` | `instantiateLwo, createNativeLwoLoader, NativeLwoLoaderOptions, LwoInstance` | Re-export |
| `./directional-light-helper.js` | `DirectionalLightHelper` | Re-export |
| `./arrow-guide.js` | `ArrowGuide, ArrowGuideOptions` | Re-export |
| `./plane-guide.js` | `PlaneGuide` | Re-export |
| `./fbx.js` | `instantiateFbx, FbxInstance` | Re-export |
| `./application.js` | `Application` | Re-export |
| `./live-resource-counts.js` | `readLiveResourceCounts` | Re-export |
| `./plugins.js` | `ASSET_LOADERS, COMPONENT_SERIALIZERS, COMPUTE_WORKLOADS, EDITOR_TOOLS, RENDERER_REGISTRY, RENDER_GRAPH, SCENE_MIGRATIONS, SHADER_OPERATORS, SIMULATION_SYSTEMS, PATH_PLANNERS, SOLVER_REGISTRY, UI_CONTROLS` | Re-export |
| `./plugins.js` | `EditorToolRegistry` | Re-export |
| `./scene-node-copy.js` | `cloneSceneNode, copySceneNode, SceneNodeCopyOptions` | Re-export |
| `./scene-serializers.js` | `BUTTON_NODE_TYPE, CHECKBOX_NODE_TYPE, CIRCLE_NODE_TYPE, DIRECTIONAL_LIGHT_NODE_TYPE, HEMISPHERE_LIGHT_NODE_TYPE, RECT_AREA_LIGHT_NODE_TYPE, LIGHT_PROBE_NODE_TYPE, ELLIPSE_NODE_TYPE, IMAGE_NODE_TYPE, LABEL_NODE_TYPE, ORTHOGRAPHIC_CAMERA_NODE_TYPE, PANEL_NODE_TYPE, PATH_SHAPE_NODE_TYPE, PERSPECTIVE_CAMERA_NODE_TYPE, POINT_LIGHT_NODE_TYPE, POLYGON_NODE_TYPE, PROGRESS_NODE_TYPE, RADIO_BUTTON_NODE_TYPE, RECTANGLE_NODE_TYPE, REGULAR_POLYGON_NODE_TYPE, RENDERABLE_NODE_TYPE, RING_NODE_TYPE, SECTOR_NODE_TYPE, SLIDER_NODE_TYPE, SPOT_LIGHT_NODE_TYPE, SPRITE_NODE_TYPE, STAR_NODE_TYPE, TEXT_NODE_TYPE, TOGGLE_NODE_TYPE, composeSceneNodeTypes, registerPhysicsSerializers, registerRenderSerializers, registerSceneNodeTypes, registerShapeSerializers, registerTextSerializers, registerUISerializers, resourceCatalog, restoreNodeId` | Re-export |
| `./text-node.js` | `Text` | Re-export |
| `./sdf-text-material.js` | `SdfTextMaterial, SdfTextMaterialOptions` | Re-export |
| `./compute-pass.js` | `ComputePass` | Re-export |
| `./vox.js` | `instantiateVox, VoxInstance` | Re-export |
| `./usd-textures.js` | `instantiateTexturedUsd, UsdImageOptions` | Re-export |
| `./usd-loader.js` | `createUsdSceneLoader, UsdSceneLoaderOptions` | Re-export |
| `./usd.js` | `instantiateUsd, UsdInstance` | Re-export |
| `./merge-ldraw.js` | `mergeLdrawParts` | Re-export |
| `./ldraw.js` | `instantiateLdraw, LdrawInstance` | Re-export |
| `./amf.js` | `instantiateAmf, AmfInstance` | Re-export |
| `./three-mf-images.js` | `instantiateTexturedThreeMf` | Re-export |
| `./three-mf.js` | `instantiateThreeMf, ThreeMfInstance` | Re-export |
| `./gltf.js` | `instantiateGltf` | Re-export |
| `./export-mesh-scene.js` | `exportMeshSceneGlb, exportMeshSceneGlbAsync, exportMeshSceneGltfAsync, MeshSceneGlbAsyncOptions, exportMeshSceneGltf, MeshSceneGlbOptions` | Re-export |
| `./pick-provider.js` | `createPickProvider` | Re-export |
| `./manifest-catalog.js` | `preloadManifestIntoCatalog` | Re-export |
| `./unwrap-mesh-uvs.js` | `unwrapMeshUVs, SceneUvAtlas` | Re-export |
| `./meshlet-draw.js` | `MeshletDraw` | Re-export |
| `./webgpu-meshlet-draw.js` | `WebgpuMeshletDraw` | Re-export |
| `./webgpu-visibility-pass.js` | `WebgpuVisibilityPass, VisibilityDraw` | Re-export |
| `./webgpu-depth-pyramid.js` | `WebgpuDepthPyramid` | Re-export |
| `./curve-flow.js` | `CurveFlow, CurveFlowOptions` | Re-export |
| `./instanced-curve-flow.js` | `InstancedCurveFlow, InstancedCurveFlowOptions` | Re-export |
| `./webxr-input.js` | `WebXRController, WebXRHand, WebXRHandJoint, WebXRControllerEvent, WebXRAction` | Re-export |
| `./webxr.js` | `startWebXRPresentation` | Re-export |
| `./ply-scene.js` | `exportMeshScenePly` | Re-export |
| `./usdz.js` | `exportMeshSceneUsdz, exportMeshSceneUsdzAsync, UsdzExportOptions, UsdzExportAsyncOptions` | Re-export |
| `./stl-scene.js` | `exportMeshSceneStl` | Re-export |
| `./obj-scene.js` | `exportMeshSceneObj` | Re-export |
| `./three-material.js` | `parseThreeMaterial, createThreeMaterialLoader, ThreeMaterialAsset, ThreeMaterialImportOptions` | Re-export |
| `./three-shader-node.js` | `parseThreeShaderNode, ThreeShaderExpression` | Re-export |
| `./three-texture.js` | `createThreeTextureLoader, parseThreeTextureResources, writeThreeTexture, ThreeHostImage, ThreeTextureBinding, ThreeTextureImportOptions, ThreeTextureJSONMeta, ThreeTextureResources, ThreeTextureUv, ThreeTextureWriteOptions` | Re-export |
| `./obj-import.js` | `instantiateObj, ObjTextureResolver` | Re-export |
| `./obj-loader.js` | `createNativeObjLoader, NativeObjLoaderOptions` | Re-export |
| `./render-target-export.js` | `exportRenderTargetKtx2, exportRenderTargetExr` | Re-export |
| `./ascii-effect.js` | `renderTargetToAscii, AsciiEffectOptions` | Re-export |
| `./hemisphere-light-helper.js` | `HemisphereLightHelper` | Re-export |
| `./skeleton-guide.js` | `SkeletonGuide` | Re-export |
| `./ccd-guide.js` | `CCDGuide` | Re-export |
| `./static-triangle-index-helper.js` | `StaticTriangleIndexHelper` | Re-export |
| `./point-light-helper.js` | `PointLightHelper` | Re-export |
| `./spot-light-helper.js` | `SpotLightHelper` | Re-export |
| `./box-guide.js` | `BoxGuide` | Re-export |
| `./camera-helper.js` | `CameraHelper` | Re-export |
| `./cascade-shadow-helper.js` | `CascadeShadowHelper` | Re-export |
| `./light-probe-grid-helper.js` | `LightProbeGridHelper` | Re-export |
| `./three-animation-loader.js` | `createThreeAnimationLoader` | Re-export |
| `./bvh.js` | `instantiateBvh, BvhInstance` | Re-export |
| `./retarget-clip.js` | `bakeRetargetClip, BakeRetargetOptions` | Re-export |
| `./scene-collision.js` | `SceneCollisionIndex, SceneTriangleSource` | Re-export |
| `./rhino.js` | `instantiateRhino` | Re-export |
| `./tds-images.js` | `createTdsSceneLoader, TdsSceneLoaderOptions` | Re-export |
| `./tds.js` | `instantiateTds, TdsInstance, TdsTextureResolver` | Re-export |
| `./reduce-scene-vertices.js` | `reduceSceneVertices` | Re-export |
| `./collada.js` | `instantiateCollada, ColladaInstance, ColladaMorphInstance` | Re-export |
| `./vrml.js` | `instantiateVrml, VrmlInstance` | Re-export |
| `./collada-images.js` | `createKmzSceneLoader, createNativeColladaLoader, instantiateTexturedCollada, ColladaImageOptions, KmzSceneLoaderOptions` | Re-export |
| `./vertex-directions.js` | `collectVertexDirections` | Re-export |
| `./light-guides.js` | `collectLightGuide, LightGuideOptions` | Re-export |
| `./animation-path-guide.js` | `createAnimationPathGuide, AnimationPathGuideOptions` | Re-export |
| `./frame-timer.js` | `FrameTimer` | Re-export |
| `./pointer-lock-controls.js` | `PointerLockControls, PointerLockSurface` | Re-export |
| `./grounded-skybox.js` | `createGroundedSkybox` | Re-export |
| `./color-environment.js` | `createColorEnvironment` | Re-export |
| `./debug-environment.js` | `DebugEnvironment` | Re-export |
| `./room-environment.js` | `RoomEnvironment` | Re-export |
| `./audio-cone-guide.js` | `collectAudioConeGuide, AudioConeGuideOptions` | Re-export |
| `./texture-helper.js` | `TextureHelper` | Re-export |
| `./arcball-controls.js` | `ArcballControls, ArcballClock, ArcballClipboard` | Re-export |
| `./arcball-gizmo.js` | `ArcballGizmo` | Re-export |
| `./trackball-controls.js` | `TrackballControls` | Re-export |
| `./map-controls.js` | `MapControls, OrbitControls, MapControlSurface` | Re-export |
| `./transform-gizmo.js` | `TransformGizmo` | Re-export |
| `./view-helper.js` | `ViewHelper, ViewDirection` | Re-export |
| `./planar-surface.js` | `PlanarSurface, PlanarSurfaceOptions` | Re-export |
| `./water.js` | `WaterSurface, WaterSurfaceOptions` | Re-export |
| `./css-renderer.js` | `CSS2DObject, CSS2DRenderer, CSS3DRenderer, CSS3DObject, CSS3DSprite, CssElement, CssRendererOptions` | Re-export |
| `./selection-box.js` | `SelectionBox` | Re-export |
| `./html-mesh.js` | `HTMLMesh` | Re-export |
| `./interaction-manager.js` | `InteractionManager` | Re-export |
| `./interactive-group.js` | `InteractiveGroup, SurfaceInteraction` | Re-export |
| `./three-object.js` | `parseThreeObject, createThreeObjectLoader, ThreeObjectAsset, ThreeObjectImportOptions` | Re-export |
| `./scene-raycaster.js` | `SceneRaycaster, SceneRayHit, SceneRaycastObject` | Re-export |
| `./three-camera-writer.js` | `writeThreeCamera, ThreeCameraRecord` | Re-export |
| `./skyscraper.js` | `createSkyscraper, skyscraperColor, Skyscraper, SkyscraperSurfaceOptions` | Re-export |
| `./tree.js` | `createTree` | Re-export |
| `./tree-bark.js` | `createTreeMaterial, treeBarkGrain, TreeBarkOptions` | Re-export |
| `./three-scene-writer.js` | `writeThreeObject, ThreeSceneWriteOptions` | Re-export |
| `./city-furniture.js` | `streetlightGeometry, trafficlightGeometry, trashcanGeometry, benchGeometry, hydrantGeometry` | Re-export |
| `./city-street-tree.js` | `streetTreeGeometry` | Re-export |
| `./city-sidewalk.js` | `sidewalkGeometry` | Re-export |
| `./city-pedestrian.js` | `pedestrianGeometry, pedestrianInstances` | Re-export |
| `./city-car-surface.js` | `createCityCarSurface` | Re-export |
| `./city-car.js` | `carGeometry, carInstances` | Re-export |
| `./cube-texture-loader.js` | `createCubeTextureLoader, CubeTextureLoadOptions` | Re-export |
| `./md2-character.js` | `Md2Character, Md2CharacterParts` | Re-export |
| `./md2-character-complex.js` | `Md2CharacterComplex, Md2Behaviors, Md2Controls` | Re-export |
| `./md2-character-loader.js` | `loadMd2CharacterParts` | Re-export |
| `./morph-playback.js` | `MorphBlendPlayback` | Re-export |
| `./morph-clip-playback.js` | `MorphClipPlayback` | Re-export |
| `./ssr-ground-reflector.js` | `SsrGroundReflector` | Re-export |
| `./svg-fill-texture.js` | `bakeSvgFillTexture` | Re-export |
| `./instance-mesh-group.js` | `createMeshesFromInstances` | Re-export |
| `./material-mesh-groups.js` | `createMeshesFromMaterialGroups, createMultiMaterialObject` | Re-export |
| `./svg-solid-paint.js` | `createSvgSolidPaintMaterial` | Re-export |
| `./scene-voxel-volume.js` | `createSceneVoxelVolume, SceneVoxelVolumeOptions` | Re-export |
| `./voxel-scene.js` | `collectVoxelSceneTriangles, VoxelSceneTriangle, VoxelSceneOptions` | Re-export |
| `./lwo-material.js` | `LwoMaterialOptions` | Re-export (type-only) |
| `./application.js` | `ApplicationEventMap, ApplicationOptions, PhysicsWorldContext, PhysicsWorldFactory, SurfaceObserver, SurfaceResize` | Re-export (type-only) |
| `./plugins.js` | `EditorToolFactory` | Re-export (type-only) |
| `./scene-serializers.js` | `SceneNodeTypeOptions, SceneNodeTypeSupport, SceneResourceCatalog, SceneSerializationSupport, UnknownResourcePolicy` | Re-export (type-only) |
| `./text-node.js` | `TextOptions` | Re-export (type-only) |
| `./compute-pass.js` | `ComputePassBindingEntry, ComputePassBindings, ComputePassOptions` | Re-export (type-only) |
| `./gltf.js` | `GltfInstance` | Re-export (type-only) |
| `./usd-time.js` | `UsdTimeline` | Re-export (type-only) |
| `./export-texture-pixels.js` | `DecompressTexture, ExportTexturePixels, ExportTexturePixels` | Re-export (type-only) |
| `./manifest-catalog.js` | `PreloadManifestIntoCatalogOptions` | Re-export (type-only) |
| `./export-transform-clips.js` | `MeshSceneClip` | Re-export (type-only) |
| `./webxr.js` | `WebXRView, WebXRFrame, WebXRTransform, WebXRInputSource, WebXRLayer, WebXRSession, WebXRPresentationOptions, WebXRPresentation` | Re-export (type-only) |
| `./webxr-hits.js` | `WebXREnvironmentHit, WebXRHitTest, WebXRHitTestOptions` | Re-export (type-only) |
| `./webxr-types.js` | `WebXRTrackable, WebXRHitSource, WebXRHitResult, WebXRHitRayOptions` | Re-export (type-only) |
| `./webxr-types.js` | `WebXRDepthFormat, WebXRDepthBinding, WebXRRuntimeCpuDepth, WebXRRuntimeGpuDepth, WebXRDepthInformation` | Re-export (type-only) |
| `./webxr-depth.js` | `WebXRDepth, WebXRViewport` | Re-export (type-only) |
| `./webxr-anchors.js` | `WebXRAnchor, WebXRAnchorOptions` | Re-export (type-only) |
| `./webxr-types.js` | `WebXRNativeAnchor` | Re-export (type-only) |
| `./webxr-layers.js` | `WebXRProjectionLayer, WebXRProjectionSubImage, WebXRProjectionBinding, WebXRProjectionOptions` | Re-export (type-only) |
| `./webxr-composition.js` | `WebXRCompositionLayer, WebXRLayerRequest, WebXRMediaInit, WebXRMediaShape, WebXRMediaBinding, WebXRShapeInit, WebXRShapeBinding, WebXRShape` | Re-export (type-only) |
| `./collada-joints.js` | `ColladaJointControl` | Re-export (type-only) |
| `./collada.js` | `ColladaTextures` | Re-export (type-only) |
| `./fbx-animation.js` | `FbxAnimationTarget` | Re-export (type-only) |
| `./water-material.js` | `SunlitWaterOptions, FlowWaterOptions, WaterShadingOptions` | Re-export (type-only) |
| `./html-mesh-dom.js` | `HtmlMeshElement` | Re-export (type-only) |
| `./three-primitive.js` | `ThreeGeometryReader` | Re-export (type-only) |

**Exports:**
- Re-exports: `Sculptor`, `SculptTool`, `SculptSurface`, `TileCreasedNormalsPlugin`, `createVertexDirectionGuide`, `createCity`, `CitySurface`, `createMaterialXUnlitGraph`, `instantiateMaterialXSurface`, `instantiateLwo`, `createNativeLwoLoader`, `NativeLwoLoaderOptions`, `LwoInstance`, `DirectionalLightHelper`, `ArrowGuide`, `ArrowGuideOptions`, `PlaneGuide`, `instantiateFbx`, `FbxInstance`, `Application`, `readLiveResourceCounts`, `ASSET_LOADERS`, `COMPONENT_SERIALIZERS`, `COMPUTE_WORKLOADS`, `EDITOR_TOOLS`, `RENDERER_REGISTRY`, `RENDER_GRAPH`, `SCENE_MIGRATIONS`, `SHADER_OPERATORS`, `SIMULATION_SYSTEMS`, `PATH_PLANNERS`, `SOLVER_REGISTRY`, `UI_CONTROLS`, `EditorToolRegistry`, `cloneSceneNode`, `copySceneNode`, `SceneNodeCopyOptions`, `BUTTON_NODE_TYPE`, `CHECKBOX_NODE_TYPE`, `CIRCLE_NODE_TYPE`, `DIRECTIONAL_LIGHT_NODE_TYPE`, `HEMISPHERE_LIGHT_NODE_TYPE`, `RECT_AREA_LIGHT_NODE_TYPE`, `LIGHT_PROBE_NODE_TYPE`, `ELLIPSE_NODE_TYPE`, `IMAGE_NODE_TYPE`, `LABEL_NODE_TYPE`, `ORTHOGRAPHIC_CAMERA_NODE_TYPE`, `PANEL_NODE_TYPE`, `PATH_SHAPE_NODE_TYPE`, `PERSPECTIVE_CAMERA_NODE_TYPE`, `POINT_LIGHT_NODE_TYPE`, `POLYGON_NODE_TYPE`, `PROGRESS_NODE_TYPE`, `RADIO_BUTTON_NODE_TYPE`, `RECTANGLE_NODE_TYPE`, `REGULAR_POLYGON_NODE_TYPE`, `RENDERABLE_NODE_TYPE`, `RING_NODE_TYPE`, `SECTOR_NODE_TYPE`, `SLIDER_NODE_TYPE`, `SPOT_LIGHT_NODE_TYPE`, `SPRITE_NODE_TYPE`, `STAR_NODE_TYPE`, `TEXT_NODE_TYPE`, `TOGGLE_NODE_TYPE`, `composeSceneNodeTypes`, `registerPhysicsSerializers`, `registerRenderSerializers`, `registerSceneNodeTypes`, `registerShapeSerializers`, `registerTextSerializers`, `registerUISerializers`, `resourceCatalog`, `restoreNodeId`, `Text`, `SdfTextMaterial`, `SdfTextMaterialOptions`, `ComputePass`, `instantiateVox`, `VoxInstance`, `instantiateTexturedUsd`, `UsdImageOptions`, `createUsdSceneLoader`, `UsdSceneLoaderOptions`, `instantiateUsd`, `UsdInstance`, `mergeLdrawParts`, `instantiateLdraw`, `LdrawInstance`, `instantiateAmf`, `AmfInstance`, `instantiateTexturedThreeMf`, `instantiateThreeMf`, `ThreeMfInstance`, `instantiateGltf`, `exportMeshSceneGlb`, `exportMeshSceneGlbAsync`, `exportMeshSceneGltfAsync`, `MeshSceneGlbAsyncOptions`, `exportMeshSceneGltf`, `MeshSceneGlbOptions`, `createPickProvider`, `preloadManifestIntoCatalog`, `unwrapMeshUVs`, `SceneUvAtlas`, `MeshletDraw`, `WebgpuMeshletDraw`, `WebgpuVisibilityPass`, `VisibilityDraw`, `WebgpuDepthPyramid`, `CurveFlow`, `CurveFlowOptions`, `InstancedCurveFlow`, `InstancedCurveFlowOptions`, `WebXRController`, `WebXRHand`, `WebXRHandJoint`, `WebXRControllerEvent`, `WebXRAction`, `startWebXRPresentation`, `exportMeshScenePly`, `exportMeshSceneUsdz`, `exportMeshSceneUsdzAsync`, `UsdzExportOptions`, `UsdzExportAsyncOptions`, `exportMeshSceneStl`, `exportMeshSceneObj`, `parseThreeMaterial`, `createThreeMaterialLoader`, `ThreeMaterialAsset`, `ThreeMaterialImportOptions`, `parseThreeShaderNode`, `ThreeShaderExpression`, `createThreeTextureLoader`, `parseThreeTextureResources`, `writeThreeTexture`, `ThreeHostImage`, `ThreeTextureBinding`, `ThreeTextureImportOptions`, `ThreeTextureJSONMeta`, `ThreeTextureResources`, `ThreeTextureUv`, `ThreeTextureWriteOptions`, `instantiateObj`, `ObjTextureResolver`, `createNativeObjLoader`, `NativeObjLoaderOptions`, `exportRenderTargetKtx2`, `exportRenderTargetExr`, `renderTargetToAscii`, `AsciiEffectOptions`, `HemisphereLightHelper`, `SkeletonGuide`, `CCDGuide`, `StaticTriangleIndexHelper`, `PointLightHelper`, `SpotLightHelper`, `BoxGuide`, `CameraHelper`, `CascadeShadowHelper`, `LightProbeGridHelper`, `createThreeAnimationLoader`, `instantiateBvh`, `BvhInstance`, `bakeRetargetClip`, `BakeRetargetOptions`, `SceneCollisionIndex`, `SceneTriangleSource`, `instantiateRhino`, `createTdsSceneLoader`, `TdsSceneLoaderOptions`, `instantiateTds`, `TdsInstance`, `TdsTextureResolver`, `reduceSceneVertices`, `instantiateCollada`, `ColladaInstance`, `ColladaMorphInstance`, `instantiateVrml`, `VrmlInstance`, `createKmzSceneLoader`, `createNativeColladaLoader`, `instantiateTexturedCollada`, `ColladaImageOptions`, `KmzSceneLoaderOptions`, `collectVertexDirections`, `collectLightGuide`, `LightGuideOptions`, `createAnimationPathGuide`, `AnimationPathGuideOptions`, `FrameTimer`, `PointerLockControls`, `PointerLockSurface`, `createGroundedSkybox`, `createColorEnvironment`, `DebugEnvironment`, `RoomEnvironment`, `collectAudioConeGuide`, `AudioConeGuideOptions`, `TextureHelper`, `ArcballControls`, `ArcballClock`, `ArcballClipboard`, `ArcballGizmo`, `TrackballControls`, `MapControls`, `OrbitControls`, `MapControlSurface`, `TransformGizmo`, `ViewHelper`, `ViewDirection`, `StaticBoxContact`, `PlanarSurface`, `PlanarSurfaceOptions`, `WaterSurface`, `WaterSurfaceOptions`, `CSS2DObject`, `CSS2DRenderer`, `CSS3DRenderer`, `CSS3DObject`, `CSS3DSprite`, `CssElement`, `CssRendererOptions`, `SelectionBox`, `HTMLMesh`, `InteractionManager`, `InteractiveGroup`, `SurfaceInteraction`, `parseThreeObject`, `createThreeObjectLoader`, `ThreeObjectAsset`, `ThreeObjectImportOptions`, `SceneRaycaster`, `SceneRayHit`, `SceneRaycastObject`, `writeThreeCamera`, `ThreeCameraRecord`, `createSkyscraper`, `skyscraperColor`, `Skyscraper`, `SkyscraperSurfaceOptions`, `createTree`, `createTreeMaterial`, `treeBarkGrain`, `TreeBarkOptions`, `writeThreeObject`, `ThreeSceneWriteOptions`, `streetlightGeometry`, `trafficlightGeometry`, `trashcanGeometry`, `benchGeometry`, `hydrantGeometry`, `streetTreeGeometry`, `sidewalkGeometry`, `pedestrianGeometry`, `pedestrianInstances`, `createCityCarSurface`, `carGeometry`, `carInstances`, `createCubeTextureLoader`, `CubeTextureLoadOptions`, `Md2Character`, `Md2CharacterParts`, `Md2CharacterComplex`, `Md2Behaviors`, `Md2Controls`, `loadMd2CharacterParts`, `MorphBlendPlayback`, `MorphClipPlayback`, `SsrGroundReflector`, `bakeSvgFillTexture`, `createMeshesFromInstances`, `createMeshesFromMaterialGroups`, `createMultiMaterialObject`, `createSvgSolidPaintMaterial`, `createSceneVoxelVolume`, `SceneVoxelVolumeOptions`, `collectVoxelSceneTriangles`, `VoxelSceneTriangle`, `VoxelSceneOptions`, `LwoMaterialOptions`, `ApplicationEventMap`, `ApplicationOptions`, `PhysicsWorldContext`, `PhysicsWorldFactory`, `SurfaceObserver`, `SurfaceResize`, `EditorToolFactory`, `SceneNodeTypeOptions`, `SceneNodeTypeSupport`, `SceneResourceCatalog`, `SceneSerializationSupport`, `UnknownResourcePolicy`, `TextOptions`, `ComputePassBindingEntry`, `ComputePassBindings`, `ComputePassOptions`, `GltfInstance`, `UsdTimeline`, `DecompressTexture`, `ExportTexturePixels`, `PreloadManifestIntoCatalogOptions`, `MeshSceneClip`, `WebXRView`, `WebXRFrame`, `WebXRTransform`, `WebXRInputSource`, `WebXRLayer`, `WebXRSession`, `WebXRPresentationOptions`, `WebXRPresentation`, `WebXREnvironmentHit`, `WebXRHitTest`, `WebXRHitTestOptions`, `WebXRTrackable`, `WebXRHitSource`, `WebXRHitResult`, `WebXRHitRayOptions`, `WebXRDepthFormat`, `WebXRDepthBinding`, `WebXRRuntimeCpuDepth`, `WebXRRuntimeGpuDepth`, `WebXRDepthInformation`, `WebXRDepth`, `WebXRViewport`, `WebXRAnchor`, `WebXRAnchorOptions`, `WebXRNativeAnchor`, `WebXRProjectionLayer`, `WebXRProjectionSubImage`, `WebXRProjectionBinding`, `WebXRProjectionOptions`, `WebXRCompositionLayer`, `WebXRLayerRequest`, `WebXRMediaInit`, `WebXRMediaShape`, `WebXRMediaBinding`, `WebXRShapeInit`, `WebXRShapeBinding`, `WebXRShape`, `ColladaJointControl`, `ColladaTextures`, `FbxAnimationTarget`, `SunlitWaterOptions`, `FlowWaterOptions`, `WaterShadingOptions`, `HtmlMeshElement`, `ThreeGeometryReader`

---

### `packages/fourjs/src/pointer-lock-controls.ts` - pointer-lock-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter` |
| `@fourjs/math` | `Euler, Vector3` |
| `@fourjs/scene` | `Camera` |

**Exports:**
- Classes: `PointerLockControls`
- Interfaces: `PointerLockSurface`

---

### `packages/fourjs/src/tds.ts` - tds module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4, Vector3` |
| `@fourjs/assets` | `TdsAsset, TdsMaterial, TdsMap, TdsMesh` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `createClassicLightingMaterial, ClassicLightingOptions, MaterialTexture, NodeMaterial` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Interfaces: `TdsInstance`
- Types: `TdsTextureResolver`
- Functions: `instantiateTds`

---

### `packages/fourjs/src/city-prop-surface.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `ColorRGB` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-surface-color.js` | `rgb, mix, scale, smooth` | Import |
| `./city-paving.js` | `streetNoise` | Import |

**Exports:**
- Functions: `cityPropSurface`

---

### `packages/fourjs/src/physics-rapier.ts` - physics-rapier module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics-rapier` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/physics-rapier`

---

### `packages/fourjs/src/vertex-directions.ts` - vertex-directions module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `DebugColor, DebugDrawBuffer` |
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Matrix3, Vector3` |
| `@fourjs/render` | `Renderable` |
| `@fourjs/scene` | `resolveWorldTransform` |

**Exports:**
- Functions: `collectVertexDirections`

---

### `packages/fourjs/src/vrml-primitive.ts` - The VRML sphere's U seam is at -X; the cylinder's is at +Z.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `VrmlPrimitive` |
| `@fourjs/geometry` | `BufferGeometry, boxGeometry, sphereGeometry, coneGeometry, cylinderGeometry` |

**Exports:**
- Functions: `primitiveMesh`

---

### `packages/fourjs/src/ui.ts` - ui module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/ui` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/ui`

---

### `packages/fourjs/src/ply-scene.ts` - ply-scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `exportPly, PlyFormat, PlyMesh, PlyExportOptions` |
| `@fourjs/render` | `Mesh, Renderable` |
| `@fourjs/scene` | `resolveWorldTransforms, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-draw-groups.js` | `exportDrawGroups` | Import |

**Exports:**
- Functions: `exportMeshScenePly`, `exportMeshScenePly`, `exportMeshScenePly`, `exportMeshScenePly`

---

### `packages/fourjs/src/inspector-graph-picker.ts` - inspector-graph-picker module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `SurfaceRect` |
| `@fourjs/render` | `Mesh, Sprite` |
| `@fourjs/scene` | `Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./box-guide.js` | `BoxGuide` | Import |
| `./scene-raycaster.js` | `SceneRaycaster, SceneRayHit` | Import |

**Exports:**
- Classes: `ShaderGraphScenePicker`
- Interfaces: `GraphPickingSurface`

---

### `packages/fourjs/src/inspector-timeline.ts` - inspector-timeline module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `RenderStatistics` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-methods.js` | `observeInspectorMethods` | Import |
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Classes: `FrameTimelineInspector`
- Interfaces: `TimelineCall`, `TimelineFrame`, `TimelineGroup`
- Functions: `groupTimelineCalls`

---

### `packages/fourjs/src/inspector-console.ts` - inspector-console module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterInspector, ParameterElement` | Import |

**Exports:**
- Classes: `ConsoleInspector`
- Types: `InspectorLogLevel`

---

### `packages/fourjs/src/three-primitive-surface.ts` - three-primitive-surface module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |

**Exports:**
- Classes: `Surface`
- Types: `RecordData`
- Functions: `scalar`, `segments`, `reserve`
- Constants: `turn`

---

### `packages/fourjs/src/webgpu-meshlet-draw.ts` - Project the enclosing cube. A bound crossing the near plane stays visible.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, MeshletLODs` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh, ComputeBinding` |
| `@fourjs/render-webgpu` | `WebgpuRenderer, WgpuComputeBuffer` |
| `@fourjs/scene` | `Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./meshlet-view.js` | `MeshletView` | Import |
| `./webgpu-depth-pyramid.js` | `WebgpuDepthPyramid` | Import (type-only) |

**Exports:**
- Classes: `WebgpuMeshletDraw`

---

### `packages/fourjs/src/ccd-guide.ts` - ccd-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, sphereGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, srgbToLinear, Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group, resolveWorldTransform, Node` |

**Exports:**
- Classes: `CCDGuide`

---

### `packages/fourjs/src/box-guide.ts` - box-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `boxLineGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Box3, Matrix4, Vector3` |
| `@fourjs/render` | `Mesh, setBoxFromObject` |
| `@fourjs/scene` | `setNodeWorldMatrix, Node` |

**Exports:**
- Classes: `BoxGuide`

---

### `packages/fourjs/src/webxr.ts` - Presents a scene on a session obtained from navigator.xr.requestSession().

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Camera, resolveWorldTransforms, Node` |
| `@fourjs/render-webgl` | `WebglRenderer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-composition.js` | `trackWebXRShapes, WebXRLayerRequest, WebXRMediaBinding, WebXRCompositionLayer` | Import |
| `./webxr-layers.js` | `createProjectionTarget, WebXRProjectionOptions, WebXRProjectionSubImage, WebXRProjectionLayer` | Import |
| `./webxr-depth.js` | `webXRDepthReader, WebXRViewport` | Import |
| `./webxr-anchors.js` | `trackWebXRAnchors, WebXRAnchor, WebXRAnchorOptions` | Import |
| `./webxr-hits.js` | `trackWebXRHits, WebXRHitTestOptions, WebXRHitTest` | Import |
| `./webxr-input.js` | `trackWebXRInputs, WebXRControllerEvent, WebXRController` | Import |
| `./webxr-types.js` | `WebXRDepthBinding, WebXRFrame, WebXRSession, WebXRLayer, WebXRInputSource` | Import (type-only) |
| `./webxr-types.js` | `WebXRFrame, WebXRSession, WebXRLayer, WebXRView, WebXRTransform, WebXRInputSource` | Re-export (type-only) |

**Exports:**
- Interfaces: `WebXRPresentationOptions`, `WebXRPresentation`
- Functions: `startWebXRPresentation`
- Re-exports: `WebXRFrame`, `WebXRSession`, `WebXRLayer`, `WebXRView`, `WebXRTransform`, `WebXRInputSource`

---

### `packages/fourjs/src/tile-normal-kernel.ts` - tile-normal-kernel module

**Exports:**
- Interfaces: `TileNormalRequest`
- Functions: `tileNormals`

---

### `packages/fourjs/src/three-shape.ts` - three-shape module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `projectedExtrusionGeometry, triangulatePolygon, Point2D` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-tube.js` | `curvePath` | Import |
| `./three-primitive-surface.js` | `RecordData, reserve, scalar, segments, Surface, turn` | Import |

**Exports:**
- Functions: `decodeThreeShapeGeometry`

---

### `packages/fourjs/src/arcball-controls.ts` - arcball-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `pick, Pickable, PickHit` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `OrthographicCamera, TrackballRig, worldToLocal, PerspectiveCamera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./map-controls.js` | `MapControlSurface` | Import (type-only) |

**Exports:**
- Classes: `ArcballControls`
- Interfaces: `ArcballClock`, `ArcballClipboard`

---

### `packages/fourjs/src/inspector-grade-project.ts` - inspector-grade-project module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `parseCubeLut` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-grade-curves.js` | `copyGradeCurves` | Import |
| `./inspector-grade-presets.js` | `presetStages` | Import |
| `./inspector-grade-stages.js` | `InspectorGradeStage` | Import (type-only) |

**Exports:**
- Types: `InspectorToneMapping`
- Functions: `writeGradeProject`, `readGradeProject`
- Constants: `toneChoices`

---

### `packages/fourjs/src/lwo.ts` - lwo module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `DEFAULT_MAXIMUM_BYTES, createLwoLoader, resolveAssetUri, AssetLoader, AssetLoadContext, DecodedTexels, LwoAsset, LwoLoaderOptions` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/render` | `Mesh, Texture` |
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./lwo-material.js` | `lwoMaterialFactory, LwoMaterialOptions` | Import |

**Exports:**
- Interfaces: `LwoInstance`, `NativeLwoLoaderOptions`
- Functions: `instantiateLwo`, `createNativeLwoLoader`

---

### `packages/fourjs/src/md2-character-loader.ts` - md2-character-loader module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `createMd2Loader, createTextureLoader, AssetLoader, AssetLoadOptions, AssetManager, TextureLoaderOptions` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./md2-character.js` | `Md2CharacterParts` | Import (type-only) |

**Exports:**
- Functions: `loadMd2CharacterParts`

---

### `packages/fourjs/src/instanced-curve-flow.ts` - instanced-curve-flow module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `encodeFloat16` |
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |
| `@fourjs/materials` | `NodeMaterialBuilder, NodeMaterial, ShaderExpression` |
| `@fourjs/math` | `Rectangle2, Vector3` |
| `@fourjs/motion` | `computePathFrames, ArcLengthPath` |
| `@fourjs/render` | `Mesh, Texture` |

**Exports:**
- Classes: `InstancedCurveFlow`
- Interfaces: `InstancedCurveFlowOptions`

---

### `packages/fourjs/src/sculpt-pick.ts` - sculpt-pick module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Ray, Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Exports:**
- Functions: `localSculptRay`, `sculptFrameNormals`, `pickSculptFace`, `sculptHitNormal`

---

### `packages/fourjs/src/gltf.ts` - §78 glTF assembly — `instantiateGltf` (A-19's closing packet, 2026-08-29).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `GltfAsset, GltfCameraRecord, GltfChannelRecord, GltfMaterialRecord` |
| `@fourjs/animation` | `AnimationClip, AnimationTrack, numberAdapter, quaternionAdapter, vector3Adapter, AnimationTrackLike, ValueAdapter` |
| `@fourjs/core` | `FourError, JsonValue` |
| `@fourjs/geometry` | `BufferAttribute, BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, StandardTextureSlot, TextureUvTransform` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/render` | `GaussianSplatMesh, Mesh, Texture` |
| `@fourjs/scene` | `Bone, Group, MorphWeights, Skeleton, PerspectiveCamera, OrthographicCamera, Camera, DirectionalLight, PointLight, SpotLight, Node` |

**Exports:**
- Interfaces: `GltfInstance`
- Functions: `instantiateGltf`

---

### `packages/fourjs/src/arrow-guide.ts` - arrow-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, coneGeometry, Point3D` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Classes: `ArrowGuide`
- Interfaces: `ArrowGuideOptions`

---

### `packages/fourjs/src/voxel-scene.ts` - voxel-scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `geometryPrimitiveRange, BufferGeometry` |
| `@fourjs/materials` | `LitMaterial, StandardMaterial, UnlitMaterial, MaterialTexture, MaterialTextureWrap` |
| `@fourjs/math` | `Box3, srgbToLinear, Vector3` |
| `@fourjs/render` | `BatchedMesh, Renderable` |
| `@fourjs/scene` | `DEFAULT_LAYER_MASK, resolveWorldTransform, Node` |

**Exports:**
- Interfaces: `VoxelSceneOptions`, `VoxelSceneTriangle`
- Functions: `visitVoxelMeshes`, `voxelMaterial`, `collectVoxelSceneTriangles`, `voxelTriangleBounds`

---

### `packages/fourjs/src/scene-node-copy.ts` - scene-node-copy module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3` |
| `@fourjs/materials` | `Material` |
| `@fourjs/scene` | `Bone, Camera, DirectionalLight, SunLight, Group, Gyroscope, HemisphereLight, LightProbe, LOD, Node, OrthographicCamera, PerspectiveCamera, PointLight, PunctualLight, RectAreaLight, Scene, SpotLight, setNodeWorldMatrix` |
| `@fourjs/render` | `Mesh, Renderable, getCubeBackgroundSettings, getEnvironmentIntensity, getEnvironmentLight, getSceneBackgroundColor, getSceneBackgroundDefaults, setSceneBackgroundDefaults, getSceneFog, getSceneTextureBackground, setCubeBackground, setEnvironmentLight, setSceneBackgroundColor, setSceneFog, setSceneTextureBackground` |
| `@fourjs/serialization` | `ComponentSerializerRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./scene-serializers.js` | `registerSceneNodeTypes` | Import |

**Exports:**
- Interfaces: `SceneNodeCopyOptions`
- Functions: `cloneSceneNode`, `copySceneNode`

---

### `packages/fourjs/src/webxr-hits.ts` - webxr-hits module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-types.js` | `WebXRFrame, WebXRSession, WebXRHitSource, WebXRHitResult, WebXRHitRayOptions, WebXRInputSource` | Import (type-only) |

**Exports:**
- Interfaces: `WebXREnvironmentHit`, `WebXRHitTest`
- Types: `WebXRHitTestOptions`
- Functions: `trackWebXRHits`

---

### `packages/fourjs/src/render.ts` - render module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/render`

---

### `packages/fourjs/src/animation-path-guide.ts` - animation-path-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationClip` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `PointMaterial, UnlitMaterial` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/render` | `Mesh, PointCloud` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Interfaces: `AnimationPathGuideOptions`
- Functions: `createAnimationPathGuide`

---

### `packages/fourjs/src/resize-rgba8.ts` - resize-rgba8 module

**Exports:**
- Functions: `resizeRgba8`

---

### `packages/fourjs/src/tds-images.ts` - tds-images module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `AssetManager, createTdsLoader, createTextureLoader, resolveAssetUri, AbortSignalLike, AssetLoader, TextureLoaderOptions` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./tds.js` | `instantiateTds, TdsInstance` | Import |

**Exports:**
- Interfaces: `TdsSceneLoaderOptions`
- Functions: `createTdsSceneLoader`

---

### `packages/fourjs/src/voxel-direct-light.ts` - voxel-direct-light module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/render` | `VoxelConeTracer, VoxelIrradianceVolume, VoxelMipLevel, VoxelShadowVisibility` |
| `@fourjs/scene` | `DirectionalLight, PointLight, SpotLight, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./voxel-scene.js` | `VoxelSceneTriangle` | Import (type-only) |

**Exports:**
- Functions: `voxelEmitters`, `injectVoxelLight`

---

### `packages/fourjs/src/tile-creased-normals.ts` - tile-creased-normals module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `WorkerPool, PoolWorker` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./tile-normal-kernel.js` | `tileNormals, TileNormalRequest` | Import |

**Exports:**
- Classes: `TileCreasedNormalsPlugin`

---

### `packages/fourjs/src/city-furniture.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-part.js` | `cityPrimitive, part, mergeCityParts` | Import |

**Exports:**
- Functions: `streetlightGeometry`, `trafficlightGeometry`, `trashcanGeometry`, `benchGeometry`, `hydrantGeometry`

---

### `packages/fourjs/src/frame-timer.ts` - frame-timer module

**Exports:**
- Classes: `FrameTimer`

---

### `packages/fourjs/src/morph-playback.ts` - morph-playback module

**Exports:**
- Classes: `MorphBlendPlayback`
- Functions: `morphActions`, `advanceMorphActions`

---

### `packages/fourjs/src/voxel-solid.ts` - voxel-solid module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `Vector3, Matrix4` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./voxel-scene.js` | `visitVoxelMeshes, voxelMaterial, VoxelSceneOptions` | Import |

**Exports:**
- Functions: `voxelSolidInterior`

---

### `packages/fourjs/src/inspector-memory.ts` - Reads live allocation counters and refreshes the table and graph.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `InspectorBackendMemory, InspectorBackendMemoryDescription, summarizeBackendMemory` |
| `@fourjs/geometry` | `geometryMemoryBytes, liveGeometryCount` |
| `@fourjs/materials` | `liveMaterialCount` |
| `@fourjs/render` | `Renderer, RendererResourceAllocations, liveTextureCount, liveRenderTargetCount, renderTargetMemoryBytes, textureMemoryBytes` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-history.js` | `InspectorHistory` | Import |
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Classes: `MemoryInspector`
- Interfaces: `InspectorMemorySample`

---

### `packages/fourjs/src/inspector-grade-export.ts` - inspector-grade-export module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Functions: `gradeCube`, `gradePng`, `saveGradeFile`

---

### `packages/fourjs/src/live-resource-counts.ts` - Aggregates §83 live-resource counts for `auditResourceLeaks`.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `LiveResourceCounts` |
| `@fourjs/geometry` | `geometryMemoryBytes, liveGeometryCount` |
| `@fourjs/materials` | `liveMaterialCount` |
| `@fourjs/physics` | `liveSolverBodyCount, liveSolverColliderCount, liveSolverHandleCount, liveSolverJointCount` |
| `@fourjs/render` | `liveRenderTargetCount, liveTextureCount, textureMemoryBytes` |

**Exports:**
- Functions: `readLiveResourceCounts`

---

### `packages/fourjs/src/materialx-gradient.ts` - Neighboring texels frequently sample the same lattice cell. Each entry

**Exports:**
- Functions: `materialXGradientNoise`

---

### `packages/fourjs/src/voxel-directional.ts` - voxel-directional module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/render` | `VoxelMipLevel` |

**Exports:**
- Functions: `directionalVoxelMips`

---

### `packages/fourjs/src/application.ts` - The `Application` composition root (§45, plan D4).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, EventEmitter, FourError, bindCapability, devWarnOnce, installPlugins, FourPlugin, PluginCapabilityBinding, PluginContext` |
| `@fourjs/diagnostics` | `auditFrameAllocations, createFrameStats, monotonicNowSeconds, recordRenderStatistics, recordResourceMemory, recordSolverStatistics, resetFrameStats, solverStatistics, FrameStats, SolverStatistics` |
| `@fourjs/geometry` | `geometryMemoryBytes` |
| `@fourjs/motion` | `DEFAULT_FIXED_DELTA_TIME, DEFAULT_MAXIMUM_SUB_STEPS, PRIORITY_PHYSICS_SOLVE, Scheduler, SystemRegistry, Detach, ReadonlyTimeState, SimulationSystem` |
| `@fourjs/math` | `constructionCount, DepthRange` |
| `@fourjs/assets` | `AssetManager` |
| `@fourjs/physics` | `PhysicsWorld` |
| `@fourjs/scene` | `PerspectiveCamera, PoseBuffer, Scene, createSnapshotSystem, resolveWorldTransforms, Camera, SurfaceSizedCamera, Viewport, WorldTransformStats` |
| `@fourjs/render` | `RenderStatistics, Renderer, RendererOptions, RendererCapabilityDeclaration, RendererCapabilityShortfall, RendererFallbackReport, RendererRegistry, RendererSelection` |
| `@fourjs/render` | `resolveRenderer, textureMemoryBytes, withShaderFrame` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./plugins.js` | `RENDERER_REGISTRY, SIMULATION_SYSTEMS` | Import |

**Exports:**
- Classes: `Application`
- Interfaces: `ApplicationEventMap`, `PhysicsWorldContext`, `ApplicationOptions`
- Types: `PhysicsWorldFactory`, `SurfaceResize`, `SurfaceObserver`

---

### `packages/fourjs/src/trackball-controls.ts` - trackball-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector2, Vector3` |
| `@fourjs/scene` | `OrthographicCamera, PerspectiveCamera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./map-controls.js` | `MapControlSurface` | Import (type-only) |

**Exports:**
- Classes: `TrackballControls`

---

### `packages/fourjs/src/visibility-standard.ts` - visibility-standard module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-webgpu` | `HEMISPHERE_IRRADIANCE_WGSL, LIGHT_UNIFORM_WGSL, PUNCTUAL_LIGHT_WGSL, STANDARD_DIRECT_LOBE_WGSL` |
| `@fourjs/materials` | `StandardMaterial` |

**Exports:**
- Functions: `writeVisibilityStandard`
- Constants: `standardVisibilityShade`

---

### `packages/fourjs/src/city-scene.ts` - city-scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `generateCity, CityOptions, BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, Material` |
| `@fourjs/math` | `Matrix4, srgbToLinear` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-car-surface.js` | `createCityCarSurface` | Import |
| `./city-car.js` | `carGeometry, carInstances` | Import |
| `./city-furniture.js` | `streetlightGeometry, trafficlightGeometry, hydrantGeometry, benchGeometry, trashcanGeometry` | Import |
| `./city-pedestrian.js` | `pedestrianGeometry, pedestrianInstances` | Import |
| `./city-sidewalk.js` | `sidewalkGeometry` | Import |
| `./city-street-tree.js` | `streetTreeGeometry` | Import |
| `./city-person-surface.js` | `mapPersonGeometry, cityPersonMaterial` | Import |
| `./city-prop-surface.js` | `cityPropSurface` | Import |
| `./city-paving.js` | `createCityPaving, mapCityPaving` | Import |
| `./skyscraper.js` | `createSkyscraper` | Import |

**Exports:**
- Types: `CitySurface`
- Functions: `createCity`

---

### `packages/fourjs/src/spot-light-helper.ts` - spot-light-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3, ColorRGB` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `SpotLight, setNodeWorldMatrix` |

**Exports:**
- Classes: `SpotLightHelper`

---

### `packages/fourjs/src/physics-box2d.ts` - physics-box2d module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics-box2d` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/physics-box2d`

---

### `packages/fourjs/src/city-paving.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-gradient.js` | `materialXGradientNoise` | Import |

**Exports:**
- Functions: `mapCityPaving`, `createCityPaving`

---

### `packages/fourjs/src/usd-time.ts` - usd-time module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdPrim, UsdValue` |
| `@fourjs/math` | `Matrix4, Quaternion` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-geometry.js` | `usdNumbers` | Import |

**Exports:**
- Interfaces: `UsdTimeline`
- Functions: `usdTransform`, `usdSamples`

---

### `packages/fourjs/src/plane-guide.ts` - plane-guide module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3, Plane` |
| `@fourjs/render` | `Mesh` |

**Exports:**
- Classes: `PlaneGuide`

---

### `packages/fourjs/src/instance-mesh-group.ts` - Expand active column-major instance matrices into individually editable meshes sharing geometry and materials.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `Material` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group, resolveWorldTransforms` |

**Exports:**
- Functions: `createMeshesFromInstances`

---

### `packages/fourjs/src/inspector-grade-wheel.ts` - inspector-grade-wheel module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Functions: `mountGradeWheel`

---

### `packages/fourjs/src/city-street-tree.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/geometry` | `mergeVertices` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-part.js` | `CityPart, cityPrimitive, part, mergeCityParts` | Import |
| `./three-primitive.js` | `parseObjectGeometry` | Import |

**Exports:**
- Functions: `streetTreeGeometry`

---

### `packages/fourjs/src/reduce-scene-vertices.ts` - Folds over the world-space vertices of visible geometry in a scene subtree.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh, Renderable` |
| `@fourjs/scene` | `resolveWorldTransforms, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./posed-positions.js` | `posedPositions` | Import |

**Exports:**
- Functions: `reduceSceneVertices`

---

### `packages/fourjs/src/three-shadow-node-material.ts` - three-shadow-node-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `ShadowMaterial` |

**Exports:**
- Classes: `ThreeShadowNodeMaterial`

---

### `packages/fourjs/src/visibility-shader.ts` - Solve homogeneous screen coordinates directly, including triangles clipped at the near plane.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-webgpu` | `STANDARD_SURFACE_TANGENT_WGSL, MAPPED_NORMAL_WGSL` |

**Exports:**
- Functions: `visibilityIdShader`, `visibilityResolveShader`
- Constants: `visibilityGeometryShader`

---

### `packages/fourjs/src/svg-solid-paint.ts` - svg-solid-paint module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `SvgDocumentPath` |
| `@fourjs/math` | `parseColorRGB, srgbToLinearRGB` |
| `@fourjs/materials` | `UnlitMaterial` |

**Exports:**
- Functions: `createSvgSolidPaintMaterial`

---

### `packages/fourjs/src/three-morph-weights.ts` - three-morph-weights module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/scene` | `MorphWeights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-object-data.js` | `doc, records` | Import |

**Exports:**
- Functions: `readThreeGeometryMorphNames`, `writeThreeGeometryMorphs`, `readThreeMorphWeights`, `writeThreeMorphIndices`
- Constants: `importedMorphIndices`

---

### `packages/fourjs/src/three-line-dashes.ts` - three-line-dashes module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |

**Exports:**
- Functions: `threeLineDashes`

---

### `packages/fourjs/src/cascade-shadow-helper.ts` - Four corners in counterclockwise order, then the corresponding four on the other face.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/render` | `MAX_SHADOW_CASCADES, Mesh, SceneLights, ShadowFitCamera` |
| `@fourjs/scene` | `Group, resolveWorldTransform` |

**Exports:**
- Classes: `CascadeShadowHelper`

---

### `packages/fourjs/src/sdf-text-material.ts` - Which atlas channels carry the signed distance: `"alpha"` reads the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterial, NodeMaterialBuilder, ColorRGBA, MaterialOptions, MaterialTexture` |

**Exports:**
- Classes: `SdfTextMaterial`
- Interfaces: `SdfTextMaterialOptions`

---

### `packages/fourjs/src/collada-optics.ts` - collada-optics module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `ColladaCamera, ColladaLight` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/scene` | `DirectionalLight, LightProbe, OrthographicCamera, PerspectiveCamera, PointLight, SpotLight` |

**Exports:**
- Functions: `colladaCamera`, `colladaLight`

---

### `packages/fourjs/src/usd-geometry.ts` - usd-geometry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdPrim, UsdValue` |
| `@fourjs/geometry` | `BufferGeometry, triangulatePolygon` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-primitives.js` | `usdPrimitive` | Import |

**Exports:**
- Functions: `usdStream`, `usdNumbers`, `usdUvPrimvars`

---

### `packages/fourjs/src/vrml.ts` - vrml module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `VrmlAsset, VrmlCamera, VrmlBackgroundLayer, VrmlPixelImage, VrmlAppearance, VrmlSceneNode, VrmlTransform, VrmlGeometry, VrmlPrimitive` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, MaterialTexture` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/render` | `Mesh, Texture` |
| `@fourjs/scene` | `Group, PerspectiveCamera, OrthographicCamera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./vrml-background.js` | `vrmlBackgroundMesh` | Import |
| `./vrml-primitive.js` | `primitiveMesh` | Import |

**Exports:**
- Interfaces: `VrmlInstance`
- Functions: `instantiateVrml`

---

### `packages/fourjs/src/three-environment.ts` - three-environment module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `DEFAULT_MAXIMUM_BYTES, equirectangularToCube` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/render` | `Texture, createRadianceCube, decodeFloat16, float16Words, setCubeBackground, setSceneBackgroundColor, setSceneBackgroundDefaults, setSceneTextureBackground, setEnvironmentLight` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-color.js` | `readThreeColor` | Import |
| `./three-euler.js` | `parseThreeEuler` | Import |
| `./three-texture.js` | `ThreeTextureResources` | Import (type-only) |

**Exports:**
- Functions: `bindThreeEnvironment`

---

### `packages/fourjs/src/editor-tools.ts` - The §81 editor-tool registry — a named map of tool factories the **host**

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Classes: `EditorToolRegistry`
- Types: `EditorToolFactory`

---

### `packages/fourjs/src/three-light-writer.ts` - Rejects a light scalar that Object JSON cannot hold.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `DirectionalLight, HemisphereLight, LightProbe, PointLight, RectAreaLight, SpotLight, resolveWorldTransform, Node, LightImageTexture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-camera-writer.js` | `threeCameraLens, threeNodeUp, threeUpDirection` | Import |
| `./three-color.js` | `writeThreeColor` | Import |
| `./three-object-optics.js` | `threeDirectionalLens, threeLightAdapter, threeLightTarget` | Import |

**Exports:**
- Functions: `writeThreeLight`

---

### `packages/fourjs/src/export-mesh-scene.ts` - export-mesh-scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `encodeBase64` |
| `@fourjs/geometry` | `prepareMeshHierarchyGlb, geometryPrimitiveRange, GlbPunctualLight, GlbCamera, GlbMeshNode, GlbSurface, GlbSkin` |
| `@fourjs/materials` | `StandardMaterial, UnlitMaterial, MaterialTexture, Material` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Camera, MorphWeights, DirectionalLight, PointLight, SpotLight, OrthographicCamera, PerspectiveCamera, Node, Skeleton` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-transform-clips.js` | `exportTransformClips, MeshSceneClip` | Import |
| `./glb-material-textures.js` | `materialTextureWriter` | Import |
| `./export-texture-pixels.js` | `textureConversions, DecompressTexture, DeferTexturePixels` | Import |

**Exports:**
- Interfaces: `MeshSceneGlbOptions`, `MeshSceneGlbAsyncOptions`
- Functions: `exportMeshSceneGlb`, `exportMeshSceneGlbAsync`, `exportMeshSceneGltf`, `exportMeshSceneGltfAsync`

---

### `packages/fourjs/src/physics-physjs.ts` - physics-physjs module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics-physjs` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/physics-physjs`

---

### `packages/fourjs/src/usd.ts` - usd module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdAsset, UsdPrim, UsdValue` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Camera, DirectionalLight, RectAreaLight, PointLight, SpotLight, Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-blend-shapes.js` | `usdImportShapes` | Import |
| `./usd-time.js` | `usdTransform, usdSamples, UsdTimeline` | Import |
| `./usd-skeleton.js` | `usdSkeletons` | Import |
| `./usd-surface.js` | `usdSurface` | Import |
| `./usd-optics.js` | `usdOptics` | Import |
| `./usd-linear-geometry.js` | `usdLinearGeometry` | Import |
| `./usd-geometry.js` | `usdNumbers, usdGeometries` | Import |

**Exports:**
- Interfaces: `UsdInstance`
- Functions: `instantiateUsd`

---

### `packages/fourjs/src/inspector-curve-canvas.ts` - inspector-curve-canvas module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |
| `./inspector-grade-stages.js` | `InspectorCurveChannel, InspectorCurvePoint` | Import (type-only) |

**Exports:**
- Functions: `mountCurveCanvas`

---

### `packages/fourjs/src/collada.ts` - collada module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `sampleColladaMorph, sampleColladaSkinGeometry, ColladaMorph` |
| `@fourjs/assets` | `ColladaScene, ColladaSceneNode, ColladaMaterial, ColladaMeshDraw, ColladaTextureBinding` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, MaterialTexture` |
| `@fourjs/math` | `Matrix4, Vector3, srgbToLinear` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group, OrthographicCamera, PerspectiveCamera, DirectionalLight, LightProbe, PointLight, SpotLight` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./collada-joints.js` | `bindColladaJoints, ColladaJointControl` | Import |
| `./collada-optics.js` | `colladaCamera, colladaLight` | Import |

**Exports:**
- Interfaces: `ColladaMorphInstance`, `ColladaInstance`
- Types: `ColladaTextures`
- Functions: `instantiateCollada`

---

### `packages/fourjs/src/html-mesh-dom.ts` - html-mesh-dom module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `parseColorRGB, srgbToLinearRGB` |

**Exports:**
- Interfaces: `HtmlMeshElement`, `HtmlNode`, `HtmlDocument`
- Functions: `paintHtml`, `dispatchHtml`

---

### `packages/fourjs/src/three-object-data.ts` - three-object-data module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `ThreeAnimationClip` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Types: `Doc`
- Functions: `doc`, `records`, `id`, `unique`, `byId`, `finite`, `vector`
- Constants: `importedNodeAnimations`

---

### `packages/fourjs/src/html-mesh.ts` - html-mesh module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `planeGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/render` | `CanvasTexture, Mesh` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./html-mesh-dom.js` | `dispatchHtml, paintHtml, HtmlMeshElement, HtmlNode, HtmlDocument` | Import |

**Exports:**
- Classes: `HTMLMesh`

---

### `packages/fourjs/src/city-pedestrian.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3, Matrix4` |
| `@fourjs/geometry` | `loftGeometry, mergeVertices, LoftOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-part.js` | `CityPart, cityPrimitive, mergeCityParts, part` | Import |
| `./three-primitive.js` | `parseObjectGeometry` | Import |

**Exports:**
- Functions: `pedestrianGeometry`, `pedestrianInstances`

---

### `packages/fourjs/src/skyscraper-weather.ts` - skyscraper-weather module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Matrix3, Vector3, Matrix4` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./materialx-gradient.js` | `materialXGradientNoise` | Import |
| `./skyscraper-palette.js` | `hash, linearSwatchFromHex` | Import |

**Exports:**
- Classes: `SkyscraperWeather`

---

### `packages/fourjs/src/three-cube-faces.ts` - three-cube-faces module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `encodeFloat16, TextureSource` |

**Exports:**
- Interfaces: `ThreeCubeFace`
- Functions: `packThreeCubeFaces`

---

### `packages/fourjs/src/ascii-effect.ts` - CSS pixel adjustments for the five integer scales of each r187 text-density preset.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `linearToSrgb` |
| `@fourjs/render` | `Renderer, RenderTarget` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./render-target-export.js` | `readTarget` | Import |

**Exports:**
- Interfaces: `AsciiEffectOptions`
- Functions: `renderTargetToAscii`

---

### `packages/fourjs/src/lwo-material.ts` - lwo-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `DEFAULT_MAXIMUM_BYTES, DecodedTexels, LwoImageMap, LwoSurface` |
| `@fourjs/materials` | `StandardMaterial, StandardMaterialOptions, StandardTextureSlot, TextureUvTransform` |
| `@fourjs/render` | `Texture, TextureWrap` |

**Exports:**
- Interfaces: `LwoMaterialOptions`
- Functions: `lwoMaterialFactory`

---

### `packages/fourjs/src/three-sprite-material.ts` - three-sprite-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `SpriteMaterial, SpriteMaterialOptions` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/render` | `Texture` |

**Exports:**
- Classes: `ThreeSpriteMaterial`

---

### `packages/fourjs/src/texture-transform-export.ts` - texture-transform-export module

**Exports:**
- Functions: `decomposeTextureAxes`

---

### `packages/fourjs/src/render-webgpu.ts` - render-webgpu module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-webgpu` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/render-webgpu`

---

### `packages/fourjs/src/render-canvas.ts` - render-canvas module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render-canvas` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/render-canvas`

---

### `packages/fourjs/src/export-draw-groups.ts` - export-draw-groups module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, GeometryGroup` |

**Exports:**
- Functions: `exportDrawGroups`

---

### `packages/fourjs/src/three-texture-sampling.ts` - three-texture-sampling module

**Exports:**
- Constants: `wraps`, `filters`

---

### `packages/fourjs/src/interaction-manager.ts` - interaction-manager module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `HTMLTexture, Mesh` |
| `@fourjs/scene` | `copyCameraProjection, resolveWorldTransform, Camera` |

**Exports:**
- Classes: `InteractionManager`

---

### `packages/fourjs/src/diagnostics.ts` - diagnostics module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `*` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-console.js` | `ConsoleInspector, InspectorLogLevel` | Re-export |
| `./inspector-parameters.js` | `ParameterInspector, ParameterElement, InspectorControl, InspectorRange` | Re-export |
| `./inspector-textures.js` | `TextureInspector, TexturePreviewRenderer, TextureInspectorViewport, TextureInspectorMode` | Re-export |
| `./inspector-timeline.js` | `FrameTimelineInspector, groupTimelineCalls, TimelineGroup, TimelineFrame, TimelineCall` | Re-export |
| `./inspector-settings.js` | `InspectorSettings, InspectorStorage` | Re-export |
| `./graphics-availability-message.js` | `createGraphicsAvailabilityMessage` | Re-export |
| `./inspector-memory.js` | `MemoryInspector, InspectorMemorySample` | Re-export |
| `./inspector-performance.js` | `PerformanceInspector, InspectorTimingPass` | Re-export |
| `./inspector-shader-graph.js` | `ShaderGraphInspector, InspectorUniformBinding` | Re-export |
| `./inspector-color-grade.js` | `ColorGradingInspector, InspectorGradeOperation, InspectorGradeStage` | Re-export |
| `./inspector-grade-presets.js` | `INSPECTOR_GRADE_PRESETS, InspectorGradePreset` | Re-export |
| `./inspector-graph-picker.js` | `ShaderGraphScenePicker, GraphPickingSurface` | Re-export (type-only) |
| `./inspector-grade-curves.js` | `InspectorCurveChannel, InspectorCurvePoint, InspectorGradeCurves` | Re-export (type-only) |

**Exports:**
- Re-exports: `* from @fourjs/diagnostics`, `ConsoleInspector`, `InspectorLogLevel`, `ParameterInspector`, `ParameterElement`, `InspectorControl`, `InspectorRange`, `TextureInspector`, `TexturePreviewRenderer`, `TextureInspectorViewport`, `TextureInspectorMode`, `FrameTimelineInspector`, `groupTimelineCalls`, `TimelineGroup`, `TimelineFrame`, `TimelineCall`, `InspectorSettings`, `InspectorStorage`, `createGraphicsAvailabilityMessage`, `MemoryInspector`, `InspectorMemorySample`, `PerformanceInspector`, `InspectorTimingPass`, `ShaderGraphInspector`, `InspectorUniformBinding`, `ColorGradingInspector`, `InspectorGradeOperation`, `InspectorGradeStage`, `INSPECTOR_GRADE_PRESETS`, `InspectorGradePreset`, `ShaderGraphScenePicker`, `GraphPickingSurface`, `InspectorCurveChannel`, `InspectorCurvePoint`, `InspectorGradeCurves`

---

### `packages/fourjs/src/light-probe-grid-helper.ts` - light-probe-grid-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, SphericalHarmonics3, Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, LightProbeGrid` |

**Exports:**
- Classes: `LightProbeGridHelper`

---

### `packages/fourjs/src/three-primitive.ts` - three-primitive module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `polyhedronGeometry, tetrahedronGeometry, octahedronGeometry, dodecahedronGeometry, icosahedronGeometry, torusKnotGeometry, BufferGeometry, parseThreeBufferGeometry, ringGeometry, ThreeGeometryAsset` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-primitive-surface.js` | `RecordData, scalar, segments, reserve, Surface, turn` | Import |
| `./three-shape.js` | `decodeThreeShapeGeometry` | Import |
| `./three-tube.js` | `tube` | Import |

**Exports:**
- Types: `ThreeGeometryReader`
- Functions: `parseObjectGeometry`

---

### `packages/fourjs/src/static-triangle-index-helper.ts` - Corner indices encode maximum X, Y, Z in bits 0, 1, 2. The lines wind

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/input` | `StaticTriangleIndex` |
| `@fourjs/materials` | `UnlitMaterial, UnlitMaterialOptions` |
| `@fourjs/render` | `Mesh` |

**Exports:**
- Classes: `StaticTriangleIndexHelper`

---

### `packages/fourjs/src/debug-environment.ts` - debug-environment module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `boxGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `PointLight, Scene` |

**Exports:**
- Classes: `DebugEnvironment`

---

### `packages/fourjs/src/webxr-input.ts` - webxr-input module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `pickFromNode, Pickable, PickHit` |
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-types.js` | `WebXRFrame, WebXRSession, WebXRTransform, WebXRInputSource` | Import (type-only) |

**Exports:**
- Classes: `WebXRHandJoint`, `WebXRHand`, `WebXRController`
- Types: `WebXRAction`, `WebXRControllerEvent`
- Functions: `trackWebXRInputs`

---

### `packages/fourjs/src/usdz-skeleton.ts` - usdz-skeleton module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationTrackLike` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/scene` | `Node, Skeleton` |
| `@fourjs/geometry` | `BufferGeometry` |

**Exports:**
- Functions: `writeUsdRig`, `usdSkinBindings`

---

### `packages/fourjs/src/usd-surface.ts` - usd-surface module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `UsdAsset, UsdPrim, UsdValue` |
| `@fourjs/materials` | `StandardMaterialOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-geometry.js` | `usdNumbers` | Import |

**Exports:**
- Functions: `usdSurface`

---

### `packages/fourjs/src/webxr-depth.ts` - webxr-depth module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/scene` | `Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./webxr-types.js` | `WebXRFrame, WebXRView, WebXRSession` | Import (type-only) |
| `./webxr-types.js` | `WebXRDepthFormat, WebXRDepthBinding, WebXRRuntimeCpuDepth, WebXRRuntimeGpuDepth` | Import (type-only) |

**Exports:**
- Interfaces: `WebXRViewport`
- Types: `WebXRDepth`
- Functions: `webXRDepthReader`

---

### `packages/fourjs/src/stl-scene.ts` - stl-scene module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `exportAsciiStl, exportBinaryStl, StlMesh` |
| `@fourjs/render` | `Mesh, Renderable` |
| `@fourjs/materials` | `Material` |
| `@fourjs/scene` | `resolveWorldTransforms, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-draw-groups.js` | `exportDrawGroups` | Import |
| `./posed-positions.js` | `posedPositions` | Import |

**Exports:**
- Functions: `exportMeshSceneStl`, `exportMeshSceneStl`, `exportMeshSceneStl`, `exportMeshSceneStl`

---

### `packages/fourjs/src/city-sidewalk.ts` - city-sidewalk module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `extrudeGeometry, Point2D` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-part.js` | `CityPart` | Import |

**Exports:**
- Functions: `sidewalkGeometry`

---

### `packages/fourjs/src/render-target-export.ts` - render-target-export module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `exportKtx2, exportExr, ExrExportOptions` |
| `@fourjs/core` | `encodeFloat16` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/render` | `Renderer, RenderTarget` |

**Exports:**
- Functions: `readTarget`, `exportRenderTargetKtx2`, `exportRenderTargetExr`

---

### `packages/fourjs/src/core.ts` - core module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/core`

---

### `packages/fourjs/src/obj-import.ts` - obj-import module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `ObjAsset, ObjRange, MtlMaterial, MtlTexture` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, StandardMaterialOptions, MaterialTexture, TextureUvTransform` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Types: `ObjTextureResolver`
- Functions: `instantiateObj`

---

### `packages/fourjs/src/physics.ts` - physics module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/physics`

---

### `packages/fourjs/src/assets.ts` - assets module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/assets`

---

### `packages/fourjs/src/three-mf.ts` - three-mf module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `ThreeMfAsset, ThreeMfRange, ThreeMfTexture` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial, MaterialTexture` |
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-mf-lattice.js` | `latticeGeometry` | Import |

**Exports:**
- Interfaces: `ThreeMfInstance`
- Functions: `instantiateThreeMf`

---

### `packages/fourjs/src/inspector-performance.ts` - inspector-performance module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/diagnostics` | `FrameStats` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |
| `./inspector-history.js` | `InspectorHistory` | Import |

**Exports:**
- Classes: `PerformanceInspector`
- Interfaces: `InspectorTimingPass`

---

### `packages/fourjs/src/usdz-package.ts` - usdz-package module

**Exports:**
- Interfaces: `UsdzEntry`
- Functions: `packageUsdz`

---

### `packages/fourjs/src/inspector-expression.ts` - inspector-expression module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `forEachShaderNodeReference, isShaderIntegerType, SHADER_VALUE_COMPONENTS, NodeMaterialBuilder, NodeMaterial, ShaderExpression` |

**Exports:**
- Functions: `createInspectorExpression`

---

### `packages/fourjs/src/morph-clip-playback.ts` - morph-clip-playback module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationMixer, AnimationClip` |

**Exports:**
- Classes: `MorphClipPlayback`

---

### `packages/fourjs/src/geometry.ts` - geometry module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `*` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-furniture.js` | `streetlightGeometry, trafficlightGeometry, trashcanGeometry, benchGeometry, hydrantGeometry` | Re-export |
| `./city-street-tree.js` | `streetTreeGeometry` | Re-export |
| `./city-sidewalk.js` | `sidewalkGeometry` | Re-export |
| `./city-pedestrian.js` | `pedestrianGeometry, pedestrianInstances` | Re-export |
| `./city-car.js` | `carGeometry, carInstances` | Re-export |

**Exports:**
- Re-exports: `* from @fourjs/geometry`, `streetlightGeometry`, `trafficlightGeometry`, `trashcanGeometry`, `benchGeometry`, `hydrantGeometry`, `streetTreeGeometry`, `sidewalkGeometry`, `pedestrianGeometry`, `pedestrianInstances`, `carGeometry`, `carInstances`

---

### `packages/fourjs/src/vrml-background.ts` - vrml-background module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `VrmlBackgroundLayer` |
| `@fourjs/geometry` | `spherePatchGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `srgbToLinear` |

**Exports:**
- Functions: `vrmlBackgroundMesh`

---

### `packages/fourjs/src/compute-pass.ts` - §82's `Four.ComputePass` — the named-map sugar over `@fourjs/render`'s

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `ComputePassDescriptor, ComputeWorkgroups` |

**Exports:**
- Classes: `ComputePass`
- Interfaces: `ComputePassOptions`
- Types: `ComputePassBindingEntry`, `ComputePassBindings`

---

### `packages/fourjs/src/three-node-export.ts` - A parsed scene supplies one image index to every material. Share snapshots of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `NodeMaterial, ToonMaterial, Material` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-color.js` | `writeThreeColor` | Import |
| `./three-object-data.js` | `doc, id, Doc` | Import |

**Exports:**
- Functions: `rememberNodeMaterialSource`, `readNodeMaterialSource`

---

### `packages/fourjs/src/md2-character-complex.ts` - md2-character-complex module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./morph-playback.js` | `morphActions, advanceMorphActions` | Import |
| `./md2-character.js` | `Md2Character, Md2CharacterParts` | Import |

**Exports:**
- Classes: `Md2CharacterComplex`
- Interfaces: `Md2Controls`
- Types: `Md2Behaviors`

---

### `packages/fourjs/src/color-environment.ts` - color-environment module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `ColorRGB` |
| `@fourjs/render` | `createRadianceCube, Texture` |

**Exports:**
- Functions: `createColorEnvironment`

---

### `packages/fourjs/src/usd-blend-shapes.ts` - usd-blend-shapes module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/assets` | `UsdAsset, UsdPrim, UsdValue` |
| `@fourjs/geometry` | `MAX_MORPH_TARGETS` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `MorphWeights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd-geometry.js` | `usdNumbers` | Import |
| `./usd-skeleton.js` | `inherited` | Import |
| `./usd-time.js` | `usdSamples` | Import |

**Exports:**
- Functions: `usdImportShapes`

---

### `packages/fourjs/src/selection-box.ts` - selection-box module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/input` | `selectRectangle` |
| `@fourjs/math` | `Matrix4, Vector2, Vector3` |
| `@fourjs/render` | `BatchedMesh, Mesh, PointCloud` |
| `@fourjs/scene` | `PerspectiveCamera, resolveWorldTransform, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-instance-sources.js` | `threeInstanceHosts, threeInstanceSources` | Import |

**Exports:**
- Classes: `SelectionBox`

---

### `packages/fourjs/src/inspector-history.ts` - inspector-history module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-parameters.js` | `ParameterElement` | Import (type-only) |

**Exports:**
- Classes: `InspectorHistory`

---

### `packages/fourjs/src/camera-helper.ts` - Projected points use x, y and a near/far selector; point zero is the eye.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Vector4, srgbToLinear, ColorRGB` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, setNodeWorldMatrix, Camera` |

**Exports:**
- Classes: `CameraHelper`

---

### `packages/fourjs/src/webxr-types.ts` - Type definitions (15 interfaces, 2 type aliases)

**Exports:**
- Interfaces: `WebXRInputSource`, `WebXRView`, `WebXRTransform`, `WebXRFrame`, `WebXRLayer`, `WebXRSession`, `WebXRHitSource`, `WebXRHitResult`, `WebXRHitRayOptions`, `WebXRDepthInformation`, `WebXRRuntimeCpuDepth`, `WebXRRuntimeGpuDepth`, `WebXRDepthBinding`, `WebXRNativeAnchor`, `WebXRProjectionSubImage`
- Types: `WebXRTrackable`, `WebXRDepthFormat`

---

### `packages/fourjs/src/three-batch.ts` - Writes a fourJS batch as an r187 `BatchedMesh` record and its packed geometry.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, mergeGeometries` |
| `@fourjs/math` | `Matrix4, ColorRGBA` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `BatchedMesh, BatchedMeshOptions` |

**Exports:**
- Functions: `importThreeBatch`, `rememberThreeBatch`, `threeBatchExport`

---

### `packages/fourjs/src/fbx.ts` - fbx module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/animation` | `AnimationClip` |
| `@fourjs/assets` | `setFbxMorphWeights, FbxAsset, FbxModel, FbxSkin, FbxTexture, FbxTextureSlot, FbxTransform, FbxMorphChannel` |
| `@fourjs/geometry` | `BufferGeometry, MAX_MORPH_TARGETS` |
| `@fourjs/materials` | `StandardMaterial, StandardMaterialOptions, MaterialTexture` |
| `@fourjs/math` | `srgbToLinear, Matrix4, Vector3` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Bone, Skeleton, resolveWorldTransform, Group, MorphWeights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./fbx-animation.js` | `bindFbxAnimations, FbxAnimationTarget` | Import |
| `./fbx-cpu-morph.js` | `fbxCpuMorph` | Import |

**Exports:**
- Interfaces: `FbxInstance`
- Functions: `instantiateFbx`

---

### `packages/fourjs/src/three-material.ts` - three-material module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `jsonLoader, AssetLoader` |
| `@fourjs/math` | `Matrix3, Matrix4` |
| `@fourjs/materials` | `createClassicLightingMaterial, ClassicLightingOptions, createMatcapMaterial, createNormalMaterial, createDepthMaterial, createDistanceMaterial, DistanceMaterialOptions, NodeMaterial, PointMaterial, StandardMaterial, ToonMaterial, ShadowMaterial, UnlitMaterial, StencilState, customBlending, MaterialOptions, MaterialTexture, StandardMaterialOptions, StandardTextureSlot, TextureUvTransform, StencilOp` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-node-export.js` | `rememberNodeMaterialSource` | Import |
| `./three-toon-node-material.js` | `ThreeToonNodeMaterial` | Import |
| `./three-shadow-node-material.js` | `ThreeShadowNodeMaterial` | Import |
| `./three-euler.js` | `parseThreeEuler` | Import |
| `./three-color.js` | `readThreeColor` | Import |
| `./three-shader-node.js` | `buildThreeNodeMaterial, buildThreeClassicNodeMaterial, buildThreeMatcapNodeMaterial, indexThreeShaderNodes, parseThreeSurfaceConstants, buildThreeNormalNodeMaterial` | Import |
| `./three-sprite-material.js` | `ThreeSpriteMaterial` | Import |

**Exports:**
- Interfaces: `ThreeMaterialImportOptions`, `ThreeMaterialAsset`
- Functions: `parseThreeMaterial`, `createThreeMaterialLoader`

---

### `packages/fourjs/src/material-mesh-groups.ts` - material-mesh-groups module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `geometryPrimitiveRange, splitGeometryByMaterial, BufferGeometry` |
| `@fourjs/materials` | `Material` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `Group` |

**Exports:**
- Functions: `createMeshesFromMaterialGroups`, `createMultiMaterialObject`

---

### `packages/fourjs/src/skyscraper-palette.ts` - skyscraper-palette module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `srgbToLinear, ColorRGB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pcg-hash.js` | `pcgHash` | Import |

**Exports:**
- Functions: `mix`, `times`, `roomRandom`
- Constants: `linearSwatchFromHex`

---

### `packages/fourjs/src/hemisphere-light-helper.ts` - hemisphere-light-helper module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `BufferGeometry, octahedronGeometry` |
| `@fourjs/materials` | `UnlitMaterial` |
| `@fourjs/math` | `Matrix4, Vector3, ColorRGB` |
| `@fourjs/render` | `Mesh` |
| `@fourjs/scene` | `resolveWorldTransform, setNodeWorldMatrix, HemisphereLight` |

**Exports:**
- Classes: `HemisphereLightHelper`

---

### `packages/fourjs/src/usd-textures.ts` - Read source channels at the destination texel center. Filtering sRGB inputs

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `createTextureDecoder, TextureLoaderOptions, TextureAsset, UsdAsset, UsdPrim, UsdValue` |
| `@fourjs/math` | `linearToSrgb, srgbToLinear` |
| `@fourjs/materials` | `StandardMaterial, StandardTextureSlot, TextureUvTransform` |
| `@fourjs/render` | `Texture` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./usd.js` | `instantiateUsd, UsdInstance` | Import |
| `./usd-geometry.js` | `usdNumbers, usdUvPrimvars` | Import |

**Exports:**
- Interfaces: `UsdImageOptions`
- Functions: `instantiateTexturedUsd`

---

### `packages/fourjs/src/pcg-hash.ts` - pcg-hash module

**Exports:**
- Functions: `pcgHash`

---

### `packages/fourjs/src/three-mf-lattice.ts` - three-mf-lattice module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `ThreeMfLattice` |
| `@fourjs/geometry` | `cylinderGeometry, mergeGeometries, spherePatchGeometry, transformGeometry, BufferGeometry` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |

**Exports:**
- Functions: `latticeGeometry`

---

### `packages/fourjs/src/svg-fill-texture.ts` - svg-fill-texture module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `samplePathContours, svgGradientPaint, SvgDocument, SvgDocumentPath` |
| `@fourjs/math` | `Matrix3, parseColorRGB` |
| `@fourjs/render` | `Texture` |

**Exports:**
- Functions: `bakeSvgFillTexture`

---

### `packages/fourjs/src/cube-texture-loader.ts` - cube-texture-loader module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/assets` | `createRgbeLoader, createTextureLoader, DEFAULT_MAXIMUM_BYTES, AssetLoader, AssetManager, AssetLoadOptions, RgbeLoaderOptions, TextureLoaderOptions` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-cube-faces.js` | `packThreeCubeFaces, ThreeCubeFace` | Import |

**Exports:**
- Types: `CubeTextureLoadOptions`
- Functions: `createCubeTextureLoader`

---

### `packages/fourjs/src/city-car-surface.ts` - Component geometry adapted from Three.js r187 city generators.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `unwrapUVs, BufferGeometry` |
| `@fourjs/materials` | `StandardMaterial` |
| `@fourjs/math` | `srgbToLinear` |
| `@fourjs/render` | `Texture` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./city-car.js` | `carBodySpec, carGeometry, carParts` | Import |

**Exports:**
- Functions: `createCityCarSurface`

---

### `packages/fourjs/src/inspector-shader-graph.ts` - inspector-shader-graph module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Camera, Node` |
| `@fourjs/materials` | `SHADER_VALUE_COMPONENTS, analyzeShaderGraph, freezeShaderGraph, forEachShaderNodeReference, ShaderGraph, ShaderNode` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./inspector-graph-canvas.js` | `InspectorGraphCanvas` | Import |
| `./scene-raycaster.js` | `SceneRayHit` | Import (type-only) |
| `./inspector-graph-picker.js` | `ShaderGraphScenePicker, GraphPickingSurface` | Import |
| `./inspector-parameters.js` | `ParameterInspector, ParameterElement` | Import |
| `./inspector-settings.js` | `InspectorStorage` | Import (type-only) |

**Exports:**
- Classes: `ShaderGraphInspector`
- Interfaces: `InspectorUniformBinding`

---

### `packages/fourjs/src/glb-material-textures.ts` - glb-material-textures module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `textureBlockLayouts` |
| `@fourjs/render` | `isNormalizedByteFormat, expandNormalizedTexels` |
| `@fourjs/geometry` | `GlbSurface` |
| `@fourjs/materials` | `MaterialTexture, StandardMaterial, UnlitMaterial` |
| `@fourjs/math` | `linearToSrgb, srgbToLinear` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./export-texture-pixels.js` | `DeferTexturePixels, ExportTexturePixels` | Import (type-only) |
| `./resize-rgba8.js` | `resizeRgba8` | Import |
| `./texture-transform-export.js` | `decomposeTextureAxes` | Import |

**Exports:**
- Functions: `materialTextureWriter`

---

<a id="packages-fourjs-text-dependencies"></a>

## Packages/fourjs/text Dependencies

### `packages/fourjs/src/text/opentype.ts` - opentype module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/text` | `*` |

**Exports:**
- Re-exports: `* from @fourjs/text/opentype`

---

<a id="packages-render-canvas-dependencies"></a>

## Packages/render canvas Dependencies

### `packages/render-canvas/src/project.ts` - Projection helpers for the Canvas 2D backend (§48, §7a).

**Exports:**
- Interfaces: `PixelRect`, `ProjectedPoint`
- Functions: `resolveViewRect`, `canvasTop`, `projectPoint`

---

### `packages/render-canvas/src/index.ts` - `@fourjs/render-canvas` — the Canvas 2D backend (§62 backend 3).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./canvas2d-renderer.js` | `Canvas2dRenderer, cssColor` | Re-export |
| `./project.js` | `canvasTop, projectPoint, resolveViewRect` | Re-export |
| `./register.js` | `isCanvas2dSupported, registerCanvasRenderer` | Re-export |
| `./image-data-url.js` | `imageDataUrl, CanvasImageSourceData` | Re-export |
| `./linear-image.js` | `drawLinearImage, linearizeImageData, PackedImage` | Re-export |
| `./canvas2d-renderer.js` | `Canvas2dContextLike, Canvas2dImageLike, Canvas2dRendererOptions, Canvas2dSurface` | Re-export (type-only) |
| `./project.js` | `PixelRect, ProjectedPoint` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `Canvas2dRenderer`, `cssColor`, `canvasTop`, `projectPoint`, `resolveViewRect`, `isCanvas2dSupported`, `registerCanvasRenderer`, `imageDataUrl`, `CanvasImageSourceData`, `drawLinearImage`, `linearizeImageData`, `PackedImage`, `Canvas2dContextLike`, `Canvas2dImageLike`, `Canvas2dRendererOptions`, `Canvas2dSurface`, `PixelRect`, `ProjectedPoint`

---

### `packages/render-canvas/src/linear-image.ts` - linear-image module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `srgbToLinear, RgbaPixelBuffer` |

**Exports:**
- Interfaces: `PackedImage`
- Functions: `linearizeImageData`, `drawLinearImage`

---

### `packages/render-canvas/src/register.ts` - This backend's opt-in to §62's renderer registry — see

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `registerRenderer, RendererOptions, RendererRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./canvas2d-renderer.js` | `Canvas2dRenderer` | Import |

**Exports:**
- Functions: `isCanvas2dSupported`, `registerCanvasRenderer`

---

### `packages/render-canvas/src/canvas2d-renderer.ts` - The Canvas 2D backend (§62 backend 3) — a `Renderer` over `buildRenderList`.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, EventEmitter, FourError, devWarnOnce` |
| `@fourjs/math` | `Matrix4, linearToSrgb` |
| `@fourjs/render` | `getSceneBackgroundColor, buildInterpolatedRenderList, buildRenderList, createRenderStatistics, buildUnculledViewRenderList, RenderInterpolation, RenderItem, RenderStatistics, RenderTarget, Renderer, RendererCapabilities, RendererEventMap, RendererOptions` |
| `@fourjs/scene` | `Node, Viewport` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./project.js` | `canvasTop, projectPoint, resolveViewRect, PixelRect, ProjectedPoint` | Import |

**Exports:**
- Classes: `Canvas2dRenderer`
- Interfaces: `Canvas2dImageLike`, `Canvas2dContextLike`, `Canvas2dSurface`, `Canvas2dRendererOptions`
- Functions: `cssColor`

---

### `packages/render-canvas/src/image-data-url.ts` - image-data-url module

**Exports:**
- Interfaces: `CanvasImageSourceData`
- Functions: `imageDataUrl`

---

<a id="packages-particles-dependencies"></a>

## Packages/particles Dependencies

### `packages/particles/src/particle-renderable.ts` - `ParticleRenderable` (§36, §49, plan P9-3) — the scene node that puts a

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, Vector4` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./emitter.js` | `ParticleEmitter` | Import (type-only) |
| `./types.js` | `ParticleTexture` | Import (type-only) |
| `./trail.js` | `TRAIL_VERTEX_FLOATS, buildTrailRibbonMesh` | Import |

**Exports:**
- Classes: `ParticleRenderable`
- Interfaces: `ParticleRenderableOptions`
- Constants: `PARTICLE_INSTANCE_FLOATS`, `PARTICLE_WIDE_INSTANCE_FLOATS`, `PARTICLE_ROTATION_OFFSET`, `PARTICLE_SOFTNESS_OFFSET`, `PARTICLE_TRAIL_VERTEX_FLOATS`

---

### `packages/particles/src/fields.ts` - The §27 built-in force fields, MVP tier (plan P9-2, WP-9.2).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEFAULT_GRAVITY_Y` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/core` | `DEFAULT_GRAVITY_Y` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./random.js` | `SeededRandom` | Import |
| `./types.js` | `ParticleForceField, ParticleGpuVolume` | Import (type-only) |

**Exports:**
- Interfaces: `RadialFieldOptions`, `VortexFieldOptions`, `TurbulenceFieldOptions`, `SphereFieldVolume`, `BoxFieldVolume`
- Types: `FieldVolume`
- Functions: `uniformGravityField`, `dragField`, `windField`, `radialField`, `vortexField`, `turbulenceField`, `volumeField`
- Constants: `DEFAULT_RADIAL_MIN_DISTANCE`, `DEFAULT_VORTEX_MIN_DISTANCE`, `DEFAULT_TURBULENCE_FREQUENCY`, `DEFAULT_TURBULENCE_AMPLITUDE`, `TURBULENCE_DIFFERENCE_CELLS`
- Re-exports: `DEFAULT_GRAVITY_Y`

---

### `packages/particles/src/types.ts` - Shared particle types (§27, §36) — the vocabulary WP-9.1's pool and emitter

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Interfaces: `ParticleForceField`, `ParticleGpuRadialField`, `ParticleGpuVolume`, `ParticleGpuUniformField`, `ParticleGpuDragField`, `ParticleGpuWindField`, `ParticleGpuVortexField`, `ParticleGpuTurbulenceField`, `ParticleGpuIntegrateExtras`, `ParticleGpuSimulation`, `ParticleRange`, `ParticleLifetimeStop`, `ParticleLifetimeRamp`, `MutableParticleColor`, `ParticleColor`, `ParticleBurst`
- Types: `ParticleSimulationMode`, `ParticleCollisionMode`, `ParticleTexture`, `ParticleGpuField`
- Functions: `evaluateLifetimeRampNumber`, `evaluateLifetimeRampColor`, `evaluateLifetimeRampColorInto`
- Constants: `MAX_GPU_FIELDS`

---

### `packages/particles/src/random.ts` - `SeededRandom` for particles — a re-export of `@fourjs/core`.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `SeededRandom` |

**Exports:**
- Re-exports: `SeededRandom`

---

### `packages/particles/src/index.ts` - --- WP-9.2: §27 force fields (begin) ---

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./emitter.js` | `DEFAULT_PARTICLE_LIFETIME_SECONDS, DEFAULT_PARTICLE_RESTITUTION, DEFAULT_PARTICLE_SEED, DEFAULT_PARTICLE_SIZE, PARTICLE_DRAWS_PER_SPAWN, ParticleEmitter` | Re-export |
| `./pool.js` | `ParticlePool` | Re-export |
| `./fields.js` | `DEFAULT_GRAVITY_Y, DEFAULT_RADIAL_MIN_DISTANCE, DEFAULT_TURBULENCE_AMPLITUDE, DEFAULT_TURBULENCE_FREQUENCY, DEFAULT_VORTEX_MIN_DISTANCE, TURBULENCE_DIFFERENCE_CELLS, dragField, radialField, turbulenceField, uniformGravityField, volumeField, vortexField, windField` | Re-export |
| `./particle-renderable.js` | `PARTICLE_INSTANCE_FLOATS, PARTICLE_ROTATION_OFFSET, PARTICLE_SOFTNESS_OFFSET, PARTICLE_TRAIL_VERTEX_FLOATS, PARTICLE_WIDE_INSTANCE_FLOATS, ParticleRenderable` | Re-export |
| `./particle-system.js` | `PRIORITY_PARTICLES, ParticleSystem` | Re-export |
| `./random.js` | `SeededRandom` | Re-export |
| `./trail.js` | `DEFAULT_TRAIL_LENGTH, DEFAULT_TRAIL_MIN_DISTANCE, DEFAULT_TRAIL_TAIL_WIDTH_FACTOR, DEFAULT_TRAIL_WIDTH, ParticleTrailStore, TRAIL_VERTEX_FLOATS, buildTrailRibbonMesh, resolveTrailOptions` | Re-export |
| `./types.js` | `MAX_GPU_FIELDS, evaluateLifetimeRampColor, evaluateLifetimeRampColorInto, evaluateLifetimeRampNumber` | Re-export |
| `./emitter.js` | `ParticleEmitterOptions` | Re-export (type-only) |
| `./fields.js` | `BoxFieldVolume, FieldVolume, RadialFieldOptions, SphereFieldVolume, TurbulenceFieldOptions, VortexFieldOptions` | Re-export (type-only) |
| `./particle-renderable.js` | `ParticleRenderableOptions` | Re-export (type-only) |
| `./particle-system.js` | `ParticleFixedUpdateContext, ParticleStepTime, ParticleSystemOptions, SteppableEmitter` | Re-export (type-only) |
| `./trail.js` | `ParticleTrailOptions` | Re-export (type-only) |
| `./types.js` | `ParticleBurst, ParticleCollisionMode, ParticleColor, ParticleForceField, ParticleGpuIntegrateExtras, ParticleGpuDragField, ParticleGpuField, ParticleGpuRadialField, ParticleGpuTurbulenceField, ParticleGpuUniformField, ParticleGpuVolume, ParticleGpuVortexField, ParticleGpuWindField, ParticleGpuSimulation, MutableParticleColor, ParticleLifetimeRamp, ParticleLifetimeStop, ParticleRange, ParticleSimulationMode, ParticleTexture` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `DEFAULT_PARTICLE_LIFETIME_SECONDS`, `DEFAULT_PARTICLE_RESTITUTION`, `DEFAULT_PARTICLE_SEED`, `DEFAULT_PARTICLE_SIZE`, `PARTICLE_DRAWS_PER_SPAWN`, `ParticleEmitter`, `ParticlePool`, `DEFAULT_GRAVITY_Y`, `DEFAULT_RADIAL_MIN_DISTANCE`, `DEFAULT_TURBULENCE_AMPLITUDE`, `DEFAULT_TURBULENCE_FREQUENCY`, `DEFAULT_VORTEX_MIN_DISTANCE`, `TURBULENCE_DIFFERENCE_CELLS`, `dragField`, `radialField`, `turbulenceField`, `uniformGravityField`, `volumeField`, `vortexField`, `windField`, `PARTICLE_INSTANCE_FLOATS`, `PARTICLE_ROTATION_OFFSET`, `PARTICLE_SOFTNESS_OFFSET`, `PARTICLE_TRAIL_VERTEX_FLOATS`, `PARTICLE_WIDE_INSTANCE_FLOATS`, `ParticleRenderable`, `PRIORITY_PARTICLES`, `ParticleSystem`, `SeededRandom`, `DEFAULT_TRAIL_LENGTH`, `DEFAULT_TRAIL_MIN_DISTANCE`, `DEFAULT_TRAIL_TAIL_WIDTH_FACTOR`, `DEFAULT_TRAIL_WIDTH`, `ParticleTrailStore`, `TRAIL_VERTEX_FLOATS`, `buildTrailRibbonMesh`, `resolveTrailOptions`, `MAX_GPU_FIELDS`, `evaluateLifetimeRampColor`, `evaluateLifetimeRampColorInto`, `evaluateLifetimeRampNumber`, `ParticleEmitterOptions`, `BoxFieldVolume`, `FieldVolume`, `RadialFieldOptions`, `SphereFieldVolume`, `TurbulenceFieldOptions`, `VortexFieldOptions`, `ParticleRenderableOptions`, `ParticleFixedUpdateContext`, `ParticleStepTime`, `ParticleSystemOptions`, `SteppableEmitter`, `ParticleTrailOptions`, `ParticleBurst`, `ParticleCollisionMode`, `ParticleColor`, `ParticleForceField`, `ParticleGpuIntegrateExtras`, `ParticleGpuDragField`, `ParticleGpuField`, `ParticleGpuRadialField`, `ParticleGpuTurbulenceField`, `ParticleGpuUniformField`, `ParticleGpuVolume`, `ParticleGpuVortexField`, `ParticleGpuWindField`, `ParticleGpuSimulation`, `MutableParticleColor`, `ParticleLifetimeRamp`, `ParticleLifetimeStop`, `ParticleRange`, `ParticleSimulationMode`, `ParticleTexture`

---

### `packages/particles/src/emitter.ts` - `ParticleEmitter` — the CPU particle simulation (§36, plan P9-1, WP-9.1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Vector3, Vector4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pool.js` | `ParticlePool` | Import |
| `./random.js` | `SeededRandom` | Import |
| `./trail.js` | `ParticleTrailStore, resolveTrailOptions, ParticleTrailOptions` | Import |
| `./types.js` | `ParticleBurst, ParticleCollisionMode, MutableParticleColor, ParticleColor, ParticleForceField, ParticleGpuIntegrateExtras, ParticleGpuField, ParticleGpuRadialField, ParticleGpuSimulation, ParticleLifetimeRamp, ParticleLifetimeStop, ParticleRange, ParticleSimulationMode, ParticleTexture` | Import (type-only) |
| `./types.js` | `MAX_GPU_FIELDS, evaluateLifetimeRampColorInto, evaluateLifetimeRampNumber` | Import |

**Exports:**
- Classes: `ParticleEmitter`
- Interfaces: `ParticleEmitterOptions`
- Constants: `PARTICLE_DRAWS_PER_SPAWN`, `DEFAULT_PARTICLE_SEED`, `DEFAULT_PARTICLE_LIFETIME_SECONDS`, `DEFAULT_PARTICLE_SIZE`, `DEFAULT_PARTICLE_RESTITUTION`

---

### `packages/particles/src/trail.ts` - Per-particle position history and ribbon mesh generation (§36 trails, plan P9).

**Exports:**
- Classes: `ParticleTrailStore`
- Interfaces: `ParticleTrailOptions`
- Functions: `buildTrailRibbonMesh`, `resolveTrailOptions`
- Constants: `TRAIL_VERTEX_FLOATS`, `DEFAULT_TRAIL_LENGTH`, `DEFAULT_TRAIL_WIDTH`, `DEFAULT_TRAIL_MIN_DISTANCE`, `DEFAULT_TRAIL_TAIL_WIDTH_FACTOR`

---

### `packages/particles/src/pool.ts` - The particle pool (§36, plan P9-1) — a fixed-capacity, structure-of-arrays

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, Vector4` |

**Exports:**
- Classes: `ParticlePool`

---

### `packages/particles/src/particle-system.ts` - `ParticleSystem` (§39, §36, plan WP-9.4) — the fixed-step driver that steps

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Classes: `ParticleSystem`
- Interfaces: `ParticleStepTime`, `ParticleFixedUpdateContext`, `SteppableEmitter`, `ParticleSystemOptions`
- Constants: `PRIORITY_PARTICLES`

---

<a id="packages-diagnostics-dependencies"></a>

## Packages/diagnostics Dependencies

### `packages/diagnostics/src/stats.ts` - §84 runtime statistics — the record behind `app.stats` (A-1, 2026-08-07).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./debug-draw.js` | `DebugBodyAccess, SolverStatistics` | Import (type-only) |

**Exports:**
- Interfaces: `FrameStats`, `RenderStatisticsLike`, `ClockSource`
- Functions: `createFrameStats`, `resetFrameStats`, `copyFrameStats`, `recordRenderStatistics`, `recordResourceMemory`, `solverStatistics`, `recordSolverStatistics`, `createMonotonicClock`
- Constants: `monotonicNowSeconds`

---

### `packages/diagnostics/src/rollback.ts` - `RollbackBuffer` (§33 *"rollback"*, §34; PH-20, 2026-08-21) — a bounded ring

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./recorder.js` | `ReplaySnapshot` | Import (type-only) |

**Exports:**
- Classes: `RollbackBuffer`
- Interfaces: `RollbackTarget`, `RollbackBufferOptions`

---

### `packages/diagnostics/src/replay-player.ts` - Replay playback and inspection (§33–34, §113; plan P10-3) — the consuming

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./recorder.js` | `ReplaySnapshot, ReplayTarget` | Import (type-only) |
| `./replay-format.js` | `ReplayRecording, assertReplayCompatible, decodeBase64, validateReplayRecording` | Import |

**Exports:**
- Classes: `ReplayPlayer`
- Interfaces: `ReplayStepEvent`, `ReplayPlayerOptions`
- Types: `ReplayStepListener`
- Constants: `DEFAULT_REPLAY_MAXIMUM_SUB_STEPS`

---

### `packages/diagnostics/src/allocation-audit.ts` - §83's "excessive per-frame allocations" development warning (A-4/A-5,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, devWarnOnce` |

**Exports:**
- Interfaces: `FrameAllocationReport`, `AuditFrameAllocationsOptions`
- Functions: `auditFrameAllocations`
- Constants: `NO_FRAME_ALLOCATIONS`

---

### `packages/diagnostics/src/index.ts` - --- PH-20 (§33 rollback) ---------------------------------------------------

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./checksum.js` | `createChecksum, hashFloats, hashText` | Re-export |
| `./recorder.js` | `ReplayRecorder` | Re-export |
| `./rollback.js` | `RollbackBuffer` | Re-export |
| `./replay-format.js` | `LATEST_REPLAY_FORMAT_VERSION, MINIMUM_REPLAY_FORMAT_VERSION, REPLAY_FORMAT_VERSION, SUPPORTED_REPLAY_FORMAT_VERSIONS, assertReplayCompatible, cloneJsonValue, decodeBase64, decodeReplayRecording, encodeBase64, encodeReplayRecording, isReplayCompatible, validateReplayRecording` | Re-export |
| `./replay-player.js` | `DEFAULT_REPLAY_MAXIMUM_SUB_STEPS, ReplayPlayer` | Re-export |
| `./debug-draw.js` | `DEBUG_COLOR_FLOATS_PER_SEGMENT, DEBUG_DRAW_DEFAULT_COLORS, DEBUG_DRAW_STAGED, DEBUG_POSITION_FLOATS_PER_SEGMENT, DEBUG_SEGMENT_FLOATS, DEBUG_VERTEX_FLOATS, DEFAULT_DEBUG_BUFFER_CAPACITY, DebugDrawBuffer, applyDebugDrawStreams, collectAppliedForces, collectJointAnchors, collectBodyOrigins, collectBodyVelocities, collectCentersOfMass, collectContactImpulses, collectContactPoints, debugDrawStreams, solverJointStatistics` | Re-export |
| `./resource-audit.js` | `NO_RESOURCE_LEAKS, auditResourceLeaks` | Re-export |
| `./leak-registry.js` | `auditFinalizedLeaks, disposeTracked, reportFinalized, resetLeakRegistry, trackDisposable, trackedDisposableId` | Re-export |
| `./validation.js` | `COORDINATE_ENVELOPE, NEAR_ZERO_SCALE, UNSTABLE_SCALE_RATIO, assertFinite, assertFiniteVec3, assertNoSceneGraphCycle, validateSceneNode, validateSceneSubtree, warnCoordinateEnvelope, warnImpossibleInertia, warnImpossibleMass, warnSingularScale, warnUnstableScale, warnVersionMismatch` | Re-export |
| `./allocation-audit.js` | `NO_FRAME_ALLOCATIONS, auditFrameAllocations` | Re-export |
| `./stats.js` | `copyFrameStats, createFrameStats, createMonotonicClock, monotonicNowSeconds, recordRenderStatistics, recordResourceMemory, recordSolverStatistics, resetFrameStats, solverStatistics` | Re-export |
| `./inspector-backend-memory.js` | `countProgramVariants, summarizeBackendMemory` | Re-export |
| `./checksum.js` | `Checksum` | Re-export (type-only) |
| `./recorder.js` | `ReplayRecorderOptions, ReplaySnapshot, ReplayTarget` | Re-export (type-only) |
| `./rollback.js` | `RollbackBufferOptions, RollbackTarget` | Re-export (type-only) |
| `./replay-format.js` | `JsonValue, ReplayAdapterIdentity, ReplayFrameRecord, ReplayInputRecord, ReplayRecording, ReplaySnapshotRecord, UntrustedJsonLimits` | Re-export (type-only) |
| `./replay-player.js` | `ReplayPlayerOptions, ReplayStepEvent, ReplayStepListener` | Re-export (type-only) |
| `./debug-draw.js` | `CollectBodyOriginsOptions, CollectBodyVelocitiesOptions, CollectCentersOfMassOptions, CollectContactImpulsesOptions, CollectContactPointsOptions, DebugAppliedForceAccess, DebugJointAnchorAccess, DebugBodyAccess, DebugCenterOfMassAccess, DebugCollisionEventLike, DebugColor, DebugContactPoint, DebugDrawBufferOptions, DebugDrawStreams, DebugGeometrySink, DebugJointAccess, DebugPhysicsEventLike, SolverJointStatistics, SolverStatistics, StagedVisualization, Vector3Like` | Re-export (type-only) |
| `./resource-audit.js` | `AuditResourceLeaksOptions, LiveResourceCounts, ResourceLeakReport` | Re-export (type-only) |
| `./validation.js` | `ValidationCatalogueOptions, ValidationCheckOptions, ValidationNodeLike, ValidationTransformLike` | Re-export (type-only) |
| `./allocation-audit.js` | `AuditFrameAllocationsOptions, FrameAllocationReport` | Re-export (type-only) |
| `./stats.js` | `ClockSource, FrameStats, RenderStatisticsLike` | Re-export (type-only) |
| `./inspector-backend-memory.js` | `InspectorBackendMemory, InspectorBackendMemoryDescription, InspectorBufferDescription, InspectorRenderTargetDescription, InspectorTextureDescription, InspectorTextureMipmapDescription` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `createChecksum`, `hashFloats`, `hashText`, `ReplayRecorder`, `RollbackBuffer`, `LATEST_REPLAY_FORMAT_VERSION`, `MINIMUM_REPLAY_FORMAT_VERSION`, `REPLAY_FORMAT_VERSION`, `SUPPORTED_REPLAY_FORMAT_VERSIONS`, `assertReplayCompatible`, `cloneJsonValue`, `decodeBase64`, `decodeReplayRecording`, `encodeBase64`, `encodeReplayRecording`, `isReplayCompatible`, `validateReplayRecording`, `DEFAULT_REPLAY_MAXIMUM_SUB_STEPS`, `ReplayPlayer`, `DEBUG_COLOR_FLOATS_PER_SEGMENT`, `DEBUG_DRAW_DEFAULT_COLORS`, `DEBUG_DRAW_STAGED`, `DEBUG_POSITION_FLOATS_PER_SEGMENT`, `DEBUG_SEGMENT_FLOATS`, `DEBUG_VERTEX_FLOATS`, `DEFAULT_DEBUG_BUFFER_CAPACITY`, `DebugDrawBuffer`, `applyDebugDrawStreams`, `collectAppliedForces`, `collectJointAnchors`, `collectBodyOrigins`, `collectBodyVelocities`, `collectCentersOfMass`, `collectContactImpulses`, `collectContactPoints`, `debugDrawStreams`, `solverJointStatistics`, `NO_RESOURCE_LEAKS`, `auditResourceLeaks`, `auditFinalizedLeaks`, `disposeTracked`, `reportFinalized`, `resetLeakRegistry`, `trackDisposable`, `trackedDisposableId`, `COORDINATE_ENVELOPE`, `NEAR_ZERO_SCALE`, `UNSTABLE_SCALE_RATIO`, `assertFinite`, `assertFiniteVec3`, `assertNoSceneGraphCycle`, `validateSceneNode`, `validateSceneSubtree`, `warnCoordinateEnvelope`, `warnImpossibleInertia`, `warnImpossibleMass`, `warnSingularScale`, `warnUnstableScale`, `warnVersionMismatch`, `NO_FRAME_ALLOCATIONS`, `auditFrameAllocations`, `copyFrameStats`, `createFrameStats`, `createMonotonicClock`, `monotonicNowSeconds`, `recordRenderStatistics`, `recordResourceMemory`, `recordSolverStatistics`, `resetFrameStats`, `solverStatistics`, `countProgramVariants`, `summarizeBackendMemory`, `Checksum`, `ReplayRecorderOptions`, `ReplaySnapshot`, `ReplayTarget`, `RollbackBufferOptions`, `RollbackTarget`, `JsonValue`, `ReplayAdapterIdentity`, `ReplayFrameRecord`, `ReplayInputRecord`, `ReplayRecording`, `ReplaySnapshotRecord`, `UntrustedJsonLimits`, `ReplayPlayerOptions`, `ReplayStepEvent`, `ReplayStepListener`, `CollectBodyOriginsOptions`, `CollectBodyVelocitiesOptions`, `CollectCentersOfMassOptions`, `CollectContactImpulsesOptions`, `CollectContactPointsOptions`, `DebugAppliedForceAccess`, `DebugJointAnchorAccess`, `DebugBodyAccess`, `DebugCenterOfMassAccess`, `DebugCollisionEventLike`, `DebugColor`, `DebugContactPoint`, `DebugDrawBufferOptions`, `DebugDrawStreams`, `DebugGeometrySink`, `DebugJointAccess`, `DebugPhysicsEventLike`, `SolverJointStatistics`, `SolverStatistics`, `StagedVisualization`, `Vector3Like`, `AuditResourceLeaksOptions`, `LiveResourceCounts`, `ResourceLeakReport`, `ValidationCatalogueOptions`, `ValidationCheckOptions`, `ValidationNodeLike`, `ValidationTransformLike`, `AuditFrameAllocationsOptions`, `FrameAllocationReport`, `ClockSource`, `FrameStats`, `RenderStatisticsLike`, `InspectorBackendMemory`, `InspectorBackendMemoryDescription`, `InspectorBufferDescription`, `InspectorRenderTargetDescription`, `InspectorTextureDescription`, `InspectorTextureMipmapDescription`

---

### `packages/diagnostics/src/resource-audit.ts` - §83's first development warning — **leaked textures and buffers** (A-4/A-5,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, devWarnOnce` |

**Exports:**
- Interfaces: `LiveResourceCounts`, `ResourceLeakReport`, `AuditResourceLeaksOptions`
- Functions: `auditResourceLeaks`
- Constants: `NO_RESOURCE_LEAKS`

---

### `packages/diagnostics/src/inspector-backend-memory.ts` - Inspector accounting for the GPU resources an **application describes** —

**Exports:**
- Interfaces: `InspectorBufferDescription`, `InspectorTextureMipmapDescription`, `InspectorTextureDescription`, `InspectorRenderTargetDescription`, `InspectorBackendMemoryDescription`, `InspectorBackendMemory`
- Functions: `countProgramVariants`, `summarizeBackendMemory`

---

### `packages/diagnostics/src/validation.ts` - §85's validation catalogue (A-4 remainder step 2, 2026-09-06).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, devAssert, devWarnOnce` |

**Exports:**
- Interfaces: `ValidationCheckOptions`, `ValidationCatalogueOptions`, `ValidationNodeLike`, `ValidationTransformLike`
- Functions: `warnCoordinateEnvelope`, `warnSingularScale`, `warnUnstableScale`, `assertFinite`, `assertFiniteVec3`, `warnImpossibleMass`, `warnImpossibleInertia`, `warnVersionMismatch`, `assertNoSceneGraphCycle`, `validateSceneNode`, `validateSceneSubtree`
- Constants: `COORDINATE_ENVELOPE`, `UNSTABLE_SCALE_RATIO`, `NEAR_ZERO_SCALE`

---

### `packages/diagnostics/src/debug-draw.ts` - Debug-draw data providers (§113, plan P10-3) — the diagnostic visualization

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3` |

**Exports:**
- Classes: `DebugDrawBuffer`
- Interfaces: `Vector3Like`, `DebugDrawBufferOptions`, `DebugDrawStreams`, `DebugGeometrySink`, `DebugBodyAccess`, `DebugJointAccess`, `DebugJointAnchorAccess`, `DebugAppliedForceAccess`, `DebugContactPoint`, `DebugCollisionEventLike`, `DebugPhysicsEventLike`, `CollectBodyVelocitiesOptions`, `CollectBodyOriginsOptions`, `DebugCenterOfMassAccess`, `CollectCentersOfMassOptions`, `CollectContactPointsOptions`, `CollectContactImpulsesOptions`, `SolverStatistics`, `SolverJointStatistics`, `StagedVisualization`
- Types: `DebugColor`
- Functions: `debugDrawStreams`, `applyDebugDrawStreams`, `collectJointAnchors`, `collectAppliedForces`, `collectBodyVelocities`, `collectBodyOrigins`, `collectCentersOfMass`, `collectContactPoints`, `collectContactImpulses`, `solverJointStatistics`
- Constants: `DEBUG_VERTEX_FLOATS`, `DEBUG_SEGMENT_FLOATS`, `DEBUG_POSITION_FLOATS_PER_SEGMENT`, `DEBUG_COLOR_FLOATS_PER_SEGMENT`, `DEFAULT_DEBUG_BUFFER_CAPACITY`, `DEBUG_DRAW_DEFAULT_COLORS`, `DEBUG_DRAW_STAGED`

---

### `packages/diagnostics/src/replay-format.ts` - The §34 replay document — its types, its JSON encoding, and its validation

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, cloneJsonValue, parseUntrustedJson, JsonValue, UntrustedJsonLimits` |
| `@fourjs/core` | `cloneJsonValue` |
| `@fourjs/core` | `JsonValue` |
| `@fourjs/core` | `UntrustedJsonLimits` |

**Exports:**
- Interfaces: `ReplayInputRecord`, `ReplayFrameRecord`, `ReplaySnapshotRecord`, `ReplayAdapterIdentity`, `ReplayRecording`
- Functions: `encodeBase64`, `decodeBase64`, `validateReplayRecording`, `encodeReplayRecording`, `decodeReplayRecording`, `assertReplayCompatible`, `isReplayCompatible`
- Constants: `LATEST_REPLAY_FORMAT_VERSION`, `MINIMUM_REPLAY_FORMAT_VERSION`, `REPLAY_FORMAT_VERSION`, `SUPPORTED_REPLAY_FORMAT_VERSIONS`
- Re-exports: `cloneJsonValue`, `JsonValue`, `UntrustedJsonLimits`

---

### `packages/diagnostics/src/leak-registry.ts` - Re-export of `@fourjs/core`'s §83 FinalizationRegistry leak bookkeeping.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `auditFinalizedLeaks, disposeTracked, reportFinalized, resetLeakRegistry, trackDisposable, trackedDisposableId` |

**Exports:**
- Re-exports: `auditFinalizedLeaks`, `disposeTracked`, `reportFinalized`, `resetLeakRegistry`, `trackDisposable`, `trackedDisposableId`

---

### `packages/diagnostics/src/recorder.ts` - Session recording (§33–34, plan P10-1) — the producing half of the replay

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./replay-format.js` | `LATEST_REPLAY_FORMAT_VERSION, JsonValue, ReplayFrameRecord, ReplayInputRecord, ReplayRecording, ReplaySnapshotRecord, cloneJsonValue, encodeBase64, validateReplayRecording` | Import |

**Exports:**
- Classes: `ReplayRecorder`
- Interfaces: `ReplaySnapshot`, `ReplayTarget`, `ReplayRecorderOptions`

---

### `packages/diagnostics/src/checksum.ts` - Deterministic checksums over float sequences (§33, plan D6).

**Exports:**
- Interfaces: `Checksum`
- Functions: `createChecksum`, `hashFloats`, `hashText`

---

<a id="packages-physics-soft-dependencies"></a>

## Packages/physics soft Dependencies

### `packages/physics-soft/src/serializers.ts` - The §79 serializer for {@link SoftBody} (PH-17 policy: every shipped component

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, JsonValue` |
| `@fourjs/motion` | `ComponentSerializerShape` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./soft-body.js` | `SoftBody, SoftBodyDescriptor` | Import |

**Exports:**
- Constants: `MAXIMUM_SOFT_BODY_ARRAY_LENGTH`, `SOFT_BODY_SERIALIZER`

---

### `packages/physics-soft/src/index.ts` - Package entry point for @fourjs/physics-soft (re-exports 2 symbols)

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./soft-body.js` | `*` | Re-export |
| `./serializers.js` | `*` | Re-export |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `* from ./soft-body.js`, `* from ./serializers.js`

---

### `packages/physics-soft/src/pbd.ts` - The CPU position-based-dynamics kernel (RFC 0011 #1-#4, #8).

**Exports:**
- Classes: `PbdSolver`
- Interfaces: `SoftTopology`, `PbdTuning`
- Types: `ParticleCollider`
- Functions: `signedVolume`, `pressureTopology`, `effectiveStiffness`, `ropeTopology`, `clothTopology`, `computeNormals`

---

### `packages/physics-soft/src/soft-body.ts` - Soft bodies (RFC 0011, §35/§35a): the `SoftBody` component and the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Component, ComponentHost` |
| `@fourjs/geometry` | `BufferGeometry` |
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `Node, resolveWorldTransform` |
| `@fourjs/motion` | `PRIORITY_PHYSICS_SOLVE, FixedUpdateContext, SimulationContext, SimulationSystem` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pbd.js` | `PbdSolver, clothTopology, computeNormals, pressureTopology, ropeTopology, ParticleCollider, PbdSolver, SoftTopology` | Import |

**Exports:**
- Classes: `SoftBody`, `SoftBodySystem`
- Interfaces: `SoftBodyTuning`, `RopeDescriptor`, `ClothDescriptor`, `PressureDescriptor`, `GravitySource`, `SoftRaycastQuery`, `SoftRaycastHit`, `SoftCollisionWorld`, `SoftBodySystemOptions`, `SoftBodySnapshotEntry`, `SoftBodySnapshot`
- Types: `SoftBodyDescriptor`
- Constants: `PRIORITY_SOFT_BODY`

---

<a id="packages-input-dependencies"></a>

## Packages/input Dependencies

### `packages/input/src/selection-helper.ts` - selection-helper module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pointer-input.js` | `PointerSurface, SurfacePointerEvent` | Import (type-only) |
| `./rectangle-selection.js` | `SelectionRectangle` | Import (type-only) |

**Exports:**
- Classes: `SelectionHelper`
- Interfaces: `SelectionElement`, `SelectionSurface`

---

### `packages/input/src/rectangle-selection.ts` - rectangle-selection module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, DepthRange` |
| `@fourjs/scene` | `isLODVisible, resolveWorldTransform, Camera` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pick.js` | `Pickable` | Import (type-only) |

**Exports:**
- Interfaces: `RectangleCandidate`, `SelectionRectangle`
- Functions: `selectRectangle`

---

### `packages/input/src/first-person-controls.ts` - first-person-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Camera` |

**Exports:**
- Classes: `FirstPersonControls`
- Interfaces: `FirstPersonSurface`

---

### `packages/input/src/transform-controls.ts` - transform-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter, Unsubscribe` |
| `@fourjs/math` | `Matrix4, Quaternion, Vector3, Box3` |
| `@fourjs/scene` | `resolveWorldTransform, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pick.js` | `createPickRay` | Import |
| `./pointer-input.js` | `PointerInput` | Import (type-only) |

**Exports:**
- Classes: `TransformControls`
- Interfaces: `TransformControlOptions`
- Types: `TransformMode`, `TransformAxis`, `TransformSpace`

---

### `packages/input/src/wide-line-pick.ts` - wide-line-pick module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3, Vector4` |
| `@fourjs/scene` | `Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./primitive-pick.js` | `PrimitivePickGeometry, CandidateBounds, PickPrimitiveData, PrimitivePickOptions` | Import |
| `./pick-data.js` | `PickHit, PickPrimitiveKind` | Import (type-only) |

**Exports:**
- Types: `WideLinePickOptions`
- Functions: `createWideLinePickable`

---

### `packages/input/src/keyboard-state.ts` - §72 — polled keyboard state: "is this key held right now?"

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./keyboard-input.js` | `KeySurface, SurfaceKeyListener` | Import (type-only) |

**Exports:**
- Classes: `KeyboardState`

---

### `packages/input/src/propagation.ts` - The propagation machinery every scene input event shares (§72, §6b) — the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node, NodeEventMap` |

**Exports:**
- Functions: `buildPropagationPath`, `dispatchThreePhase`

---

### `packages/input/src/pick.ts` - Picking and hit testing (§71) — the bounds tier.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix4, Vector3, rayBoxParameter, DepthRange, OBB` |
| `@fourjs/scene` | `isLODVisible, resolveWorldTransform, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./static-triangle-index.js` | `StaticTriangleIndex` | Import (type-only) |
| `./triangle-data.js` | `triangleParameter, validateTriangleDrawRange, TrianglePickSurface, TrianglePickPool, TrianglePickSide, PickableTriangles` | Import |
| `./pick-alpha.js` | `assertAlphaMask, samplePickAlpha` | Import |
| `./primitive-pick.js` | `PrimitivePickGeometry` | Import (type-only) |
| `./pick-data.js` | `PickHit` | Import (type-only) |
| `./pick-alpha.js` | `PickableAlphaMask` | Import (type-only) |
| `./pick-data.js` | `PickHit` | Re-export (type-only) |
| `./pick-alpha.js` | `PickableAlphaMask` | Re-export (type-only) |
| `./triangle-data.js` | `PickableTriangles, TrianglePickSide` | Re-export (type-only) |

**Exports:**
- Interfaces: `PickProvider`, `Pickable`
- Functions: `createPickRay`, `pick`, `pickFromNode`
- Re-exports: `PickHit`, `PickableAlphaMask`, `PickableTriangles`, `TrianglePickSide`

---

### `packages/input/src/mesh-pick.ts` - mesh-pick module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/geometry` | `geometryPrimitiveRange, BufferGeometry` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pick.js` | `Pickable` | Import (type-only) |
| `./static-triangle-index.js` | `StaticTriangleIndex` | Import (type-only) |
| `./triangle-data.js` | `triangleParameter, TrianglePickSurface, TrianglePickSide` | Import |

**Exports:**
- Functions: `createMeshPickable`

---

### `packages/input/src/pick-data.ts` - World-space distance from the ray origin (the near plane) along the ray. Zero when the ray starts inside the box.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./triangle-data.js` | `TrianglePickSurface` | Import (type-only) |

**Exports:**
- Interfaces: `PrimitivePickSurface`, `PickHit`
- Types: `PickPrimitiveKind`

---

### `packages/input/src/index.ts` - Polled key state -- "is W down?" -- which is what `@fourjs/input` most

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./drag.js` | `DragManager` | Re-export |
| `./key-events.js` | `SceneKeyEvent, dispatchKeyEvent` | Re-export |
| `./keyboard-input.js` | `KeyboardInput` | Re-export |
| `./keyboard-state.js` | `KeyboardState` | Re-export |
| `./pick.js` | `createPickRay, pick, pickFromNode` | Re-export |
| `./pointer-events.js` | `CAPTURE_KEY_PREFIX, ScenePointerEvent, dispatchPointerEvent` | Re-export |
| `./pointer-input.js` | `DEFAULT_CLICK_MOVE_THRESHOLD, PointerInput` | Re-export |
| `./propagation.js` | `SceneInputEvent, buildPropagationPath, dispatchThreePhase` | Re-export |
| `./static-triangle-index.js` | `StaticTriangleIndex, TriangleCandidateQuery, StaticMeshContact` | Re-export |
| `./triangle-data.js` | `triangleParameter, TrianglePickPool, TrianglePickSurface, samplePickAttribute` | Re-export |
| `./rectangle-selection.js` | `selectRectangle, SelectionRectangle, RectangleCandidate` | Re-export |
| `./primitive-pick.js` | `createPrimitivePickable, PrimitivePickGeometry, PickPrimitiveData, PickPrimitiveKind, PrimitivePickOptions, PrimitivePickSurface` | Re-export |
| `./fly-controls.js` | `FlyControls, FlightKeyboard, FlightSurface` | Re-export |
| `./transform-controls.js` | `TransformControls, TransformAxis, TransformMode, TransformSpace, TransformControlOptions` | Re-export |
| `./static-box-query.js` | `StaticBoxContact` | Re-export |
| `./first-person-controls.js` | `FirstPersonControls, FirstPersonSurface` | Re-export |
| `./mesh-pick.js` | `createMeshPickable` | Re-export |
| `./wide-line-pick.js` | `createWideLinePickable, WideLinePickOptions` | Re-export |
| `./selection-helper.js` | `SelectionHelper, SelectionElement, SelectionSurface` | Re-export |
| `./worker-canvas-input.js` | `forwardCanvasInput, WorkerCanvasInput, WorkerCanvasInputOptions` | Re-export |
| `./drag.js` | `DragListener, DragManagerOptions` | Re-export (type-only) |
| `./key-events.js` | `KeyDefaultSuppressor, KeyModifiers, SceneKeyEventInit, SceneKeyEventType` | Re-export (type-only) |
| `./keyboard-input.js` | `KeySurface, KeyboardInputOptions, SurfaceKeyEvent, SurfaceKeyListener` | Re-export (type-only) |
| `./pick.js` | `PickHit, Pickable, PickableAlphaMask, PickableTriangles, TrianglePickSide, PickProvider` | Re-export (type-only) |
| `./pointer-events.js` | `PointerDeviceType, PropagatingPointerEventType, ScenePointerEventInit, ScenePointerEventType` | Re-export (type-only) |
| `./pointer-input.js` | `PointerInputOptions, PointerSurface, SurfacePointerEvent, SurfacePointerListener, SurfaceRect` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `DragManager`, `SceneKeyEvent`, `dispatchKeyEvent`, `KeyboardInput`, `KeyboardState`, `createPickRay`, `pick`, `pickFromNode`, `CAPTURE_KEY_PREFIX`, `ScenePointerEvent`, `dispatchPointerEvent`, `DEFAULT_CLICK_MOVE_THRESHOLD`, `PointerInput`, `SceneInputEvent`, `buildPropagationPath`, `dispatchThreePhase`, `StaticTriangleIndex`, `TriangleCandidateQuery`, `StaticMeshContact`, `triangleParameter`, `TrianglePickPool`, `TrianglePickSurface`, `samplePickAttribute`, `selectRectangle`, `SelectionRectangle`, `RectangleCandidate`, `createPrimitivePickable`, `PrimitivePickGeometry`, `PickPrimitiveData`, `PickPrimitiveKind`, `PrimitivePickOptions`, `PrimitivePickSurface`, `FlyControls`, `FlightKeyboard`, `FlightSurface`, `TransformControls`, `TransformAxis`, `TransformMode`, `TransformSpace`, `TransformControlOptions`, `StaticBoxContact`, `FirstPersonControls`, `FirstPersonSurface`, `createMeshPickable`, `createWideLinePickable`, `WideLinePickOptions`, `SelectionHelper`, `SelectionElement`, `SelectionSurface`, `forwardCanvasInput`, `WorkerCanvasInput`, `WorkerCanvasInputOptions`, `DragListener`, `DragManagerOptions`, `KeyDefaultSuppressor`, `KeyModifiers`, `SceneKeyEventInit`, `SceneKeyEventType`, `KeySurface`, `KeyboardInputOptions`, `SurfaceKeyEvent`, `SurfaceKeyListener`, `PickHit`, `Pickable`, `PickableAlphaMask`, `PickableTriangles`, `TrianglePickSide`, `PickProvider`, `PointerDeviceType`, `PropagatingPointerEventType`, `ScenePointerEventInit`, `ScenePointerEventType`, `PointerInputOptions`, `PointerSurface`, `SurfacePointerEvent`, `SurfacePointerListener`, `SurfaceRect`

---

### `packages/input/src/worker-canvas-input.ts` - worker-canvas-input module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./keyboard-input.js` | `SurfaceKeyEvent, SurfaceKeyListener` | Import (type-only) |
| `./pointer-input.js` | `SurfacePointerEvent, SurfacePointerListener, SurfaceRect` | Import (type-only) |

**Exports:**
- Classes: `WorkerCanvasInput`
- Interfaces: `WorkerCanvasInputOptions`
- Functions: `forwardCanvasInput`

---

### `packages/input/src/static-box-query.ts` - static-box-query module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Box3, Triangle, Vector3, boxIntersectsTriangle` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./triangle-data.js` | `PickableTriangles` | Import (type-only) |

**Exports:**
- Classes: `StaticBoxContact`, `StaticBoxQuery`

---

### `packages/input/src/key-events.ts` - Key events and their propagation through the scene graph (§72, §6b,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./propagation.js` | `SceneInputEvent, dispatchThreePhase` | Import |

**Exports:**
- Classes: `SceneKeyEvent`
- Interfaces: `KeyModifiers`, `KeyDefaultSuppressor`, `SceneKeyEventInit`
- Types: `SceneKeyEventType`
- Functions: `dispatchKeyEvent`

---

### `packages/input/src/keyboard-input.ts` - The keyboard source (§72, 2026-08-07, A-10): platform key events in, scene

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node` |
| `@fourjs/core` | `DEV, FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./key-events.js` | `SceneKeyEvent, dispatchKeyEvent, KeyDefaultSuppressor, SceneKeyEventType` | Import |
| `./propagation.js` | `buildPropagationPath` | Import |

**Exports:**
- Classes: `KeyboardInput`
- Interfaces: `SurfaceKeyEvent`, `KeySurface`, `KeyboardInputOptions`
- Types: `SurfaceKeyListener`

---

### `packages/input/src/primitive-pick.ts` - primitive-pick module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Ray, Vector3, Matrix4` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pick-alpha.js` | `assertAlphaMask, samplePickAlpha` | Import |
| `./pick-alpha.js` | `PickableAlphaMask` | Import (type-only) |
| `./pick-data.js` | `PickHit, PickPrimitiveKind, PrimitivePickSurface` | Import (type-only) |
| `./pick-data.js` | `PickPrimitiveKind, PrimitivePickSurface` | Re-export (type-only) |

**Exports:**
- Classes: `PrimitivePickGeometry`
- Interfaces: `CandidateBounds`, `PickPrimitiveData`, `PrimitivePickOptions`
- Functions: `createPrimitivePickable`
- Re-exports: `PickPrimitiveKind`, `PrimitivePickSurface`

---

### `packages/input/src/triangle-data.ts` - Vertex positions, 3 floats per vertex, in the node's local space —

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `rayTriangleParameter, Vector3` |

**Exports:**
- Classes: `TrianglePickSurface`, `TrianglePickPool`
- Interfaces: `PickableTriangles`
- Types: `TrianglePickSide`
- Functions: `validateTriangleDrawRange`, `samplePickAttribute`, `triangleParameter`

---

### `packages/input/src/fly-controls.ts` - fly-controls module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `EventEmitter` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Classes: `FlyControls`
- Types: `FlightKeyboard`, `FlightSurface`

---

### `packages/input/src/pick-alpha.ts` - §71's `"pixel"` strategy for the CPU-resident case (RFC 0005 alternative D,

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Node` |

**Exports:**
- Interfaces: `PickableAlphaMask`
- Functions: `assertAlphaMask`, `samplePickAlpha`

---

### `packages/input/src/pointer-events.ts` - Pointer events and their propagation through the scene graph (§72, §6b).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./propagation.js` | `SceneInputEvent, dispatchThreePhase` | Import |
| `./propagation.js` | `buildPropagationPath` | Re-export |

**Exports:**
- Classes: `ScenePointerEvent`
- Interfaces: `ScenePointerEventInit`
- Types: `PropagatingPointerEventType`, `ScenePointerEventType`, `PointerDeviceType`
- Functions: `dispatchPointerEvent`
- Constants: `CAPTURE_KEY_PREFIX`
- Re-exports: `buildPropagationPath`

---

### `packages/input/src/drag.ts` - Dragging (§72, §120): press a node, move the pointer, get world-space deltas.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Unsubscribe` |
| `@fourjs/math` | `Matrix4, Plane, Quaternion, Ray, Vector3, DepthRange` |
| `@fourjs/scene` | `resolveWorldTransform, Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pick.js` | `createPickRay` | Import |
| `./pointer-events.js` | `ScenePointerEvent` | Import (type-only) |
| `./pointer-input.js` | `PointerInput` | Import (type-only) |

**Exports:**
- Classes: `DragManager`
- Interfaces: `DragManagerOptions`
- Types: `DragListener`

---

### `packages/input/src/static-triangle-index.ts` - A local-space bounding volume hierarchy for picking a static triangle mesh.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Vector3, rayBoxParameter, Box3, CapsuleTriangleContact, Triangle, capsuleTriangleContact, Capsule, Matrix4, OBB` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./static-box-query.js` | `StaticBoxQuery, StaticBoxContact` | Import |
| `./triangle-data.js` | `triangleParameter, validateTriangleDrawRange, PickableTriangles, TrianglePickSurface, TrianglePickSide` | Import |

**Exports:**
- Classes: `StaticMeshContact`, `StaticTriangleIndex`
- Types: `TriangleCandidateQuery`

---

### `packages/input/src/pointer-input.ts` - The pointer source (§72): platform pointer events in, scene pointer events

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, DepthRange` |
| `@fourjs/scene` | `Camera, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./pick.js` | `pick, PickHit, Pickable, PickProvider` | Import |
| `./pointer-events.js` | `ScenePointerEvent, buildPropagationPath, dispatchPointerEvent, PointerDeviceType, PropagatingPointerEventType, ScenePointerEventType` | Import |

**Exports:**
- Classes: `PointerInput`
- Interfaces: `SurfacePointerEvent`, `SurfaceRect`, `PointerSurface`, `PointerInputOptions`
- Types: `SurfacePointerListener`
- Constants: `DEFAULT_CLICK_MOVE_THRESHOLD`

---

<a id="packages-animation-dependencies"></a>

## Packages/animation Dependencies

### `packages/animation/src/three-track-path.ts` - three-track-path module

**Exports:**
- Interfaces: `ThreeTrackPath`
- Functions: `parseThreeTrackPath`, `sanitizeAnimationNodeName`

---

### `packages/animation/src/values.ts` - Value adapters (§16 property bindings, §17 track value types).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector2, Vector3, Vector4, ColorRGBA` |
| `@fourjs/math` | `ColorRGBA` |

**Exports:**
- Interfaces: `ValueAdapter`
- Types: `ValueKind`
- Functions: `discreteAdapterFor`, `detectAdapter`, `equalAnimationValue`
- Constants: `numberAdapter`, `vector2Adapter`, `vector3Adapter`, `vector4Adapter`, `quaternionAdapter`, `colorAdapter`, `booleanAdapter`, `discreteAdapter`
- Re-exports: `ColorRGBA`

---

### `packages/animation/src/tween.ts` - Tweens (§15).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV_WARNING_PREFIX, FourError` |
| `@fourjs/math` | `Quaternion, Vector2, Vector3, Vector4` |
| `@fourjs/scene` | `Node, runOwnedTransformWrite, warnAuthorityConflict` |
| `@fourjs/scene` | `TransformAuthority` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `createBinding, PropertyBinding` | Import |
| `./easing.js` | `resolveEasing, EasingFunction, EasingName` | Import |
| `./values.js` | `detectAdapter, ColorRGBA, ValueAdapter` | Import |

**Exports:**
- Classes: `Tween`
- Interfaces: `TweenProperties`, `PropertyClaim`
- Types: `TweenValue`, `TweenState`
- Functions: `claimProperty`, `releaseProperty`, `requireNonNegativeSeconds`, `isTransformOwner`, `animate`, `tween`
- Constants: `compositeClaim`

---

### `packages/animation/src/target-group.ts` - target-group module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `animationBinding, createBinding, PropertyBinding` | Import |
| `./tween.js` | `claimProperty, releaseProperty, compositeClaim, isTransformOwner, PropertyClaim` | Import |
| `./values.js` | `detectAdapter, ValueAdapter` | Import |

**Exports:**
- Classes: `AnimationTargetGroup`

---

### `packages/animation/src/action.ts` - action module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import (type-only) |

**Exports:**
- Classes: `AnimationAction`
- Types: `ActionLoop`, `AnimationActionEvent`

---

### `packages/animation/src/three-clip-writer.ts` - three-clip-writer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `sampleUuid` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-track-path.js` | `parseThreeTrackPath` | Import |
| `./bezier-track.js` | `BezierKeyframeTrack` | Import |
| `./clip.js` | `AnimationClip` | Import (type-only) |
| `./track.js` | `layoutFor, quaternionHermiteLayout, AnimationTrackLike` | Import |
| `./three-clip.js` | `ThreeAnimationClip` | Import (type-only) |

**Exports:**
- Interfaces: `ThreeClipWriteOptions`, `ThreeTrackRecord`
- Functions: `writeThreeAnimationTrack`, `writeThreeAnimationClip`

---

### `packages/animation/src/clip-tools.ts` - clip-tools module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import |
| `./track.js` | `AnimationTrack, AnimationTrackOptions` | Import |

**Exports:**
- Functions: `findClipByName`, `cloneClip`, `fitClipDuration`, `trimClipToDuration`, `keyframeOrder`, `reorderKeyframeValues`, `trackFromFrames`, `clipFromFrameRange`

---

### `packages/animation/src/timeline.ts` - Timelines (§16).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./tween.js` | `requireNonNegativeSeconds` | Import |

**Exports:**
- Classes: `Timeline`
- Interfaces: `TimelineMarkerOptions`, `TimelineChild`
- Types: `TimelineState`, `TimelineMarkerCallback`, `TimelineEntry`

---

### `packages/animation/src/track.ts` - Animation tracks (§17).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector2, Vector3, Vector4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./values.js` | `ColorRGBA, ValueAdapter, ValueKind` | Import (type-only) |

**Exports:**
- Classes: `AnimationTrack`
- Interfaces: `ComponentLayout`, `AnimationTrackOptions`, `AnimationTrackLike`
- Types: `InterpolationMode`
- Functions: `layoutFor`
- Constants: `quaternionHermiteLayout`

---

### `packages/animation/src/three-clip.ts` - three-clip module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector2, Vector3, Vector4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./three-track-path.js` | `parseThreeTrackPath` | Import |
| `./binding.js` | `bindingSegments` | Import |
| `./clip.js` | `AnimationClip` | Import |
| `./track.js` | `AnimationTrack, AnimationTrackLike` | Import |
| `./smooth-track.js` | `createSmoothTrack` | Import |
| `./bezier-track.js` | `BezierKeyframeTrack` | Import |
| `./values.js` | `booleanAdapter, colorAdapter, discreteAdapter, numberAdapter, quaternionAdapter, vector2Adapter, vector3Adapter, vector4Adapter, ValueAdapter` | Import |

**Exports:**
- Interfaces: `ThreeAnimationClip`, `ThreeAnimationOptions`
- Functions: `flattenThreeKeyframes`, `parseThreeAnimationClip`

---

### `packages/animation/src/bezier-track.ts` - bezier-track module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./track.js` | `AnimationTrack, layoutFor, quaternionHermiteLayout, AnimationTrackOptions, ComponentLayout` | Import |
| `./values.js` | `ValueAdapter` | Import (type-only) |

**Exports:**
- Classes: `BezierKeyframeTrack`
- Interfaces: `BezierKeyframeOptions`
- Functions: `sampleBezierComponent`

---

### `packages/animation/src/clip-group.ts` - clip-group module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `bindClipTrack, PropertyBinding` | Import |
| `./clip.js` | `AnimationClip` | Import (type-only) |

**Exports:**
- Classes: `AnimationClipGroup`

---

### `packages/animation/src/additive-clip.ts` - additive-clip module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import |
| `./bezier-track.js` | `BezierKeyframeTrack` | Import |
| `./track.js` | `AnimationTrack, layoutFor, AnimationTrackLike` | Import |

**Exports:**
- Functions: `makeAdditiveClip`

---

### `packages/animation/src/binding.ts` - Property bindings (§16).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import (type-only) |
| `./track.js` | `AnimationTrackLike` | Import (type-only) |
| `./values.js` | `detectAdapter, numberAdapter, ValueAdapter` | Import |

**Exports:**
- Interfaces: `PropertyBinding`, `AnimationBindingTarget`
- Functions: `bindingSegments`, `createBinding`, `bindPropertySegments`, `createArrayElementBinding`, `bindClipTrack`
- Constants: `animationBinding`

---

### `packages/animation/src/packed-interpolant.ts` - packed-interpolant module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./bezier-track.js` | `sampleBezierComponent` | Import |
| `./smooth-track.js` | `SmoothTrackEnding` | Import (type-only) |

**Exports:**
- Classes: `PackedKeyframeInterpolant`
- Interfaces: `PackedInterpolationOptions`
- Types: `PackedSample`

---

### `packages/animation/src/controller.ts` - §18 animation state machines — {@link AnimationController}.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/scene` | `Node, runOwnedTransformWrite, warnAuthorityConflict` |
| `@fourjs/scene` | `TransformAuthority` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./animation-system.js` | `Advanceable` | Import (type-only) |
| `./blend-tree.js` | `isBlendTree, locateBlend1D, locateBlend2D, Blend2DRank, BlendTree` | Import |
| `./binding.js` | `createBinding, PropertyBinding` | Import |
| `./clip.js` | `AnimationClip` | Import |
| `./mixer.js` | `AnimationEventListener` | Import (type-only) |
| `./track.js` | `AnimationTrackLike` | Import (type-only) |
| `./tween.js` | `claimProperty, isTransformOwner, releaseProperty, requireNonNegativeSeconds, PropertyClaim` | Import |
| `./values.js` | `detectAdapter, ValueAdapter` | Import |
| `./when.js` | `compileWhenExpression` | Import |
| `./blend-tree.js` | `BlendTree, BlendTree1D, BlendTree2D, BlendTree1DPoint, BlendTree2DPoint` | Re-export (type-only) |

**Exports:**
- Classes: `AnimationController`
- Interfaces: `AnimationStateOptions`, `NumericCondition`, `BooleanCondition`, `TriggerCondition`, `AnimationTransition`, `AnimationControllerParameters`, `AnimationControllerOptions`, `ControllerAdvanceOptions`
- Types: `ControllerPlaybackState`, `AnimationStateInput`, `NumericComparison`, `TransitionCondition`, `TransitionWhen`, `StateChangeListener`
- Constants: `ANY_STATE`
- Re-exports: `BlendTree`, `BlendTree1D`, `BlendTree2D`, `BlendTree1DPoint`, `BlendTree2DPoint`

---

### `packages/animation/src/animation-system.ts` - The fixed-step animation system (§39 step 3, plan decision P4-1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/motion` | `PRIORITY_ANIMATION_TARGETS, FixedUpdateContext, SimulationSystem` |

**Exports:**
- Classes: `AnimationSystem`
- Interfaces: `Advanceable`, `AnimationSystemOptions`
- Types: `AnimationPlaybackState`

---

### `packages/animation/src/optimize-clip.ts` - optimize-clip module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import |
| `./track.js` | `AnimationTrack, AnimationTrackLike` | Import |
| `./values.js` | `booleanAdapter, colorAdapter, discreteAdapter, numberAdapter, quaternionAdapter, vector2Adapter, vector3Adapter, vector4Adapter, equalAnimationValue, ValueAdapter` | Import |

**Exports:**
- Functions: `optimizeClip`

---

### `packages/animation/src/index.ts` - `@fourjs/animation` — the public surface of the animation pillar (Part III).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./animation-system.js` | `AnimationSystem` | Re-export |
| `./binding.js` | `createArrayElementBinding, createBinding` | Re-export |
| `./clip.js` | `AnimationClip, subclip` | Re-export |
| `./clip-group.js` | `AnimationClipGroup` | Re-export |
| `./blend-tree.js` | `isBlendTree` | Re-export |
| `./controller.js` | `ANY_STATE, AnimationController` | Re-export |
| `./layer-stack.js` | `AnimationLayerStack` | Re-export |
| `./easing.js` | `BACK_OVERSHOOT, BACK_OVERSHOOT_IN_OUT, BOUNCE_AMPLITUDE, BOUNCE_SEGMENT_DIVISOR, EASINGS, EASING_NAMES, ELASTIC_AMPLITUDE, ELASTIC_PERIOD, ELASTIC_PERIOD_IN_OUT, SPRING_DAMPING_RATIO, SPRING_OSCILLATIONS, backIn, backInOut, backOut, bounceIn, bounceInOut, bounceOut, circularIn, circularInOut, circularOut, cubicIn, cubicInOut, cubicOut, elasticIn, elasticInOut, elasticOut, exponentialIn, exponentialInOut, exponentialOut, linear, quadraticIn, quadraticInOut, quadraticOut, quarticIn, quarticInOut, quarticOut, quinticIn, quinticInOut, quinticOut, resolveEasing, sineIn, sineInOut, sineOut, springIn, springInOut, springOut` | Re-export |
| `./mixer.js` | `AnimationMixer` | Re-export |
| `./timeline.js` | `Timeline` | Re-export |
| `./track.js` | `AnimationTrack` | Re-export |
| `./tween.js` | `Tween, animate, tween` | Re-export |
| `./when.js` | `compileWhenExpression` | Re-export |
| `./values.js` | `booleanAdapter, colorAdapter, detectAdapter, discreteAdapter, discreteAdapterFor, numberAdapter, quaternionAdapter, vector2Adapter, vector3Adapter, vector4Adapter` | Re-export |
| `./optimize-clip.js` | `optimizeClip` | Re-export |
| `./additive-clip.js` | `makeAdditiveClip` | Re-export |
| `./morph-sequence.js` | `createMorphSequenceClip, createNamedMorphClips, MorphSequenceOptions` | Re-export |
| `./bezier-track.js` | `BezierKeyframeTrack, BezierKeyframeOptions` | Re-export |
| `./action-mixer.js` | `AnimationActionMixer` | Re-export |
| `./action.js` | `AnimationAction, ActionLoop, AnimationActionEvent` | Re-export |
| `./smooth-track.js` | `createSmoothTrack, SmoothTrackEnding` | Re-export |
| `./clip-json.js` | `serializeAnimationClip, parseAnimationClip, AnimationTrackCodec` | Re-export |
| `./binding.js` | `animationBinding, AnimationBindingTarget` | Re-export |
| `./scene-target.js` | `SceneAnimationTarget, findAnimationNode` | Re-export |
| `./target-group.js` | `AnimationTargetGroup` | Re-export |
| `./clip-tools.js` | `findClipByName, cloneClip, fitClipDuration, trimClipToDuration, clipFromFrameRange, keyframeOrder, reorderKeyframeValues, trackFromFrames` | Re-export |
| `./three-clip.js` | `parseThreeAnimationClip, flattenThreeKeyframes, ThreeAnimationOptions, ThreeAnimationClip` | Re-export |
| `./euler-binding.js` | `setAnimationEulerRotation` | Re-export |
| `./packed-interpolant.js` | `PackedInterpolant, PackedKeyframeInterpolant, PackedSample, PackedInterpolationOptions` | Re-export |
| `./property-sample-mixer.js` | `PropertySampleMixer` | Re-export |
| `./three-track-path.js` | `parseThreeTrackPath, sanitizeAnimationNodeName, ThreeTrackPath` | Re-export |
| `./three-clip-writer.js` | `writeThreeAnimationClip, writeThreeAnimationTrack, ThreeClipWriteOptions, ThreeTrackRecord` | Re-export |
| `./procedural-clips.js` | `createRotationClip, createScaleAxisClip, createVisibilityClip, createMaterialColorClip, createShakeClip, createPulsationClip` | Re-export |
| `./animation-system.js` | `Advanceable, AnimationPlaybackState, AnimationSystemOptions` | Re-export (type-only) |
| `./binding.js` | `PropertyBinding` | Re-export (type-only) |
| `./clip.js` | `AnimationClipOptions, AnimationEvent, AnimationEventVisitor, TrackSampleSink` | Re-export (type-only) |
| `./blend-tree.js` | `BlendTree, BlendTree1D, BlendTree1DPoint, BlendTree2D, BlendTree2DPoint` | Re-export (type-only) |
| `./controller.js` | `AnimationControllerOptions, AnimationControllerParameters, AnimationStateInput, AnimationStateOptions, AnimationTransition, BooleanCondition, ControllerAdvanceOptions, ControllerPlaybackState, NumericComparison, NumericCondition, StateChangeListener, TransitionCondition, TransitionWhen, TriggerCondition` | Re-export (type-only) |
| `./layer-stack.js` | `AnimationLayer, AnimationLayerStackOptions` | Re-export (type-only) |
| `./easing.js` | `EasingFunction, EasingName` | Re-export (type-only) |
| `./mixer.js` | `AnimationEventListener, MixerPlayOptions, MixerRootMotionOptions, MixerState` | Re-export (type-only) |
| `./timeline.js` | `TimelineChild, TimelineEntry, TimelineMarkerCallback, TimelineMarkerOptions, TimelineState` | Re-export (type-only) |
| `./track.js` | `AnimationTrackLike, AnimationTrackOptions, InterpolationMode` | Re-export (type-only) |
| `./tween.js` | `TweenProperties, TweenState, TweenValue` | Re-export (type-only) |
| `./when.js` | `WhenParameterLookup` | Re-export (type-only) |
| `./values.js` | `ColorRGBA, ValueAdapter, ValueKind` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `AnimationSystem`, `createArrayElementBinding`, `createBinding`, `AnimationClip`, `subclip`, `AnimationClipGroup`, `isBlendTree`, `ANY_STATE`, `AnimationController`, `AnimationLayerStack`, `BACK_OVERSHOOT`, `BACK_OVERSHOOT_IN_OUT`, `BOUNCE_AMPLITUDE`, `BOUNCE_SEGMENT_DIVISOR`, `EASINGS`, `EASING_NAMES`, `ELASTIC_AMPLITUDE`, `ELASTIC_PERIOD`, `ELASTIC_PERIOD_IN_OUT`, `SPRING_DAMPING_RATIO`, `SPRING_OSCILLATIONS`, `backIn`, `backInOut`, `backOut`, `bounceIn`, `bounceInOut`, `bounceOut`, `circularIn`, `circularInOut`, `circularOut`, `cubicIn`, `cubicInOut`, `cubicOut`, `elasticIn`, `elasticInOut`, `elasticOut`, `exponentialIn`, `exponentialInOut`, `exponentialOut`, `linear`, `quadraticIn`, `quadraticInOut`, `quadraticOut`, `quarticIn`, `quarticInOut`, `quarticOut`, `quinticIn`, `quinticInOut`, `quinticOut`, `resolveEasing`, `sineIn`, `sineInOut`, `sineOut`, `springIn`, `springInOut`, `springOut`, `AnimationMixer`, `Timeline`, `AnimationTrack`, `Tween`, `animate`, `tween`, `compileWhenExpression`, `booleanAdapter`, `colorAdapter`, `detectAdapter`, `discreteAdapter`, `discreteAdapterFor`, `numberAdapter`, `quaternionAdapter`, `vector2Adapter`, `vector3Adapter`, `vector4Adapter`, `optimizeClip`, `makeAdditiveClip`, `createMorphSequenceClip`, `createNamedMorphClips`, `MorphSequenceOptions`, `BezierKeyframeTrack`, `BezierKeyframeOptions`, `AnimationActionMixer`, `AnimationAction`, `ActionLoop`, `AnimationActionEvent`, `createSmoothTrack`, `SmoothTrackEnding`, `serializeAnimationClip`, `parseAnimationClip`, `AnimationTrackCodec`, `animationBinding`, `AnimationBindingTarget`, `SceneAnimationTarget`, `findAnimationNode`, `AnimationTargetGroup`, `findClipByName`, `cloneClip`, `fitClipDuration`, `trimClipToDuration`, `clipFromFrameRange`, `keyframeOrder`, `reorderKeyframeValues`, `trackFromFrames`, `parseThreeAnimationClip`, `flattenThreeKeyframes`, `ThreeAnimationOptions`, `ThreeAnimationClip`, `setAnimationEulerRotation`, `PackedInterpolant`, `PackedKeyframeInterpolant`, `PackedSample`, `PackedInterpolationOptions`, `PropertySampleMixer`, `parseThreeTrackPath`, `sanitizeAnimationNodeName`, `ThreeTrackPath`, `writeThreeAnimationClip`, `writeThreeAnimationTrack`, `ThreeClipWriteOptions`, `ThreeTrackRecord`, `createRotationClip`, `createScaleAxisClip`, `createVisibilityClip`, `createMaterialColorClip`, `createShakeClip`, `createPulsationClip`, `Advanceable`, `AnimationPlaybackState`, `AnimationSystemOptions`, `PropertyBinding`, `AnimationClipOptions`, `AnimationEvent`, `AnimationEventVisitor`, `TrackSampleSink`, `BlendTree`, `BlendTree1D`, `BlendTree1DPoint`, `BlendTree2D`, `BlendTree2DPoint`, `AnimationControllerOptions`, `AnimationControllerParameters`, `AnimationStateInput`, `AnimationStateOptions`, `AnimationTransition`, `BooleanCondition`, `ControllerAdvanceOptions`, `ControllerPlaybackState`, `NumericComparison`, `NumericCondition`, `StateChangeListener`, `TransitionCondition`, `TransitionWhen`, `TriggerCondition`, `AnimationLayer`, `AnimationLayerStackOptions`, `EasingFunction`, `EasingName`, `AnimationEventListener`, `MixerPlayOptions`, `MixerRootMotionOptions`, `MixerState`, `TimelineChild`, `TimelineEntry`, `TimelineMarkerCallback`, `TimelineMarkerOptions`, `TimelineState`, `AnimationTrackLike`, `AnimationTrackOptions`, `InterpolationMode`, `TweenProperties`, `TweenState`, `TweenValue`, `WhenParameterLookup`, `ColorRGBA`, `ValueAdapter`, `ValueKind`

---

### `packages/animation/src/morph-sequence.ts` - morph-sequence module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import |
| `./track.js` | `AnimationTrack` | Import |
| `./values.js` | `numberAdapter` | Import |

**Exports:**
- Interfaces: `MorphSequenceOptions`
- Functions: `createMorphSequenceClip`, `createNamedMorphClips`

---

### `packages/animation/src/easing.ts` - Easing functions (§15).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Exports:**
- Types: `EasingFunction`, `EasingName`
- Functions: `resolveEasing`
- Constants: `BACK_OVERSHOOT`, `BACK_OVERSHOOT_IN_OUT`, `BOUNCE_AMPLITUDE`, `BOUNCE_SEGMENT_DIVISOR`, `ELASTIC_AMPLITUDE`, `ELASTIC_PERIOD`, `ELASTIC_PERIOD_IN_OUT`, `SPRING_DAMPING_RATIO`, `SPRING_OSCILLATIONS`, `linear`, `quadraticIn`, `quadraticOut`, `quadraticInOut`, `cubicIn`, `cubicOut`, `cubicInOut`, `quarticIn`, `quarticOut`, `quarticInOut`, `quinticIn`, `quinticOut`, `quinticInOut`, `sineIn`, `sineOut`, `sineInOut`, `exponentialIn`, `exponentialOut`, `exponentialInOut`, `circularIn`, `circularOut`, `circularInOut`, `backIn`, `backOut`, `backInOut`, `bounceOut`, `bounceIn`, `bounceInOut`, `elasticIn`, `elasticOut`, `elasticInOut`, `springOut`, `springIn`, `springInOut`, `EASINGS`, `EASING_NAMES`

---

### `packages/animation/src/layer-stack.ts` - Layered / additive animation (PH-9, §18, §100).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/scene` | `Node, runOwnedTransformWrite, warnAuthorityConflict` |
| `@fourjs/scene` | `TransformAuthority` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./animation-system.js` | `Advanceable` | Import (type-only) |
| `./binding.js` | `createBinding, PropertyBinding` | Import |
| `./controller.js` | `AnimationController, ControllerPlaybackState` | Import (type-only) |
| `./tween.js` | `claimProperty, isTransformOwner, releaseProperty, requireNonNegativeSeconds, PropertyClaim` | Import |
| `./values.js` | `detectAdapter, ValueAdapter` | Import |

**Exports:**
- Classes: `AnimationLayerStack`
- Interfaces: `AnimationLayer`, `AnimationLayerStackOptions`

---

### `packages/animation/src/euler-binding.ts` - euler-binding module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Euler, Quaternion, Vector3, EulerOrder` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `PropertyBinding` | Import (type-only) |
| `./values.js` | `discreteAdapter, numberAdapter, vector3Adapter, ValueAdapter` | Import |

**Exports:**
- Functions: `setAnimationEulerRotation`, `eulerBinding`

---

### `packages/animation/src/property-sample-mixer.ts` - property-sample-mixer module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `PropertyBinding` | Import (type-only) |
| `./track.js` | `layoutFor` | Import |
| `./values.js` | `equalAnimationValue, ValueAdapter` | Import |

**Exports:**
- Classes: `PropertySampleMixer`
- Functions: `mixPropertySamples`

---

### `packages/animation/src/clip-json.ts` - clip-json module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector2, Vector3, Vector4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip, AnimationEvent` | Import |
| `./bezier-track.js` | `BezierKeyframeTrack` | Import |
| `./track.js` | `AnimationTrack, AnimationTrackLike` | Import |
| `./values.js` | `booleanAdapter, colorAdapter, discreteAdapter, numberAdapter, quaternionAdapter, vector2Adapter, vector3Adapter, vector4Adapter, ValueAdapter, ValueKind` | Import |

**Exports:**
- Interfaces: `AnimationTrackCodec`
- Functions: `serializeAnimationClip`, `parseAnimationClip`

---

### `packages/animation/src/when.ts` - Optional `when` string sugar for {@link ./controller.js#AnimationTransition}

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./controller.js` | `NumericComparison, TransitionCondition` | Import (type-only) |

**Exports:**
- Interfaces: `WhenParameterLookup`
- Functions: `compileWhenExpression`

---

### `packages/animation/src/mixer.ts` - The clip player (§17 clips, §16 playback semantics, §107 "playback controls").

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `Node, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict` |
| `@fourjs/scene` | `TransformAuthority` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `bindClipTrack, PropertyBinding` | Import |
| `./clip.js` | `AnimationClip, AnimationEvent, TrackSampleSink` | Import (type-only) |
| `./track.js` | `AnimationTrackLike` | Import (type-only) |
| `./tween.js` | `claimProperty, isTransformOwner, releaseProperty, requireNonNegativeSeconds, PropertyClaim` | Import |

**Exports:**
- Classes: `AnimationMixer`
- Interfaces: `MixerRootMotionOptions`, `MixerPlayOptions`
- Types: `MixerState`, `AnimationEventListener`

---

### `packages/animation/src/blend-tree.ts` - Blend trees for {@link ./controller.js#AnimationController} (PH-9, §18).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import (type-only) |

**Exports:**
- Interfaces: `BlendTree1DPoint`, `BlendTree2DPoint`, `BlendTree1D`, `BlendTree2D`, `Blend2DRank`
- Types: `BlendTree`
- Functions: `isBlendTree`, `locateBlend1D`, `locateBlend2D`

---

### `packages/animation/src/smooth-track.ts` - smooth-track module

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./track.js` | `AnimationTrack, layoutFor, AnimationTrackOptions` | Import |

**Exports:**
- Types: `SmoothTrackEnding`
- Functions: `createSmoothTrack`

---

### `packages/animation/src/procedural-clips.ts` - procedural-clips module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Quaternion, Vector3, ColorRGBA` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip.js` | `AnimationClip` | Import |
| `./track.js` | `AnimationTrack` | Import |
| `./values.js` | `booleanAdapter, colorAdapter, numberAdapter, quaternionAdapter, vector3Adapter` | Import |

**Exports:**
- Functions: `createShakeClip`, `createPulsationClip`, `createRotationClip`, `createScaleAxisClip`, `createVisibilityClip`, `createMaterialColorClip`

---

### `packages/animation/src/action-mixer.ts` - action-mixer module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip-tools.js` | `findClipByName` | Import |
| `./property-sample-mixer.js` | `mixPropertySamples` | Import |
| `./action.js` | `AnimationAction, AnimationActionEvent` | Import |
| `./binding.js` | `bindClipTrack, PropertyBinding` | Import |
| `./clip.js` | `AnimationClip` | Import (type-only) |
| `./track.js` | `AnimationTrackLike` | Import (type-only) |
| `./tween.js` | `claimProperty, releaseProperty, isTransformOwner, PropertyClaim` | Import |
| `./values.js` | `ValueAdapter` | Import (type-only) |

**Exports:**
- Classes: `AnimationActionMixer`

---

### `packages/animation/src/scene-target.ts` - scene-target module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/scene` | `Node, MorphWeights, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./binding.js` | `animationBinding, bindingSegments, bindPropertySegments, PropertyBinding` | Import |
| `./euler-binding.js` | `eulerBinding` | Import |
| `./tween.js` | `isTransformOwner` | Import |
| `./values.js` | `ValueAdapter` | Import (type-only) |

**Exports:**
- Classes: `SceneAnimationTarget`
- Functions: `findAnimationNode`

---

### `packages/animation/src/clip.ts` - Animation clips (§17).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./track.js` | `AnimationTrackLike` | Import (type-only) |

**Exports:**
- Classes: `AnimationClip`
- Interfaces: `AnimationEvent`, `TrackSampleSink`, `AnimationClipOptions`
- Types: `AnimationEventVisitor`
- Functions: `subclip`

---

<a id="packages-render-svg-dependencies"></a>

## Packages/render svg Dependencies

### `packages/render-svg/src/scene-elements.ts` - scene-elements module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4` |
| `@fourjs/render` | `viewLayerMask, Renderer` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./svg-surface.js` | `SvgElement, SvgElementFactory` | Import (type-only) |

**Exports:**
- Interfaces: `SvgSceneElementOptions`, `SceneElement`, `ProjectedElement`
- Types: `SvgSceneElementFactory`
- Functions: `projectElements`

---

### `packages/render-svg/src/svg-surface.ts` - The structural `<svg>` root: an element that also reaches a factory through

**Exports:**
- Interfaces: `SvgElement`, `SvgElementFactory`, `SvgSurface`

---

### `packages/render-svg/src/face-lighting.ts` - face-lighting module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Vector3, Matrix4` |
| `@fourjs/render` | `createSceneLights, EXTRA_DIRECTIONAL_FLAG` |

**Exports:**
- Classes: `FaceLighting`

---

### `packages/render-svg/src/index.ts` - Package entry point for @fourjs/render-svg (re-exports 16 symbols)

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./register.js` | `isSvgSupported, registerSvgRenderer` | Re-export |
| `./svg-renderer.js` | `SVG_NAMESPACE, SvgRenderer, isSvgSurface` | Re-export |
| `./scene-projector.js` | `projectScene` | Re-export |
| `./svg-renderer.js` | `SvgLineStyle, SvgWireframeStyle` | Re-export (type-only) |
| `./scene-elements.js` | `SvgSceneElementFactory, SvgSceneElementOptions` | Re-export (type-only) |
| `./svg-surface.js` | `SvgElement, SvgElementFactory, SvgSurface` | Re-export (type-only) |
| `./scene-projector.js` | `ProjectedPrimitive, SceneProjection, SceneProjectionOptions` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `isSvgSupported`, `registerSvgRenderer`, `SVG_NAMESPACE`, `SvgRenderer`, `isSvgSurface`, `projectScene`, `SvgLineStyle`, `SvgWireframeStyle`, `SvgSceneElementFactory`, `SvgSceneElementOptions`, `SvgElement`, `SvgElementFactory`, `SvgSurface`, `ProjectedPrimitive`, `SceneProjection`, `SceneProjectionOptions`

---

### `packages/render-svg/src/scene-projector.ts` - scene-projector module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix3, Matrix4, Vector2, Vector3, Vector4` |
| `@fourjs/render` | `buildRenderList, buildUnculledViewRenderList, collectUnshadowedSceneLights, createSceneLights, isViewMirrored, renderItemFace, viewLayerMask, Renderer, RenderItem, SceneLights` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clip-polygon.js` | `clipDepthPlane, clipLineDepth` | Import |

**Exports:**
- Interfaces: `ProjectedPrimitive`, `SceneProjection`, `SceneProjectionOptions`
- Functions: `projectScene`

---

### `packages/render-svg/src/register.ts` - This backend's opt-in to §62's renderer registry — the mirror of

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/render` | `registerRenderer, RendererOptions, RendererRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./svg-renderer.js` | `SvgRenderer, isSvgSurface` | Import |

**Exports:**
- Functions: `isSvgSupported`, `registerSvgRenderer`

---

### `packages/render-svg/src/svg-renderer.ts` - The SVG backend (§62 rung `svg`) — a retained-mode vector renderer.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `DEV, EventEmitter, FourError, devWarnOnce` |
| `@fourjs/math` | `Matrix4, linearToSrgb` |
| `@fourjs/render` | `getSceneBackgroundColor, collectUnshadowedSceneLights, viewLayerMask, buildInterpolatedRenderList, buildRenderList, buildUnculledViewRenderList, RenderInterpolation, RenderItem, RenderStatistics, RenderTarget, Renderer, RendererCapabilities, RendererEventMap, RendererOptions` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./scene-elements.js` | `projectElements, SceneElement, ProjectedElement, SvgSceneElementFactory, SvgSceneElementOptions` | Import |
| `./svg-surface.js` | `SvgElement, SvgSurface` | Import (type-only) |
| `./face-lighting.js` | `FaceLighting` | Import |
| `./clip-polygon.js` | `clipDepthPlane, clipLineDepth, clipVertices` | Import |

**Exports:**
- Classes: `SvgRenderer`
- Interfaces: `SvgLineStyle`, `SvgWireframeStyle`
- Functions: `isSvgSurface`
- Constants: `SVG_NAMESPACE`

---

### `packages/render-svg/src/clip-polygon.ts` - clip-polygon module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector4` |

**Exports:**
- Functions: `clipVertices`, `clipDepthPlane`, `clipLineDepth`

---

<a id="packages-motion-dependencies"></a>

## Packages/motion Dependencies

### `packages/motion/src/integrators.ts` - Numerical integrators (§38).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Types: `Integrator`, `IntegratorState`, `AccelerationFn`, `IntegratorFn`
- Constants: `explicitEuler`, `semiImplicitEuler`, `velocityVerlet`, `rk2`, `rk4`, `INTEGRATORS`, `DEFAULT_INTEGRATOR`

---

### `packages/motion/src/clock.ts` - Clock and time domains (§9).

**Exports:**
- Interfaces: `TimeState`, `TimeStateOptions`
- Types: `ReadonlyTimeState`, `Clock`, `ReadonlyClock`
- Functions: `createTimeState`, `copyTimeState`, `assertFixedDeltaTime`, `assertTimeScale`
- Constants: `DEFAULT_FIXED_DELTA_TIME`, `DEFAULT_MAXIMUM_SUB_STEPS`

---

### `packages/motion/src/serializers.ts` - The §79 serializers for this package's components (PH-17, 2026-08-06;

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `JsonValue` |
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-rigs.js` | `DEFAULT_ORBIT_MIN_DISTANCE, DEFAULT_ORBIT_PITCH_LIMIT, FollowRig, OrbitRig` | Import |
| `./camera-shake.js` | `CameraShake` | Import |
| `./character-controller.js` | `CharacterController, DEFAULT_CHARACTER_GRAVITY, DEFAULT_FIRST_PERSON_PITCH_LIMIT, FirstPersonLook` | Import |
| `./constraints.js` | `LookAtConstraint` | Import |
| `./kinematic-controller.js` | `KinematicController` | Import |
| `./motion-component.js` | `MotionComponent` | Import |
| `./rig-target.js` | `RigTarget` | Import (type-only) |
| `./spring-damper.js` | `SpringDamper` | Import |

**Exports:**
- Interfaces: `ComponentSerializerShape`
- Constants: `MOTION_COMPONENT_SERIALIZER`, `KINEMATIC_CONTROLLER_SERIALIZER`, `ORBIT_RIG_SERIALIZER`, `FOLLOW_RIG_SERIALIZER`, `LOOK_AT_CONSTRAINT_SERIALIZER`, `CHARACTER_CONTROLLER_SERIALIZER`, `FIRST_PERSON_LOOK_SERIALIZER`, `CAMERA_SHAKE_SERIALIZER`

---

### `packages/motion/src/spatial-hash.ts` - Uniform-grid spatial hash for radius neighbour queries (§12 flocking, §36

**Exports:**
- Classes: `SpatialHash`
- Interfaces: `SpatialHashOptions`, `SpatialHashEntry`

---

### `packages/motion/src/capabilities.ts` - This package's §81 capability token (RFC 0002; declared here since

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `defineCapability` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./systems.js` | `SystemRegistry` | Import (type-only) |
| `./path-planning.js` | `PathPlannerRegistry` | Import (type-only) |

**Exports:**
- Constants: `SIMULATION_SYSTEMS`, `PATH_PLANNERS`

---

### `packages/motion/src/steering.ts` - Steering behaviours and flocking (§12 "steering behaviours", §111), plan

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path-planning.js` | `PlannedPath` | Import (type-only) |
| `./prediction.js` | `interceptTime` | Import |
| `./random.js` | `SeededRandom` | Import (type-only) |

**Exports:**
- Classes: `WanderState`, `SteeringAgent`
- Interfaces: `SteeringNeighbor`, `SteeringContext`, `WanderStateOptions`, `SteeringAgentOptions`, `WaypointCursor`, `FollowWaypointsOptions`
- Functions: `truncate`, `seek`, `flee`, `arrive`, `pursue`, `evade`, `wander`, `wanderSpherical`, `separation`, `cohesion`, `alignment`, `followWaypoints`

---

### `packages/motion/src/camera-shake.ts` - §44 camera shake: an additive pose offset driven by interpolated value

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Component, ComponentHost` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./random.js` | `SeededRandom` | Import |
| `./rig-target.js` | `placeAtWorldPosition, worldPositionOf` | Import |

**Exports:**
- Classes: `CameraShake`
- Interfaces: `CameraShakeOptions`

---

### `packages/motion/src/kinematic-controller.ts` - Kinematic motion (§12) — the {@link KinematicController} component and the

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Component, ComponentHost` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict, Node, Transform` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./character-controller.js` | `CharacterController, FirstPersonLook` | Import |
| `./systems.js` | `PRIORITY_KINEMATICS, FixedUpdateContext, SimulationSystem` | Import |
| `./trajectories.js` | `Trajectory` | Import (type-only) |

**Exports:**
- Classes: `KinematicController`, `KinematicSystem`
- Interfaces: `MoveOptions`, `RotateOptions`, `PathFollowOptions`, `KinematicSystemOptions`
- Constants: `KINEMATIC_COMPLETION_TOLERANCE`

---

### `packages/motion/src/motion-component.ts` - `MotionComponent` (§11) and the system that advances it (§39 step 4).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Component, ComponentHost` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./systems.js` | `PRIORITY_KINEMATICS, FixedUpdateContext, SimulationSystem` | Import |

**Exports:**
- Classes: `MotionComponent`, `MotionSystem`
- Interfaces: `MotionComponentOptions`, `MotionSystemOptions`

---

### `packages/motion/src/trajectories.ts` - Trajectory system (§13).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Classes: `LinearTrajectory`, `ParabolicTrajectory`, `BallisticTrajectory`, `CircularTrajectory`, `EllipticalTrajectory`, `CubicBezierTrajectory`, `CatmullRomTrajectory`, `DampedSpringTrajectory`, `ParametricTrajectory`
- Interfaces: `Trajectory`, `LinearTrajectoryOptions`, `ParabolicTrajectoryOptions`, `BallisticTrajectoryOptions`, `CircularTrajectoryOptions`, `EllipticalTrajectoryOptions`, `QuadraticBezierTrajectoryOptions`, `CubicBezierTrajectoryOptions`, `CatmullRomTrajectoryOptions`, `DampedSpringTrajectoryOptions`, `ParametricTrajectoryOptions`
- Constants: `CENTRAL_DIFFERENCE_STEP`, `DEFAULT_BALLISTIC_ACCELERATION_Y`

---

### `packages/motion/src/ccd-pose.ts` - ccd-pose module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Quaternion, Vector3` |
| `@fourjs/scene` | `beginOwnedTransformWrite, endOwnedTransformWrite, resolveWorldTransform, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./ccd-joint-rotation.js` | `constrainCCDRotation, CCDRotationBounds` | Import |

**Exports:**
- Interfaces: `CCDPoseLink`
- Functions: `solveCCDPose`

---

### `packages/motion/src/camera-rigs.ts` - §44 camera rigs: {@link OrbitRig} (orbit) and {@link FollowRig} (follow target

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Component, ComponentHost` |
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./rig-target.js` | `placeAtWorldPosition, resolveTargetPosition, worldPositionOf, RigTarget` | Import |
| `./spring-damper.js` | `SpringDamper, SpringDamperVector3Result` | Import (type-only) |

**Exports:**
- Classes: `OrbitRig`, `FollowRig`
- Interfaces: `OrbitRigOptions`, `FollowRigOptions`
- Types: `FollowFrame`
- Constants: `DEFAULT_ORBIT_PITCH_LIMIT`, `DEFAULT_ORBIT_MIN_DISTANCE`

---

### `packages/motion/src/random.ts` - `SeededRandom`'s original home (WP-8.2), now a re-export of `@fourjs/core`.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `SeededRandom` |

**Exports:**
- Re-exports: `SeededRandom`

---

### `packages/motion/src/index.ts` - §81's motion-side capability token (RFC 0002), declared by the package that

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `computePathFrames, PathFrames` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./capabilities.js` | `SIMULATION_SYSTEMS` | Re-export |
| `./camera-rigs.js` | `DEFAULT_ORBIT_PITCH_LIMIT, FollowRig, OrbitRig` | Re-export |
| `./camera-shake.js` | `CameraShake` | Re-export |
| `./character-controller.js` | `CharacterController, DEFAULT_CHARACTER_GRAVITY, DEFAULT_FIRST_PERSON_PITCH_LIMIT, FirstPersonLook` | Re-export |
| `./clock.js` | `DEFAULT_FIXED_DELTA_TIME, DEFAULT_MAXIMUM_SUB_STEPS, assertFixedDeltaTime, assertTimeScale, copyTimeState, createTimeState` | Re-export |
| `./constraints.js` | `ConstraintSystem, LookAtConstraint` | Re-export |
| `./ik.js` | `DEFAULT_IK_MAX_ITERATIONS, DEFAULT_IK_TOLERANCE, createTwoBoneIKSolution, solveCCD, solveFABRIK, solveTwoBoneIK` | Re-export |
| `./integrators.js` | `DEFAULT_INTEGRATOR, INTEGRATORS, explicitEuler, rk2, rk4, semiImplicitEuler, velocityVerlet` | Re-export |
| `./kinematic-controller.js` | `KINEMATIC_COMPLETION_TOLERANCE, KinematicController, KinematicSystem` | Re-export |
| `./motion-component.js` | `MotionComponent, MotionSystem` | Re-export |
| `./serializers.js` | `CHARACTER_CONTROLLER_SERIALIZER, FIRST_PERSON_LOOK_SERIALIZER, CAMERA_SHAKE_SERIALIZER, FOLLOW_RIG_SERIALIZER, KINEMATIC_CONTROLLER_SERIALIZER, LOOK_AT_CONSTRAINT_SERIALIZER, MOTION_COMPONENT_SERIALIZER, ORBIT_RIG_SERIALIZER` | Re-export |
| `./pid.js` | `DEFAULT_PID_OUTPUT_LIMITS, PIDController` | Re-export |
| `./prediction.js` | `ballisticApexHeight, ballisticTimeOfFlightToPlane, ballisticTimeToApex, interceptPoint, interceptTime, predictBallistic, predictLinear` | Re-export |
| `./random.js` | `SeededRandom` | Re-export |
| `./scheduler.js` | `Scheduler` | Re-export |
| `./spring-damper.js` | `SpringDamper` | Re-export |
| `./spatial-hash.js` | `SpatialHash` | Re-export |
| `./steering.js` | `SteeringAgent, WanderState, alignment, arrive, cohesion, evade, flee, pursue, seek, separation, truncate, wander, wanderSpherical` | Re-export |
| `./systems.js` | `PRIORITY_ANIMATION_TARGETS, PRIORITY_COMMANDS, PRIORITY_CONSTRAINTS, PRIORITY_EVENT_DISPATCH, PRIORITY_FORCES, PRIORITY_INPUT, PRIORITY_KINEMATICS, PRIORITY_PHYSICS_SOLVE, PRIORITY_RENDER_INTERPOLATION, PRIORITY_SENSOR_UPDATE, PRIORITY_SNAPSHOT, SystemRegistry` | Re-export |
| `./arc-length-path.js` | `ArcLengthPath` | Re-export |
| `./trajectories.js` | `BallisticTrajectory, CENTRAL_DIFFERENCE_STEP, CatmullRomTrajectory, CircularTrajectory, CubicBezierTrajectory, DEFAULT_BALLISTIC_ACCELERATION_Y, DampedSpringTrajectory, EllipticalTrajectory, LinearTrajectory, ParabolicTrajectory, ParametricTrajectory` | Re-export |
| `./path-planning.js` | `freezePlannedPath, validatePathQuery, plannedPathToTrajectory, PathPlannerRegistry` | Re-export |
| `./waypoint-graph-planner.js` | `WaypointGraphPlanner` | Re-export |
| `./steering.js` | `followWaypoints` | Re-export |
| `./capabilities.js` | `PATH_PLANNERS` | Re-export |
| `./nurbs.js` | `rationalCurveDerivatives, NurbsTrajectory, NurbsLattice, sampleNurbsBasis, NurbsAxis, NurbsTrajectoryOptions` | Re-export |
| `./classic-trajectories.js` | `classicTrajectory, ClassicTrajectoryName` | Re-export |
| `./cardinal-path.js` | `cardinalSplineTrajectory, CardinalSplineOptions` | Re-export |
| `./ccd-joint-rotation.js` | `constrainCCDRotation, CCDRotationBounds` | Re-export |
| `./ccd-pose.js` | `solveCCDPose, CCDPoseLink` | Re-export |
| `./camera-rigs.js` | `FollowFrame, FollowRigOptions, OrbitRigOptions` | Re-export (type-only) |
| `./camera-shake.js` | `CameraShakeOptions` | Re-export (type-only) |
| `./character-controller.js` | `CharacterControllerOptions, FirstPersonLookOptions` | Re-export (type-only) |
| `./clock.js` | `Clock, ReadonlyClock, ReadonlyTimeState, TimeState, TimeStateOptions` | Re-export (type-only) |
| `./constraints.js` | `ConstraintSystemOptions, LookAtConstraintOptions` | Re-export (type-only) |
| `./ik.js` | `IKChain, CCDSolveOptions, IKSolveOptions, IKSolveResult, JointLimit, TwoBoneIKSolution` | Re-export (type-only) |
| `./integrators.js` | `AccelerationFn, Integrator, IntegratorFn, IntegratorState` | Re-export (type-only) |
| `./kinematic-controller.js` | `KinematicSystemOptions, MoveOptions, PathFollowOptions, RotateOptions` | Re-export (type-only) |
| `./motion-component.js` | `MotionComponentOptions, MotionSystemOptions` | Re-export (type-only) |
| `./rig-target.js` | `RigTarget` | Re-export (type-only) |
| `./serializers.js` | `ComponentSerializerShape` | Re-export (type-only) |
| `./pid.js` | `PIDControllerOptions, PIDDerivativeSource` | Re-export (type-only) |
| `./prediction.js` | `InterceptTimeOptions` | Re-export (type-only) |
| `./scheduler.js` | `SchedulerCallback, SchedulerOptions` | Re-export (type-only) |
| `./spring-damper.js` | `SpringDamperCoefficientOptions, SpringDamperFrequencyOptions, SpringDamperOptions, SpringDamperResult, SpringDamperVector3Result` | Re-export (type-only) |
| `./spatial-hash.js` | `SpatialHashEntry, SpatialHashOptions` | Re-export (type-only) |
| `./steering.js` | `SteeringAgentOptions, SteeringContext, SteeringNeighbor, WanderStateOptions` | Re-export (type-only) |
| `./systems.js` | `Detach, FixedUpdateContext, SimulationContext, SimulationSystem, Unregister` | Re-export (type-only) |
| `./trajectories.js` | `BallisticTrajectoryOptions, CatmullRomTrajectoryOptions, CircularTrajectoryOptions, CubicBezierTrajectoryOptions, DampedSpringTrajectoryOptions, EllipticalTrajectoryOptions, LinearTrajectoryOptions, ParabolicTrajectoryOptions, ParametricTrajectoryOptions, QuadraticBezierTrajectoryOptions, Trajectory` | Re-export (type-only) |
| `./path-planning.js` | `PlannedPath, PathQuery, PathPlannerDeterminism, PathPlannerCapabilities, PathPlannerAdapter, PlannedPathToTrajectoryOptions` | Re-export (type-only) |
| `./waypoint-graph-planner.js` | `WaypointGraphOptions` | Re-export (type-only) |
| `./steering.js` | `WaypointCursor, FollowWaypointsOptions` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `SIMULATION_SYSTEMS`, `DEFAULT_ORBIT_PITCH_LIMIT`, `FollowRig`, `OrbitRig`, `CameraShake`, `CharacterController`, `DEFAULT_CHARACTER_GRAVITY`, `DEFAULT_FIRST_PERSON_PITCH_LIMIT`, `FirstPersonLook`, `DEFAULT_FIXED_DELTA_TIME`, `DEFAULT_MAXIMUM_SUB_STEPS`, `assertFixedDeltaTime`, `assertTimeScale`, `copyTimeState`, `createTimeState`, `ConstraintSystem`, `LookAtConstraint`, `DEFAULT_IK_MAX_ITERATIONS`, `DEFAULT_IK_TOLERANCE`, `createTwoBoneIKSolution`, `solveCCD`, `solveFABRIK`, `solveTwoBoneIK`, `DEFAULT_INTEGRATOR`, `INTEGRATORS`, `explicitEuler`, `rk2`, `rk4`, `semiImplicitEuler`, `velocityVerlet`, `KINEMATIC_COMPLETION_TOLERANCE`, `KinematicController`, `KinematicSystem`, `MotionComponent`, `MotionSystem`, `CHARACTER_CONTROLLER_SERIALIZER`, `FIRST_PERSON_LOOK_SERIALIZER`, `CAMERA_SHAKE_SERIALIZER`, `FOLLOW_RIG_SERIALIZER`, `KINEMATIC_CONTROLLER_SERIALIZER`, `LOOK_AT_CONSTRAINT_SERIALIZER`, `MOTION_COMPONENT_SERIALIZER`, `ORBIT_RIG_SERIALIZER`, `DEFAULT_PID_OUTPUT_LIMITS`, `PIDController`, `ballisticApexHeight`, `ballisticTimeOfFlightToPlane`, `ballisticTimeToApex`, `interceptPoint`, `interceptTime`, `predictBallistic`, `predictLinear`, `SeededRandom`, `Scheduler`, `SpringDamper`, `SpatialHash`, `SteeringAgent`, `WanderState`, `alignment`, `arrive`, `cohesion`, `evade`, `flee`, `pursue`, `seek`, `separation`, `truncate`, `wander`, `wanderSpherical`, `PRIORITY_ANIMATION_TARGETS`, `PRIORITY_COMMANDS`, `PRIORITY_CONSTRAINTS`, `PRIORITY_EVENT_DISPATCH`, `PRIORITY_FORCES`, `PRIORITY_INPUT`, `PRIORITY_KINEMATICS`, `PRIORITY_PHYSICS_SOLVE`, `PRIORITY_RENDER_INTERPOLATION`, `PRIORITY_SENSOR_UPDATE`, `PRIORITY_SNAPSHOT`, `SystemRegistry`, `ArcLengthPath`, `BallisticTrajectory`, `CENTRAL_DIFFERENCE_STEP`, `CatmullRomTrajectory`, `CircularTrajectory`, `CubicBezierTrajectory`, `DEFAULT_BALLISTIC_ACCELERATION_Y`, `DampedSpringTrajectory`, `EllipticalTrajectory`, `LinearTrajectory`, `ParabolicTrajectory`, `ParametricTrajectory`, `freezePlannedPath`, `validatePathQuery`, `plannedPathToTrajectory`, `PathPlannerRegistry`, `WaypointGraphPlanner`, `followWaypoints`, `PATH_PLANNERS`, `computePathFrames`, `PathFrames`, `rationalCurveDerivatives`, `NurbsTrajectory`, `NurbsLattice`, `sampleNurbsBasis`, `NurbsAxis`, `NurbsTrajectoryOptions`, `classicTrajectory`, `ClassicTrajectoryName`, `cardinalSplineTrajectory`, `CardinalSplineOptions`, `constrainCCDRotation`, `CCDRotationBounds`, `solveCCDPose`, `CCDPoseLink`, `FollowFrame`, `FollowRigOptions`, `OrbitRigOptions`, `CameraShakeOptions`, `CharacterControllerOptions`, `FirstPersonLookOptions`, `Clock`, `ReadonlyClock`, `ReadonlyTimeState`, `TimeState`, `TimeStateOptions`, `ConstraintSystemOptions`, `LookAtConstraintOptions`, `IKChain`, `CCDSolveOptions`, `IKSolveOptions`, `IKSolveResult`, `JointLimit`, `TwoBoneIKSolution`, `AccelerationFn`, `Integrator`, `IntegratorFn`, `IntegratorState`, `KinematicSystemOptions`, `MoveOptions`, `PathFollowOptions`, `RotateOptions`, `MotionComponentOptions`, `MotionSystemOptions`, `RigTarget`, `ComponentSerializerShape`, `PIDControllerOptions`, `PIDDerivativeSource`, `InterceptTimeOptions`, `SchedulerCallback`, `SchedulerOptions`, `SpringDamperCoefficientOptions`, `SpringDamperFrequencyOptions`, `SpringDamperOptions`, `SpringDamperResult`, `SpringDamperVector3Result`, `SpatialHashEntry`, `SpatialHashOptions`, `SteeringAgentOptions`, `SteeringContext`, `SteeringNeighbor`, `WanderStateOptions`, `Detach`, `FixedUpdateContext`, `SimulationContext`, `SimulationSystem`, `Unregister`, `BallisticTrajectoryOptions`, `CatmullRomTrajectoryOptions`, `CircularTrajectoryOptions`, `CubicBezierTrajectoryOptions`, `DampedSpringTrajectoryOptions`, `EllipticalTrajectoryOptions`, `LinearTrajectoryOptions`, `ParabolicTrajectoryOptions`, `ParametricTrajectoryOptions`, `QuadraticBezierTrajectoryOptions`, `Trajectory`, `PlannedPath`, `PathQuery`, `PathPlannerDeterminism`, `PathPlannerCapabilities`, `PathPlannerAdapter`, `PlannedPathToTrajectoryOptions`, `WaypointGraphOptions`, `WaypointCursor`, `FollowWaypointsOptions`

---

### `packages/motion/src/nurbs.ts` - nurbs module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3, Vector4` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./trajectories.js` | `Trajectory` | Import (type-only) |

**Exports:**
- Classes: `NurbsTrajectory`, `NurbsLattice`
- Interfaces: `NurbsTrajectoryOptions`, `NurbsAxis`
- Functions: `rationalCurveDerivatives`, `sampleNurbsBasis`

---

### `packages/motion/src/cardinal-path.ts` - cardinal-path module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./trajectories.js` | `CubicBezierTrajectory, Trajectory` | Import |

**Exports:**
- Interfaces: `CardinalSplineOptions`
- Functions: `cardinalSplineTrajectory`

---

### `packages/motion/src/classic-trajectories.ts` - classic-trajectories module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./trajectories.js` | `ParametricTrajectory` | Import |

**Exports:**
- Types: `ClassicTrajectoryName`
- Functions: `classicTrajectory`

---

### `packages/motion/src/arc-length-path.ts` - Traverses a sequence of native 3D trajectories by distance. Each section

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./trajectories.js` | `LinearTrajectory, Trajectory` | Import |

**Exports:**
- Classes: `ArcLengthPath`

---

### `packages/motion/src/constraints.ts` - §12's look-at constraint and the §39 step-7 system that runs it, together

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Component, ComponentHost` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, beginOwnedTransformWrite, endOwnedTransformWrite, warnAuthorityConflict, Node` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./camera-rigs.js` | `FollowRig, OrbitRig` | Import |
| `./camera-shake.js` | `CameraShake` | Import |
| `./rig-target.js` | `resolveTargetPosition, RigTarget` | Import |
| `./systems.js` | `PRIORITY_CONSTRAINTS, FixedUpdateContext, SimulationSystem` | Import |

**Exports:**
- Classes: `LookAtConstraint`, `ConstraintSystem`
- Interfaces: `LookAtConstraintOptions`, `ConstraintSystemOptions`

---

### `packages/motion/src/rig-target.ts` - What a rig aims at, and how a rig writes a world-space placement back onto a

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Matrix4, Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Exports:**
- Types: `RigTarget`
- Functions: `resolveTargetPosition`, `worldPositionOf`, `placeAtWorldPosition`

---

### `packages/motion/src/character-controller.ts` - §12's **character controllers** — {@link CharacterController}, the one yaw

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `Component, ComponentHost` |
| `@fourjs/scene` | `Transform` |

**Exports:**
- Classes: `CharacterController`, `FirstPersonLook`
- Interfaces: `CharacterControllerOptions`, `FirstPersonLookOptions`
- Constants: `DEFAULT_CHARACTER_GRAVITY`, `DEFAULT_FIRST_PERSON_PITCH_LIMIT`

---

### `packages/motion/src/scheduler.ts` - Fixed-step scheduler (§10).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clock.js` | `DEFAULT_FIXED_DELTA_TIME, DEFAULT_MAXIMUM_SUB_STEPS, assertFixedDeltaTime, assertTimeScale, createTimeState, ReadonlyTimeState, TimeState` | Import |

**Exports:**
- Classes: `Scheduler`
- Interfaces: `SchedulerOptions`
- Types: `SchedulerCallback`

---

### `packages/motion/src/pid.ts` - PID controller utility (§111).

**Exports:**
- Classes: `PIDController`
- Interfaces: `PIDControllerOptions`
- Types: `PIDDerivativeSource`
- Constants: `DEFAULT_PID_OUTPUT_LIMITS`

---

### `packages/motion/src/ccd-joint-rotation.ts` - ccd-joint-rotation module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Euler, Quaternion, Vector3` |

**Exports:**
- Interfaces: `CCDRotationBounds`
- Functions: `constrainCCDRotation`

---

### `packages/motion/src/systems.ts` - Simulation systems and the priority registry (§39).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./clock.js` | `ReadonlyTimeState` | Import (type-only) |
| `./scheduler.js` | `Scheduler, SchedulerCallback` | Import (type-only) |

**Exports:**
- Classes: `SystemRegistry`
- Interfaces: `SimulationContext`, `FixedUpdateContext`, `SimulationSystem`
- Types: `Unregister`, `Detach`
- Constants: `PRIORITY_INPUT`, `PRIORITY_COMMANDS`, `PRIORITY_ANIMATION_TARGETS`, `PRIORITY_KINEMATICS`, `PRIORITY_FORCES`, `PRIORITY_PHYSICS_SOLVE`, `PRIORITY_CONSTRAINTS`, `PRIORITY_SENSOR_UPDATE`, `PRIORITY_EVENT_DISPATCH`, `PRIORITY_SNAPSHOT`, `PRIORITY_RENDER_INTERPOLATION`

---

### `packages/motion/src/waypoint-graph-planner.ts` - waypoint-graph-planner module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./path-planning.js` | `freezePlannedPath, validatePathQuery, PathPlannerAdapter, PathPlannerCapabilities, PathQuery, PlannedPath` | Import |

**Exports:**
- Classes: `WaypointGraphPlanner`
- Interfaces: `WaypointGraphOptions`

---

### `packages/motion/src/prediction.ts` - Trajectory prediction (§111 "trajectory prediction"; plan P8-1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Interfaces: `InterceptTimeOptions`
- Functions: `predictBallistic`, `predictLinear`, `ballisticTimeToApex`, `ballisticApexHeight`, `ballisticTimeOfFlightToPlane`, `interceptTime`, `interceptPoint`

---

### `packages/motion/src/spring-damper.ts` - Spring-damper controller (§111), the game-smoothing primitive.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |

**Exports:**
- Classes: `SpringDamper`
- Interfaces: `SpringDamperCoefficientOptions`, `SpringDamperFrequencyOptions`, `SpringDamperResult`, `SpringDamperVector3Result`
- Types: `SpringDamperOptions`

---

### `packages/motion/src/path-planning.ts` - path-planning module

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError, Disposable` |
| `@fourjs/math` | `Vector3` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./trajectories.js` | `CatmullRomTrajectory, ParametricTrajectory, Trajectory` | Import |

**Exports:**
- Classes: `PathPlannerRegistry`
- Interfaces: `PlannedPath`, `PathQuery`, `PathPlannerCapabilities`, `PathPlannerAdapter`, `PlannedPathToTrajectoryOptions`
- Types: `PathPlannerDeterminism`
- Functions: `validatePathQuery`, `freezePlannedPath`, `plannedPathToTrajectory`

---

### `packages/motion/src/ik.ts` - Analytic two-bone inverse kinematics (§111 "inverse kinematics"; plan P8-1).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/math` | `Vector3` |
| `@fourjs/scene` | `resolveWorldTransform, Node` |

**Exports:**
- Interfaces: `TwoBoneIKSolution`, `JointLimit`, `IKSolveOptions`, `CCDSolveOptions`, `IKSolveResult`
- Types: `IKChain`
- Functions: `createTwoBoneIKSolution`, `solveTwoBoneIK`, `solveCCD`, `solveFABRIK`
- Constants: `DEFAULT_IK_TOLERANCE`, `DEFAULT_IK_MAX_ITERATIONS`

---

<a id="packages-physics-rapier-dependencies"></a>

## Packages/physics rapier Dependencies

### `packages/physics-rapier/src/rapier2d-adapter.ts` - The Rapier 2D solver adapter (§37, §102, plan WP-5.4).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/physics` | `ALL_COLLISION_GROUPS, DEFAULT_FRICTION, DEFAULT_RESTITUTION, DETERMINISM_LEVELS, passesQueryFilter, resolveDensity, resolveGravity, resolveQueryOptions, resolveSleepingConfig, sortHitsByDistance, validateColliderDescriptor, validateJointDescriptor, validatePhysicsWorldOptions, validateQueryShape, validateRigidBodyDescriptor, rejectStalePhysicsHandle` |
| `@fourjs/physics` | `AngularVelocityInput, BodyType, CCDMode, ColliderDescriptor, ContactPoint, JointDescriptor, ShippedJointType, SolverBodyTuningAccess, SolverJointAccess, SolverJointMotor, OverlapHit, OverlapQuery, PhysicsBodyHandle, PhysicsCapabilities, PhysicsColliderHandle, PhysicsDimension, PhysicsEvent, PhysicsEventInterest, PhysicsJointHandle, PhysicsSolverAdapter, PhysicsWorldOptions, PointHit, PointQuery, QueryCandidate, RaycastHit, RaycastQuery, ResolvedQueryOptions, RigidBodyDescriptor, RotationInput, ShapeCastHit, ShapeCastQuery, SleepingConfig, Vector3Input` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./ccd.js` | `resolveCcdMode` | Import |
| `./conversions2d.js` | `createRapierColliderDesc, createRapierShape, createRapierVector2, fromRapierAngle, fromRapierVector2, packInteractionGroups, revoluteAxisSignZ, toRapierAngle, toRapierAngularScalar, toRapierBodyType, toRapierJointAxis2d, toRapierVector2` | Import |
| `./conversions2d.js` | `RapierVector2` | Import (type-only) |
| `./init.js` | `initializeRapier2d` | Import |
| `./init.js` | `Rapier2dModule, RapierCollider, RapierColliderDesc, RapierEventQueue, RapierImpulseJoint, RapierJointData, RapierRigidBody, RapierRigidBodyDesc, RapierUnitImpulseJoint, RapierWorld` | Import (type-only) |

**Exports:**
- Classes: `Rapier2dAdapter`
- Interfaces: `RapierBodyAccess`

---

### `packages/physics-rapier/src/index.ts` - `@fourjs/physics-rapier` — the Rapier solver adapters (§37, §102, §108).

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./conversions2d.js` | `createRapierColliderDesc, createRapierShape, createRapierVector2, fromRapierAngle, fromRapierVector2, packInteractionGroups, quaternionToAngleZ, revoluteAxisSignZ, toRapierAngle, toRapierAngularScalar, toRapierBodyType, toRapierJointAxis2d, toRapierVector2` | Re-export |
| `./conversions3d.js` | `createRapierColliderDesc3d, createRapierRotation3, createRapierShape3d, createRapierVector3, fromRapierRotation3, fromRapierVector3, packInteractionGroups3d, rotateVectorByRotation3, toPrincipalInertia3d, toRapierAngularVector3, toRapierBodyType3d, toRapierRotation3, toRapierVector3` | Re-export |
| `./init.js` | `initializeRapier2d, rapier2dModule, rapier2dVersion` | Re-export |
| `./init.js` | `initializeRapier3d, rapier3dModule, rapier3dVersion` | Re-export |
| `./register.js` | `createRapierAdapter, isRapierSupported, registerRapierSolver` | Re-export |
| `./rapier2d-adapter.js` | `Rapier2dAdapter` | Re-export |
| `./rapier3d-adapter.js` | `Rapier3dAdapter` | Re-export |
| `./conversions2d.js` | `RapierVector2` | Re-export (type-only) |
| `./conversions3d.js` | `RapierRotation3, RapierVector3` | Re-export (type-only) |
| `./init.js` | `Rapier2dModule, Rapier3dModule` | Re-export (type-only) |
| `./rapier2d-adapter.js` | `RapierBodyAccess` | Re-export (type-only) |

**Exports:**
- Constants: `PACKAGE_NAME`
- Re-exports: `createRapierColliderDesc`, `createRapierShape`, `createRapierVector2`, `fromRapierAngle`, `fromRapierVector2`, `packInteractionGroups`, `quaternionToAngleZ`, `revoluteAxisSignZ`, `toRapierAngle`, `toRapierAngularScalar`, `toRapierBodyType`, `toRapierJointAxis2d`, `toRapierVector2`, `createRapierColliderDesc3d`, `createRapierRotation3`, `createRapierShape3d`, `createRapierVector3`, `fromRapierRotation3`, `fromRapierVector3`, `packInteractionGroups3d`, `rotateVectorByRotation3`, `toPrincipalInertia3d`, `toRapierAngularVector3`, `toRapierBodyType3d`, `toRapierRotation3`, `toRapierVector3`, `initializeRapier2d`, `rapier2dModule`, `rapier2dVersion`, `initializeRapier3d`, `rapier3dModule`, `rapier3dVersion`, `createRapierAdapter`, `isRapierSupported`, `registerRapierSolver`, `Rapier2dAdapter`, `Rapier3dAdapter`, `RapierVector2`, `RapierRotation3`, `RapierVector3`, `Rapier2dModule`, `Rapier3dModule`, `RapierBodyAccess`

---

### `packages/physics-rapier/src/conversions2d.ts` - The §21/P5-3 mapping between the engine's 3D-typed physics API and Rapier's

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/physics` | `ALL_COLLISION_GROUPS, resolveAngularVelocity, resolveRotation` |
| `@fourjs/physics` | `AngularVelocityInput, BodyType, CollisionShape, RotationInput, Vector3Input` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./init.js` | `RAPIER_2D` | Import |
| `./init.js` | `RapierColliderDesc, RapierShape, RapierVector` | Import (type-only) |

**Exports:**
- Types: `RapierVector2`
- Functions: `createRapierVector2`, `toRapierVector2`, `fromRapierVector2`, `toRapierAngle`, `quaternionToAngleZ`, `fromRapierAngle`, `toRapierAngularScalar`, `toRapierBodyType`, `revoluteAxisSignZ`, `toRapierJointAxis2d`, `packInteractionGroups`, `createRapierShape`, `createRapierColliderDesc`, `requireHullDesc`

---

### `packages/physics-rapier/src/rapier3d-adapter.ts` - The Rapier 3D solver adapter (§37, §102, plan WP-5.5).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Quaternion, Vector3` |
| `@fourjs/math` | `Matrix3` |
| `@fourjs/physics` | `ALL_COLLISION_GROUPS, DEFAULT_FRICTION, DEFAULT_RESTITUTION, DETERMINISM_LEVELS, passesQueryFilter, resolveDensity, resolveGravity, resolveQueryOptions, resolveSleepingConfig, sortHitsByDistance, validateColliderDescriptor, validateJointDescriptor, validatePhysicsWorldOptions, validateQueryShape, validateRigidBodyDescriptor, rejectStalePhysicsHandle` |
| `@fourjs/physics` | `AngularVelocityInput, BodyType, CCDMode, ColliderDescriptor, ContactPoint, JointDescriptor, OverlapHit, OverlapQuery, PhysicsBodyHandle, PhysicsCapabilities, PhysicsColliderHandle, PhysicsDimension, PhysicsEvent, PhysicsEventInterest, PhysicsJointHandle, PhysicsSolverAdapter, PhysicsWorldOptions, PointHit, PointQuery, QueryCandidate, RaycastHit, RaycastQuery, ResolvedQueryOptions, RigidBodyDescriptor, RotationInput, ShapeCastHit, ShapeCastQuery, ShippedJointType, SleepingConfig, SolverBodyTuningAccess, SolverJointAccess, SolverJointMotor, Vector3Input` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./ccd.js` | `resolveCcdMode` | Import |
| `./conversions3d.js` | `createRapierColliderDesc3d, createRapierRotation3, createRapierShape3d, createRapierVector3, fromRapierRotation3, fromRapierVector3, packInteractionGroups3d, rotateVectorByRotation3, toPrincipalInertia3d, toRapierAngularVector3, toRapierBodyType3d, toRapierRotation3, toRapierVector3` | Import |
| `./init.js` | `initializeRapier3d` | Import |
| `./init.js` | `Rapier3dModule, RapierCollider3d, RapierColliderDesc3d, RapierEventQueue3d, RapierRigidBody3d, RapierRigidBodyDesc3d, RapierRotation3, RapierVector3, RapierWorld3d` | Import (type-only) |
| `./rapier2d-adapter.js` | `RapierBodyAccess` | Import (type-only) |

**Exports:**
- Classes: `Rapier3dAdapter`

---

### `packages/physics-rapier/src/conversions3d.ts` - The §21/P5-3 mapping between the engine's 3D-typed physics API and Rapier's

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/core` | `FourError` |
| `@fourjs/math` | `Matrix3, Quaternion, Vector3` |
| `@fourjs/physics` | `ALL_COLLISION_GROUPS, resolveAngularVelocity, resolveRotation` |
| `@fourjs/physics` | `AngularVelocityInput, BodyType, CollisionShape, RotationInput, Vector3Input` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./init.js` | `RAPIER_3D` | Import |
| `./init.js` | `RapierColliderDesc3d, RapierRotation3, RapierShape3d, RapierVector3` | Import (type-only) |
| `./init.js` | `RapierRotation3, RapierVector3` | Re-export (type-only) |

**Exports:**
- Functions: `createRapierVector3`, `createRapierRotation3`, `toRapierVector3`, `fromRapierVector3`, `toRapierRotation3`, `fromRapierRotation3`, `toRapierAngularVector3`, `toRapierBodyType3d`, `toPrincipalInertia3d`, `packInteractionGroups3d`, `createRapierShape3d`, `createRapierColliderDesc3d`, `requireHullDesc3d`, `rotateVectorByRotation3`
- Re-exports: `RapierRotation3`, `RapierVector3`

---

### `packages/physics-rapier/src/register.ts` - This package's opt-in to §37's solver registry (PH-19).

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics` | `registerSolver, PhysicsWorldAdapter, PhysicsWorldOptions, SolverRegistry` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `./rapier2d-adapter.js` | `Rapier2dAdapter` | Import |
| `./rapier3d-adapter.js` | `Rapier3dAdapter` | Import |

**Exports:**
- Functions: `isRapierSupported`, `createRapierAdapter`, `registerRapierSolver`

---

### `packages/physics-rapier/src/init.ts` - Shared loading of the Rapier WebAssembly modules, and the typed view of them

**External Dependencies:**
| Package | Import |
|---------|--------|
| `@dimforge/rapier2d-compat` | `RAPIER2D` |
| `@dimforge/rapier3d-compat` | `RAPIER3D` |

**Internal Dependencies:**
| File | Imports | Type |
|------|---------|------|
| `@dimforge/rapier2d-compat` | `Vector` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `Shape` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `RigidBody` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `RigidBodyDesc` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `Collider` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `ColliderDesc` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `JointData` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `ImpulseJoint` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `UnitImpulseJoint` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `EventQueue` | Re-export (type-only) |
| `@dimforge/rapier2d-compat` | `World` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `Vector` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `Rotation` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `Shape` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `RigidBody` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `RigidBodyDesc` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `Collider` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `ColliderDesc` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `EventQueue` | Re-export (type-only) |
| `@dimforge/rapier3d-compat` | `World` | Re-export (type-only) |

**Exports:**
- Types: `Rapier2dModule`, `Rapier3dModule`
- Functions: `initializeRapier2d`, `rapier2dModule`, `rapier2dVersion`, `initializeRapier3d`, `rapier3dModule`, `rapier3dVersion`
- Constants: `RAPIER_2D`, `RAPIER_3D`
- Re-exports: `Vector`, `Shape`, `RigidBody`, `RigidBodyDesc`, `Collider`, `ColliderDesc`, `JointData`, `ImpulseJoint`, `UnitImpulseJoint`, `EventQueue`, `World`, `Rotation`

---

### `packages/physics-rapier/src/ccd.ts` - The §31 CCD-mode resolution both Rapier adapters share.

**Workspace Dependencies:**
| Package | Import |
|---------|--------|
| `@fourjs/physics` | `DEFAULT_ENABLED_CCD_MODE` |
| `@fourjs/physics` | `CCDMode, RigidBodyDescriptor` |

**Exports:**
- Functions: `resolveCcdMode`

---

<a id="dependency-matrix"></a>
## Dependency Matrix

### File Import/Export Matrix

| File | Imports From | Exports To |
|------|--------------|------------|
| `packages/render/src/index` | 167 files | 0 files |
| `packages/fourjs/src/index` | 138 files | 0 files |
| `packages/assets/src/index` | 98 files | 0 files |
| `packages/geometry/src/index` | 92 files | 0 files |
| `packages/materials/src/index` | 84 files | 0 files |
| `packages/geometry/src/buffer-geometry` | 3 files | 66 files |
| `packages/materials/src/node-material-builder` | 5 files | 59 files |
| `packages/render/src/render-target` | 2 files | 59 files |
| `packages/render-webgl/src/gl-program` | 7 files | 49 files |
| `packages/assets/src/asset-manager` | 3 files | 51 files |
| `packages/render/src/texture` | 3 files | 51 files |
| `packages/assets/src/model-package` | 0 files | 51 files |
| `packages/render-webgpu/src/index` | 50 files | 0 files |
| `packages/render/src/effect-pass` | 3 files | 47 files |
| `packages/render-webgpu/src/webgpu-renderer` | 35 files | 12 files |
| `packages/render-webgpu/src/webgpu-device` | 0 files | 46 files |
| `packages/assets/src/bounded-body` | 0 files | 43 files |
| `packages/math/src/index` | 42 files | 0 files |
| `packages/render-webgl/src/index` | 40 files | 0 files |
| `packages/assets/src/mesh-loader-support` | 2 files | 36 files |
| `packages/render-webgl/src/webgl-renderer` | 26 files | 11 files |
| `packages/scene/src/index` | 33 files | 0 files |
| `packages/render/src/renderer` | 6 files | 26 files |
| `packages/animation/src/index` | 32 files | 0 files |
| `packages/motion/src/index` | 29 files | 0 files |
| `packages/math/src/vector3` | 4 files | 24 files |
| `packages/geometry/src/primitive-support` | 0 files | 28 files |
| `packages/geometry/src/primitives-3d` | 8 files | 19 files |
| `packages/materials/src/shader-graph` | 1 file | 24 files |
| `packages/physics/src/index` | 24 files | 0 files |
| `packages/render-webgpu/src/wgpu-pipeline-cache` | 15 files | 8 files |
| `packages/assets/src/texture` | 2 files | 20 files |
| `packages/physics/src/world` | 16 files | 6 files |
| `packages/materials/src/material` | 3 files | 19 files |
| `packages/scene/src/node` | 4 files | 17 files |
| `packages/render-webgpu/src/wgpu-node-program` | 19 files | 1 file |
| `packages/render/src/render-list` | 8 files | 12 files |
| `packages/materials/src/texture` | 1 file | 19 files |
| `packages/input/src/index` | 20 files | 0 files |
| `packages/render-webgpu/src/wgpu-unlit` | 3 files | 16 files |

---

<a id="circular-dependency-analysis"></a>
## Circular Dependency Analysis

**15 circular dependencies detected:**

- **Runtime cycles**: 0 (require attention)
- **Type-only cycles**: 15 (safe, no runtime impact)

### Type-Only Circular Dependencies

These cycles only involve type imports and are safe (erased at runtime):

- packages/math/src/matrix3.ts -> packages/math/src/vector3.ts -> packages/math/src/quaternion.ts -> packages/math/src/matrix4.ts -> packages/math/src/matrix3.ts
- packages/math/src/quaternion.ts -> packages/math/src/matrix4.ts -> packages/math/src/quaternion.ts
- packages/math/src/vector3.ts -> packages/math/src/quaternion.ts -> packages/math/src/matrix4.ts -> packages/math/src/vector3.ts
- packages/math/src/vector3.ts -> packages/math/src/quaternion.ts -> packages/math/src/vector3.ts
- packages/math/src/matrix3.ts -> packages/math/src/vector3.ts -> packages/math/src/matrix3.ts
- packages/math/src/matrix3.ts -> packages/math/src/vector2.ts -> packages/math/src/matrix3.ts
- packages/render-webgl/src/gl-program.ts -> packages/render-webgl/src/gl-probe-grid-registry.ts -> packages/render-webgl/src/gl-program.ts
- packages/render-webgl/src/gl-particles-registry.ts -> packages/render-webgl/src/gl-particles.ts -> packages/render-webgl/src/gl-particles-registry.ts
- packages/scene/src/node.ts -> packages/scene/src/world-transforms.ts -> packages/scene/src/node.ts
- packages/render/src/render-target.ts -> packages/render/src/render-target-bytes.ts -> packages/render/src/render-target.ts
- ... and 5 more

---

<a id="visual-dependency-graph"></a>
## Visual Dependency Graph

```mermaid
graph TD
    subgraph Packages/render-webgpu
        N0[wgpu-variance-shadows]
        N1[wgpu-shadow]
        N2[webgpu-renderer]
        N3[wgpu-cutout]
        N4[shader-compute-class]
        N5[wgpu-compute]
        N6[webgpu-device]
        N7[external-texture]
        N8[wgpu-lights]
        N9[visibility-target]
        N10[...58 more]
    end

    subgraph Packages/text
        N11[line-break]
        N12[typeface]
        N13[index]
        N14[glyph-atlas]
        N15[sdf-atlas]
        N16[bitmap-font]
        N17[opentype]
        N18[msdf-atlas]
        N19[shaping]
        N20[text-layout]
    end

    subgraph Packages/math
        N21[color-interchange]
        N22[matrix3]
        N23[triangle]
        N24[vector3]
        N25[convert-rgba-pixels]
        N26[ray-triangle]
        N27[hsv]
        N28[rectangle2]
        N29[ray]
        N30[proper-euler]
        N31[...34 more]
    end

    subgraph Packages/ui
        N32[progress]
        N33[canvas-view]
        N34[capabilities]
        N35[image]
        N36[control-registry]
        N37[numbers]
        N38[index]
        N39[slider]
        N40[accessibility]
        N41[button]
        N42[...6 more]
    end

    subgraph Packages/serialization
        N43[migration]
        N44[capabilities]
        N45[four-binary-writer]
        N46[serializer]
        N47[binary]
        N48[index]
        N49[format]
        N50[four-binary-manifest-payload]
        N51[four-binary-reader]
    end

    subgraph Packages/render-webgl
        N52[gl-material-face]
        N53[gl-batch]
        N54[gl-node-uniform-block]
        N55[external-texture]
        N56[gl-gpu-timer]
        N57[gl-color-framebuffer]
        N58[gl-morph-targets]
        N59[gl-ies-shader]
        N60[gl-texture]
        N61[target-resources]
        N62[...56 more]
    end

    subgraph Packages/physics-box2d
        N63[box2d-adapter]
        N64[index]
        N65[snapshot-codec]
        N66[register]
    end

    subgraph Packages/physics-physjs
        N67[index]
        N68[physjs-adapter]
        N69[register]
    end

    subgraph Packages/core
        N70[radix-sort]
        N71[disposable]
        N72[random]
        N73[index]
        N74[plugin]
        N75[errors]
        N76[texture-blocks]
        N77[extended-texture-blocks]
        N78[dev]
        N79[events]
        N80[...10 more]
    end

    subgraph Packages/scene
        N81[screen-camera]
        N82[group]
        N83[bind-pose]
        N84[scene]
        N85[gyroscope]
        N86[spot-shadow-projection]
        N87[child-operations]
        N88[camera-framing]
        N89[node-space]
        N90[window-camera]
        N91[...24 more]
    end

    subgraph Packages/assets
        N92[bvh]
        N93[spz]
        N94[ply]
        N95[materialx-routing]
        N96[vox]
        N97[asset-manager]
        N98[bounded-basis]
        N99[fbx-model]
        N100[tiff-strip]
        N101[fbx-animation]
        N102[...139 more]
    end

    subgraph Packages/render
        N103[ambient-occlusion]
        N104[compute]
        N105[scene-fog]
        N106[bloom]
        N107[mesh]
        N108[subtree-geometry]
        N109[read-packed-depth]
        N110[planar-shadow]
        N111[live-wood-material]
        N112[cube-camera]
        N113[...178 more]
    end

    subgraph Packages/physics
        N114[applied-force-frame]
        N115[serializers]
        N116[capabilities]
        N117[descriptors]
        N118[physics-event-system]
        N119[types]
        N120[stale-handle]
        N121[swept-character-controller]
        N122[index]
        N123[material]
        N124[...16 more]
    end

    subgraph Packages/geometry
        N125[decal]
        N126[svg-path]
        N127[morph-colors]
        N128[box-lines]
        N129[svg-gradient]
        N130[path-spline]
        N131[meshlets]
        N132[rounded-box]
        N133[curve-tube]
        N134[dashed-line]
        N135[...97 more]
    end

    subgraph Packages/materials
        N136[wood-noise]
        N137[depth-material]
        N138[shader-code-nodes]
        N139[shader-input-overrides]
        N140[shadow-material]
        N141[shader-js]
        N142[shader-function]
        N143[materialx-coordinates]
        N144[normal-material]
        N145[capabilities]
        N146[...80 more]
    end

    subgraph Packages/fourjs
        N147[bvh]
        N148[materials]
        N149[three-mf-images]
        N150[three-shader-node]
        N151[vox]
        N152[usdz-animation]
        N153[inspector-color-grade]
        N154[inspector-settings]
        N155[inspector-texture-display]
        N156[curve-flow]
        N157[...244 more]
    end

    subgraph Packages/fourjs/text
        N158[opentype]
    end

    subgraph Packages/render-canvas
        N159[project]
        N160[index]
        N161[linear-image]
        N162[register]
        N163[canvas2d-renderer]
        N164[image-data-url]
    end

    subgraph Packages/particles
        N165[particle-renderable]
        N166[fields]
        N167[types]
        N168[random]
        N169[index]
        N170[emitter]
        N171[trail]
        N172[pool]
        N173[particle-system]
    end

    subgraph Packages/diagnostics
        N174[stats]
        N175[rollback]
        N176[replay-player]
        N177[allocation-audit]
        N178[index]
        N179[resource-audit]
        N180[inspector-backend-memory]
        N181[validation]
        N182[debug-draw]
        N183[replay-format]
        N184[...3 more]
    end

    subgraph Packages/physics-soft
        N185[serializers]
        N186[index]
        N187[pbd]
        N188[soft-body]
    end

    subgraph Packages/input
        N189[selection-helper]
        N190[rectangle-selection]
        N191[first-person-controls]
        N192[transform-controls]
        N193[wide-line-pick]
        N194[keyboard-state]
        N195[propagation]
        N196[pick]
        N197[mesh-pick]
        N198[pick-data]
        N199[...13 more]
    end

    subgraph Packages/animation
        N200[three-track-path]
        N201[values]
        N202[tween]
        N203[target-group]
        N204[action]
        N205[three-clip-writer]
        N206[clip-tools]
        N207[timeline]
        N208[track]
        N209[three-clip]
        N210[...23 more]
    end

    subgraph Packages/render-svg
        N211[scene-elements]
        N212[svg-surface]
        N213[face-lighting]
        N214[index]
        N215[scene-projector]
        N216[register]
        N217[svg-renderer]
        N218[clip-polygon]
    end

    subgraph Packages/motion
        N219[integrators]
        N220[clock]
        N221[serializers]
        N222[spatial-hash]
        N223[capabilities]
        N224[steering]
        N225[camera-shake]
        N226[kinematic-controller]
        N227[motion-component]
        N228[trajectories]
        N229[...20 more]
    end

    subgraph Packages/physics-rapier
        N230[rapier2d-adapter]
        N231[index]
        N232[conversions2d]
        N233[rapier3d-adapter]
        N234[conversions3d]
        N235[register]
        N236[init]
        N237[ccd]
    end

    N0 --> N1
    N1 --> N6
    N1 --> N8
    N2 --> N9
    N2 --> N6
    N2 --> N3
    N2 --> N8
    N2 --> N5
    N2 --> N1
    N5 --> N6
    N7 --> N6
    N8 --> N6
    N13 --> N16
    N13 --> N14
    N13 --> N20
    N13 --> N11
    N13 --> N19
    N13 --> N12
    N13 --> N15
    N13 --> N18
    N14 --> N16
    N15 --> N14
    N17 --> N18
    N17 --> N14
    N17 --> N19
    N17 --> N12
    N18 --> N14
    N18 --> N15
    N20 --> N19
    N20 --> N14
    N20 --> N11
    N22 --> N24
    N23 --> N24
    N24 --> N22
    N26 --> N24
    N29 --> N26
    N29 --> N24
    N32 --> N37
    N33 --> N37
    N34 --> N36
    N35 --> N37
    N38 --> N34
    N38 --> N36
    N38 --> N40
    N38 --> N41
    N38 --> N33
    N38 --> N35
    N38 --> N32
    N38 --> N39
    N39 --> N37
    N40 --> N41
    N40 --> N32
    N40 --> N39
    N43 --> N49
    N44 --> N43
    N44 --> N46
    N45 --> N47
    N45 --> N49
    N46 --> N49
    N48 --> N44
    N48 --> N47
    N48 --> N45
    N48 --> N51
    N48 --> N49
    N48 --> N43
    N48 --> N46
    N51 --> N47
    N51 --> N49
    N51 --> N50
    N51 --> N45
    N63 --> N65
    N64 --> N63
    N64 --> N66
    N66 --> N63
    N67 --> N68
```

---

<a id="summary-statistics"></a>
## Summary Statistics

| Category | Count |
|----------|-------|
| Total TypeScript Files | 1223 |
| Total Modules | 26 |
| Total Lines of Code | 353189 |
| Total Exports | 7717 |
| Total Re-exports | 4407 |
| Total Classes | 510 |
| Total Interfaces | 1330 |
| Total Functions | 1994 |
| Total Type Guards | 50 |
| Total Enums | 0 |
| Type-only Imports | 1116 |
| Runtime Circular Deps | 0 |
| Type-only Circular Deps | 15 |

---

*Last Updated*: 2026-12-05
*Version*: 0.0.0
