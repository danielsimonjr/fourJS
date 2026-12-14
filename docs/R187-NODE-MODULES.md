# Node, TSL add-on and pipeline evidence for r187

The [published TSL inventory](R187-TSL-ENTRYPOINT.md) counts public names. This index covers source files, including internal imports. A graph or image comparison here supports only the behavior described in its row. For example, a native postprocessing pass with similar inputs does not certify the add-on’s node lifecycle. The [inventory test](../packages/materials/tests/r187-node-modules.test.mjs) checks all four file lists against the installed package, independently of shader behavior.

## src/nodes (220)

**Export and chaining infrastructure.** The [entry point audit](R187-TSL-ENTRYPOINT.md) resolves aliases to declaring modules. Native graphs compose typed expressions. Barrel files, proxy installation and the r187 registry are implementation details.

`Nodes.js`, `TSL.js`, `tsl/TSLBase.js`, `tsl/TSLCore.js`.

**Core.** The [core inventory](R187-TSL-CORE.md) separates host types, stack diagnostics, cache and builder internals from uniforms, structs and stages. [Control-flow checks](../tests/browser/fixtures/shader-control-flow-check.ts) compare rendered outcomes. Native compilation does not reproduce the private builder cache or error stack format.

`core/ArrayNode.js`, `core/AssignNode.js`, `core/AttributeNode.js`, `core/BypassNode.js`, `core/ConstNode.js`, `core/ContextNode.js`, `core/IndexNode.js`, `core/InputNode.js`, `core/InspectorNode.js`, `core/IsolateNode.js`, `core/LightingModel.js`, `core/MRTNode.js`, `core/Node.js`, `core/NodeAttribute.js`, `core/NodeBuilder.js`, `core/NodeCache.js`, `core/NodeCode.js`, `core/NodeError.js`, `core/NodeFrame.js`, `core/NodeFunction.js`, `core/NodeFunctionInput.js`, `core/NodeParser.js`, `core/NodeUniform.js`, `core/NodeUtils.js`, `core/NodeVar.js`, `core/NodeVarying.js`, `core/OutputStructNode.js`, `core/OverrideContextNode.js`, `core/ParameterNode.js`, `core/PropertyNode.js`, `core/StackNode.js`, `core/StackTrace.js`, `core/StructNode.js`, `core/StructType.js`, `core/StructTypeNode.js`, `core/SubBuildNode.js`, `core/TempNode.js`, `core/UniformGroupNode.js`, `core/UniformNode.js`, `core/VarNode.js`, `core/VaryingNode.js`, `core/constants.js`.

**Inputs and storage.** The [accessor inventory](R187-TSL-ACCESSORS.md) maps 193 spellings. [Texture checks](../tests/browser/fixtures/texture-accessors-check.ts) compare samples. [Storage tests](../tests/browser/webgpu/storage-attribute.spec.ts) exercise indexed buffers under WebGPU.

`accessors/AccessorsUtils.js`, `accessors/Arrays.js`, `accessors/Batch.js`, `accessors/Bitangent.js`, `accessors/BufferAttributeNode.js`, `accessors/BufferNode.js`, `accessors/BuiltinNode.js`, `accessors/Camera.js`, `accessors/ClippingNode.js`, `accessors/CubeTextureNode.js`, `accessors/Instance.js`, `accessors/Lights.js`, `accessors/MaterialNode.js`, `accessors/MaterialProperties.js`, `accessors/MaterialReferenceNode.js`, `accessors/ModelNode.js`, `accessors/ModelViewProjectionNode.js`, `accessors/Morph.js`, `accessors/Normal.js`, `accessors/Object3DNode.js`, `accessors/PointUVNode.js`, `accessors/Position.js`, `accessors/ReferenceAttributeNode.js`, `accessors/ReferenceBaseNode.js`, `accessors/ReferenceElementNode.js`, `accessors/ReferenceNode.js`, `accessors/ReflectVector.js`, `accessors/RendererReferenceNode.js`, `accessors/SceneProperties.js`, `accessors/Skinning.js`, `accessors/StorageBufferNode.js`, `accessors/StorageTexture3DNode.js`, `accessors/StorageTextureNode.js`, `accessors/Tangent.js`, `accessors/TangentUtils.js`, `accessors/Texture3DNode.js`, `accessors/TextureBicubic.js`, `accessors/TextureNode.js`, `accessors/TextureSizeNode.js`, `accessors/UV.js`, `accessors/UniformArrayNode.js`, `accessors/UserDataNode.js`, `accessors/VelocityNode.js`, `accessors/VertexColorNode.js`.

**Typed code and signatures.** [Code-node assertions](../tests/browser/fixtures/shader-code-nodes-check.ts) cover typed expressions and function calls. The GLSL parser here belongs to upstream code injection. [RFC 0012](rfcs/0012-shader-source-compatibility.md) excludes four unrestricted source entry points. Offline translation has its own scope below.

`code/CodeNode.js`, `code/ExpressionNode.js`, `code/FunctionCallNode.js`, `code/FunctionNode.js`, `parsers/GLSLNodeFunction.js`, `parsers/GLSLNodeParser.js`.

**Display.** [Display operations](guides/shader-display-colors.md) map color, transfer and alpha operations. [Pass tests](../tests/browser/fixtures/pass-node-check.ts) compare captured color and depth. The native graph owns targets explicitly and uses its own attachment scheduling.

`display/BlendModes.js`, `display/BumpMapNode.js`, `display/ColorAdjustment.js`, `display/ColorSpaceFunctions.js`, `display/ColorSpaceNode.js`, `display/FrontFacingNode.js`, `display/NormalMapNode.js`, `display/PassNode.js`, `display/PremultiplyAlphaFunctions.js`, `display/RenderOutputNode.js`, `display/ScreenNode.js`, `display/ToneMappingFunctions.js`, `display/ToneMappingNode.js`, `display/ToonOutlinePassNode.js`, `display/ViewportDepthNode.js`, `display/ViewportDepthTextureNode.js`, `display/ViewportSharedTextureNode.js`, `display/ViewportTextureNode.js`.

**Fog, procedural and shape functions.** [Scene fog](R187-SCENES.md), the [checker fixture](../tests/browser/fixtures/shader-checker-page.mjs) and the [circle mask comparison](R187-TSL-ENTRYPOINT.md) exercise depth and height, UV parity, and ordinary and multisampled edge coverage.

`fog/Fog.js`, `procedural/Checker.js`, `shapes/Shapes.js`.

**Lighting functions.** [GGX comparisons](../tests/browser/fixtures/shader-bsdf-ggx-check.ts) and [material cases](R187-MATERIALS.md) check response and material inputs. Shared approximations, lookup tables and private model plumbing have no independent API credit.

`functions/BSDF/BRDF_EON.js`, `functions/BSDF/BRDF_GGX.js`, `functions/BSDF/BRDF_Lambert.js`, `functions/BSDF/BRDF_Sheen.js`, `functions/BSDF/DFGLUT.js`, `functions/BSDF/D_GGX.js`, `functions/BSDF/D_GGX_Anisotropic.js`, `functions/BSDF/EnvironmentBRDF.js`, `functions/BSDF/F_Schlick.js`, `functions/BSDF/LTC.js`, `functions/BSDF/Schlick_to_F0.js`, `functions/BSDF/V_GGX_SmithCorrelated.js`, `functions/BSDF/V_GGX_SmithCorrelated_Anisotropic.js`, `functions/BasicLightingModel.js`, `functions/PhongLightingModel.js`, `functions/PhysicalLightingModel.js`, `functions/ShadowMaskModel.js`, `functions/ToonLightingModel.js`, `functions/VolumetricLightingModel.js`, `functions/material/getAlphaHashThreshold.js`, `functions/material/getGeometryRoughness.js`, `functions/material/getParallaxCorrectNormal.js`, `functions/material/getRoughness.js`, `functions/material/getShIrradianceAt.js`.

**Host ranges.** [Range checks](../packages/materials/tests/shader-range-reference.test.ts) compare host instance data. The generated allocation and cache objects remain local to each engine.

`geometry/RangeNode.js`.

**Compute.** The [compute inventory](R187-TSL-COMPUTE.md) distinguishes compilation, workgroup and storage results from capabilities unavailable to WebGL2.

`gpgpu/AtomicFunctionNode.js`, `gpgpu/BarrierNode.js`, `gpgpu/ComputeBuiltinNode.js`, `gpgpu/ComputeNode.js`, `gpgpu/SubgroupFunctionNode.js`, `gpgpu/WorkgroupInfoNode.js`.

**Light and shadow nodes.** [Lighting assertions](../tests/browser/fixtures/shader-lighting-nodes-check.ts) and [shadow comparisons](../tests/browser/fixtures/shader-shadow-nodes-check.ts) exercise the public inputs. Light aggregation and filter scheduling use native render lists.

`lighting/AONode.js`, `lighting/AmbientLightNode.js`, `lighting/AnalyticLightNode.js`, `lighting/BasicEnvironmentNode.js`, `lighting/BasicLightMapNode.js`, `lighting/DirectionalLightNode.js`, `lighting/EnvironmentNode.js`, `lighting/HemisphereLightNode.js`, `lighting/IESSpotLightNode.js`, `lighting/IrradianceNode.js`, `lighting/LightProbeNode.js`, `lighting/LightUtils.js`, `lighting/LightingContextNode.js`, `lighting/LightingNode.js`, `lighting/LightsNode.js`, `lighting/PointLightNode.js`, `lighting/PointShadowNode.js`, `lighting/ProjectorLightNode.js`, `lighting/RectAreaLightNode.js`, `lighting/ShadowBaseNode.js`, `lighting/ShadowFilterNode.js`, `lighting/ShadowNode.js`, `lighting/SpotLightNode.js`.

**MaterialX.** [MaterialX operations](guides/materialx-shader-functions.md) and [noise comparisons](../tests/browser/fixtures/materialx-noise-check.ts) cover typed graphs and sampled results. Importing arbitrary graph dialects is outside this check.

`materialx/MaterialXColor.js`, `materialx/MaterialXColorTransform.js`, `materialx/MaterialXCore.js`, `materialx/MaterialXNodes.js`, `materialx/MaterialXNoise.js`.

**Math and utility nodes.** [Named function coverage](R187-TSL-MATH-UTILITIES.md) treats aliases separately. [Event tests](../packages/materials/tests/shader-loop-utils.test.mjs) verify repeated pipeline registration. [Render graph checks](../tests/browser/fixtures/pipeline-event-check.ts) verify execution order. Loops must be bounded.

`math/BitcastNode.js`, `math/BitcountNode.js`, `math/ConditionalNode.js`, `math/Hash.js`, `math/MathNode.js`, `math/MathUtils.js`, `math/OperatorNode.js`, `math/PackFloatNode.js`, `math/Packed4x8IntegerNode.js`, `math/TriNoise3D.js`, `math/UnpackFloatNode.js`, `utils/ArrayElementNode.js`, `utils/ConvertNode.js`, `utils/CubeMapNode.js`, `utils/DebugNode.js`, `utils/Discard.js`, `utils/EquirectUV.js`, `utils/EventNode.js`, `utils/FlipNode.js`, `utils/FunctionOverloadingNode.js`, `utils/JoinNode.js`, `utils/LoopNode.js`, `utils/MatcapUV.js`, `utils/MaxMipLevelNode.js`, `utils/MemberNode.js`, `utils/Oscillators.js`, `utils/Packing.js`, `utils/PostProcessingUtils.js`, `utils/RTTNode.js`, `utils/ReflectorNode.js`, `utils/Remap.js`, `utils/RotateNode.js`, `utils/SampleNode.js`, `utils/SetNode.js`, `utils/SplitNode.js`, `utils/SpriteSheetUV.js`, `utils/SpriteUtils.js`, `utils/StorageArrayElementNode.js`, `utils/Timer.js`, `utils/TriplanarTextures.js`, `utils/UVUtils.js`, `utils/ViewportUtils.js`.

**Environment filtering.** [Texture probes](../tests/browser/fixtures/shader-pmrem-texture-check.ts) and [scene capture](../tests/browser/fixtures/shader-pmrem-tsl-check.ts) compare filtered radiance. The native path requires cube input or prior conversion.

`pmrem/PMREMNode.js`, `pmrem/PMREMUtils.js`.

## examples/jsm/tsl (69)

**Backend bridge.** This adapts the r187 WebGL renderer. Native graph registration belongs to the WebGL2 and WebGPU packages. No compatibility with the upstream handler object is assumed.

`WebGLNodesHandler.js`.

**Direct display comparisons.** [LUT grading](../tests/browser/fixtures/inspector-grading-page.mjs) and [adaptive sharpening](../tests/browser/fixtures/contrast-adaptive-sharpen-page.mjs) use add-on nodes. The [composed sepia graph](../tests/browser/fixtures/shader-loop-utils-page.mjs) preserves a fractional alpha across four colors. [Assertions](../tests/browser/fixtures/shader-loop-utils-check.ts) check every half-float lane against r187 and a CPU matrix.

`display/Lut3DNode.js`, `display/Sepia.js`, `display/SharpenNode.js`.

**Camera and stereo composition.** [Stereo display](../packages/render/src/stereo-display.ts) supplies the native camera composition. Automatic eye passes and the add-on inheritance chain are outside the comparison.

`display/AnaglyphPassNode.js`, `display/ParallaxBarrierPassNode.js`, `display/StereoCompositePassNode.js`, `display/StereoPassNode.js`.

**Temporal reconstruction.** Native [temporal antialiasing](../packages/render/src/temporal-antialiasing.ts) and [motion blur](../packages/render/src/motion-blur.ts) use explicit history and motion resources. Add-on history invalidation, recurrent denoising and temporal upscaling are unverified.

`display/AfterImageNode.js`, `display/MotionBlur.js`, `display/RecurrentDenoiseNode.js`, `display/TAAUNode.js`, `display/TRAANode.js`, `display/TemporalReprojectNode.js`, `utils/TAAUtils.js`.

**Screen lighting.** [Postprocessing probes](R187-POSTPROCESSING.md) cover related occlusion and reflection passes. They do not compare the add-on estimators, importance distribution, independent transparency resolve, indirect illumination or subsurface scattering kernels.

`display/GTAONode.js`, `display/GodraysNode.js`, `display/ImportanceSampledEnvironment.js`, `display/OITPassNode.js`, `display/SSAONode.js`, `display/SSGINode.js`, `display/SSRNode.js`, `display/SSSNode.js`.

**Filtering and image composition.** [Pass comparisons](R187-POSTPROCESSING.md) cover related filters, edges and transitions. The [shader ledger](R187-SHADER-ADDONS.md) checks sampled kernels. Neither establishes identical node resource scheduling, FSR reconstruction, randomized kernels or depth weighting.

`display/BilateralBlurNode.js`, `display/BloomNode.js`, `display/DenoiseNode.js`, `display/DepthOfFieldNode.js`, `display/FSR1Node.js`, `display/FXAANode.js`, `display/GaussianBlurNode.js`, `display/LensflareNode.js`, `display/OutlineNode.js`, `display/PixelationPassNode.js`, `display/SMAANode.js`, `display/SSAAPassNode.js`, `display/TransitionNode.js`, `display/boxBlur.js`, `display/depthAwareBlend.js`, `display/depthAwareBlur.js`, `display/hashBlur.js`, `display/lensDirt.js`, `display/radialBlur.js`.

**Stylized display.** [Color and image effects](R187-SHADER-ADDONS.md) have separate shader references. CRT, retro palettes and the add-on shape composition have no direct comparison here. Add-on parameter defaults and blend ordering remain outside the pass checks.

`display/BleachBypass.js`, `display/CRT.js`, `display/ChromaticAberrationNode.js`, `display/DotScreenNode.js`, `display/FilmNode.js`, `display/RGBShiftNode.js`, `display/RetroPassNode.js`, `display/Shape.js`, `display/SobelOperatorNode.js`.

**Lighting and data records.** [Cluster assignment](../packages/render/tests/clustered-lights.test.mjs) checks point and spot sphere membership in logarithmic slices. [Probe-grid baking](../packages/render/src/bake-light-probe-grid.ts) uses native storage. Dynamic node dispatch and private light data layouts are outside these results.

`lighting/ClusteredLightsNode.js`, `lighting/DynamicLightsNode.js`, `lighting/LightProbeGridNode.js`, `lighting/data/AmbientLightDataNode.js`, `lighting/data/DirectionalLightDataNode.js`, `lighting/data/HemisphereLightDataNode.js`, `lighting/data/PointLightDataNode.js`, `lighting/data/SpotLightDataNode.js`.

**Procedural math.** The [Bayer comparison](../tests/browser/fixtures/shader-loop-utils-page.mjs) checks the four horizontal phases of the procedural dither at eight steps. It does not sample the embedded 16×16 texture. Curl and Voronoi add-on kernels have no direct comparison. MaterialX noise uses a separate reference.

`math/Bayer.js`, `math/curlNoise.js`, `math/voronoiNoise.js`.

**Tiled shadows.** The [native shadow fixtures](../tests/browser/fixtures/shader-shadow-nodes-check.ts) compare shadow sampling. Add-on tile allocation and its visualization helper have no direct coverage.

`shadows/TileShadowNode.js`, `shadows/TileShadowNodeHelper.js`.

**Additional utilities.** [Material and volume cases](R187-MATERIALS.md) use native graph composition. Ground projection, analytic noise sequences, add-on raymarch stepping, soft particle fades and specular helper details remain unverified against these specific modules.

`utils/GroundedSkybox.js`, `utils/RNoise.js`, `utils/Raymarching.js`, `utils/SoftParticles.js`, `utils/SpecularHelpers.js`.

## examples/jsm/pipelines (2)

**Meshlet selection.** [Indexed CPU draws](../packages/fourjs/tests/meshlet-draw.test.ts) provide a portable path. [WebGPU command checks](../packages/fourjs/tests/webgpu-meshlet-draw.test.ts) verify reuse, empty input and failed binding cleanup. [Browser checks](../tests/browser/webgpu/webgpu-gpu-readback.spec.ts) compare selected indices, occlusion and CPU-equivalent pixels. Native callers build static triangle LODs explicitly. Automatic scene interception, deformed and batched meshes and r187 material substitution are outside the comparison.

`MeshletDrawingPipeline.js`.

**Visibility resolution.** [Eligibility tests](../packages/fourjs/tests/visibility-pass.test.ts) cover WebGPU opaque depth-writing triangles, skipped hidden draws, missing attributes and cross-renderer rejection. Toon, transmission, diffuse transmission, anisotropy and iridescence require a caller-selected forward draw. Shadow-only materials require a shadow pass. Unsupported materials fail before drawing. [Readbacks](../tests/browser/webgpu/webgpu-gpu-readback.spec.ts) compare IDs, perspective interpolation, depth, alpha cutoffs and layered lighting with native forward rendering. These are internal cross-checks, without an r187 pipeline pixel oracle.

`VisibilityBufferDrawingPipeline.js`.

## examples/jsm/transpiler (8)

**Offline front end.** The [translator](../tools/transpile-glsl.mjs) parses trusted authoring input into typed graph operations. [Scope and safety tests](../packages/materials/tests/glsl-offline.test.mjs) cover sampler selection, ShaderToy bindings, overloads, branch merging, early returns and bounded loops. AST classes, linking tables and tokenizer utilities are implementation details. Unbounded loops and runtime shader text remain excluded.

`AST.js`, `GLSLDecoder.js`, `Linker.js`, `ShaderToyDecoder.js`, `Transpiler.js`, `TranspilerUtils.js`.

**Output targets.** [Module tests](../packages/materials/tests/glsl-tsl-module.test.mjs) check both output paths, matching refusals and the r187 call-site divergence for helper outputs. Native output is graph JSON or an importable TSL factory. WGSL is a comparison target. [Rendered module comparisons](../tests/browser/fixtures/offline-tsl-check.ts) use native, handwritten and r187 references. The [helper fixture](../tests/browser/glsl-outparam.spec.ts) checks caller writeback where r187 TSL passes arguments by value.

`TSLEncoder.js`, `WGSLEncoder.js`.
