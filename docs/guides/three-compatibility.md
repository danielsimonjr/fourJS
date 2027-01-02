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

| Application import                                                              | Umbrella package subpath                                                           |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `three`                                                                         | `./compat/three`                                                                   |
| `three/webgpu`                                                                  | `./compat/webgpu`                                                                  |
| `three/tsl`                                                                     | `./compat/tsl`                                                                     |
| `three/addons/controls/OrbitControls.js`                                        | `./compat/addons/controls/OrbitControls.js`                                        |
| `three/addons/controls/MapControls.js`                                          | `./compat/addons/controls/MapControls.js`                                          |
| `three/addons/controls/TransformControls.js`                                    | `./compat/addons/controls/TransformControls.js`                                    |
| `three/addons/loaders/GLTFLoader.js`                                            | `./compat/addons/loaders/GLTFLoader.js`                                            |
| `three/addons/exporters/GLTFExporter.js`                                        | `./compat/addons/exporters/GLTFExporter.js`                                        |
| `three/addons/loaders/PLYLoader.js`                                             | `./compat/addons/loaders/PLYLoader.js`                                             |
| `three/addons/loaders/STLLoader.js`                                             | `./compat/addons/loaders/STLLoader.js`                                             |
| `three/addons/loaders/XYZLoader.js`                                             | `./compat/addons/loaders/XYZLoader.js`                                             |
| `three/addons/math/ImprovedNoise.js`                                            | `./compat/addons/math/ImprovedNoise.js`                                            |
| `three/addons/math/SimplexNoise.js`                                             | `./compat/addons/math/SimplexNoise.js`                                             |
| `three/addons/textures/FlakesTexture.js`                                        | `./compat/addons/textures/FlakesTexture.js`                                        |
| `three/addons/lights/LightProbeGenerator.js`                                    | `./compat/addons/lights/LightProbeGenerator.js`                                    |
| `three/addons/csm/CSMFrustum.js`                                                | `./compat/addons/csm/CSMFrustum.js`                                                |
| `three/addons/csm/CSM.js`                                                       | `./compat/addons/csm/CSM.js`                                                       |
| `three/addons/csm/CSMHelper.js`                                                 | `./compat/addons/csm/CSMHelper.js`                                                 |
| `three/addons/misc/ConvexObjectBreaker.js`                                      | `./compat/addons/misc/ConvexObjectBreaker.js`                                      |
| `three/addons/utils/GeometryCompressionUtils.js`                                | `./compat/addons/utils/GeometryCompressionUtils.js`                                |
| `three/addons/utils/MeshletGeometryUtils.js`                                    | `./compat/addons/utils/MeshletGeometryUtils.js`                                    |
| `three/addons/utils/UVsDebug.js`                                                | `./compat/addons/utils/UVsDebug.js`                                                |
| `three/addons/loaders/lwo/IFFParser.js`                                         | `./compat/addons/loaders/lwo/IFFParser.js`                                         |
| `three/addons/loaders/lwo/LWO2Parser.js`                                        | `./compat/addons/loaders/lwo/LWO2Parser.js`                                        |
| `three/addons/loaders/lwo/LWO3Parser.js`                                        | `./compat/addons/loaders/lwo/LWO3Parser.js`                                        |
| `three/addons/loaders/usd/USDAParser.js`                                        | `./compat/addons/loaders/usd/USDAParser.js`                                        |
| `three/addons/loaders/usd/USDCParser.js`                                        | `./compat/addons/loaders/usd/USDCParser.js`                                        |
| `three/addons/loaders/usd/USDComposer.js`                                       | `./compat/addons/loaders/usd/USDComposer.js`                                       |
| `three/addons/loaders/collada/ColladaParser.js`                                 | `./compat/addons/loaders/collada/ColladaParser.js`                                 |
| `three/addons/loaders/collada/ColladaComposer.js`                               | `./compat/addons/loaders/collada/ColladaComposer.js`                               |
| `three/addons/loaders/materialx/MaterialXArchive.js`                            | `./compat/addons/loaders/materialx/MaterialXArchive.js`                            |
| `three/addons/loaders/materialx/MaterialXDocument.js`                           | `./compat/addons/loaders/materialx/MaterialXDocument.js`                           |
| `three/addons/loaders/materialx/MaterialXHextile.js`                            | `./compat/addons/loaders/materialx/MaterialXHextile.js`                            |
| `three/addons/loaders/materialx/MaterialXInterfaceValidation.js`                | `./compat/addons/loaders/materialx/MaterialXInterfaceValidation.js`                |
| `three/addons/loaders/materialx/MaterialXLog.js`                                | `./compat/addons/loaders/materialx/MaterialXLog.js`                                |
| `three/addons/loaders/materialx/MaterialXNodeDefs.js`                           | `./compat/addons/loaders/materialx/MaterialXNodeDefs.js`                           |
| `three/addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js`              | `./compat/addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js`              |
| `three/addons/loaders/materialx/MaterialXNodeLibrary.js`                        | `./compat/addons/loaders/materialx/MaterialXNodeLibrary.js`                        |
| `three/addons/loaders/materialx/MaterialXSurfaceMappings.js`                    | `./compat/addons/loaders/materialx/MaterialXSurfaceMappings.js`                    |
| `three/addons/loaders/materialx/MaterialXUtils.js`                              | `./compat/addons/loaders/materialx/MaterialXUtils.js`                              |
| `three/addons/loaders/materialx/compile/MaterialXCompileRegistry.js`            | `./compat/addons/loaders/materialx/compile/MaterialXCompileRegistry.js`            |
| `three/addons/loaders/materialx/parse/MaterialXParser.js`                       | `./compat/addons/loaders/materialx/parse/MaterialXParser.js`                       |
| `three/addons/inspector/extensions/color-grading/ColorGrading.js`               | `./compat/addons/inspector/extensions/color-grading/ColorGrading.js`               |
| `three/addons/inspector/extensions/color-grading/ColorWheel.js`                 | `./compat/addons/inspector/extensions/color-grading/ColorWheel.js`                 |
| `three/addons/inspector/extensions/color-grading/CurveEditor.js`                | `./compat/addons/inspector/extensions/color-grading/CurveEditor.js`                |
| `three/addons/inspector/extensions/color-grading/LUT3DStyle.js`                 | `./compat/addons/inspector/extensions/color-grading/LUT3DStyle.js`                 |
| `three/addons/inspector/extensions/color-grading/LUTMath.js`                    | `./compat/addons/inspector/extensions/color-grading/LUTMath.js`                    |
| `three/addons/inspector/extensions/color-grading/modules/BrightnessModule.js`   | `./compat/addons/inspector/extensions/color-grading/modules/BrightnessModule.js`   |
| `three/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js`   | `./compat/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js`   |
| `three/addons/inspector/extensions/color-grading/modules/ContrastModule.js`     | `./compat/addons/inspector/extensions/color-grading/modules/ContrastModule.js`     |
| `three/addons/inspector/extensions/color-grading/modules/CurvesModule.js`       | `./compat/addons/inspector/extensions/color-grading/modules/CurvesModule.js`       |
| `three/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js`  | `./compat/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js`  |
| `three/addons/inspector/extensions/color-grading/modules/ExposureModule.js`     | `./compat/addons/inspector/extensions/color-grading/modules/ExposureModule.js`     |
| `three/addons/inspector/extensions/color-grading/modules/HueModule.js`          | `./compat/addons/inspector/extensions/color-grading/modules/HueModule.js`          |
| `three/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js` | `./compat/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js` |
| `three/addons/inspector/extensions/color-grading/modules/Module.js`             | `./compat/addons/inspector/extensions/color-grading/modules/Module.js`             |
| `three/addons/inspector/extensions/color-grading/modules/OutputModule.js`       | `./compat/addons/inspector/extensions/color-grading/modules/OutputModule.js`       |
| `three/addons/inspector/extensions/color-grading/modules/RendererModule.js`     | `./compat/addons/inspector/extensions/color-grading/modules/RendererModule.js`     |
| `three/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js`  | `./compat/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js`  |
| `three/addons/inspector/extensions/color-grading/modules/SaturationModule.js`   | `./compat/addons/inspector/extensions/color-grading/modules/SaturationModule.js`   |
| `three/addons/inspector/extensions/color-grading/modules/VibranceModule.js`     | `./compat/addons/inspector/extensions/color-grading/modules/VibranceModule.js`     |
| `three/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js` | `./compat/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js` |
| `three/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js`                 | `./compat/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js`                 |
| `three/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js`                 | `./compat/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js`                 |
| `three/addons/transpiler/AST.js`                                                | `./compat/addons/transpiler/AST.js`                                                |
| `three/addons/transpiler/GLSLDecoder.js`                                        | `./compat/addons/transpiler/GLSLDecoder.js`                                        |
| `three/addons/transpiler/Linker.js`                                             | `./compat/addons/transpiler/Linker.js`                                             |
| `three/addons/transpiler/ShaderToyDecoder.js`                                   | `./compat/addons/transpiler/ShaderToyDecoder.js`                                   |
| `three/addons/transpiler/TSLEncoder.js`                                         | `./compat/addons/transpiler/TSLEncoder.js`                                         |
| `three/addons/transpiler/Transpiler.js`                                         | `./compat/addons/transpiler/Transpiler.js`                                         |
| `three/addons/transpiler/TranspilerUtils.js`                                    | `./compat/addons/transpiler/TranspilerUtils.js`                                    |
| `three/addons/transpiler/WGSLEncoder.js`                                        | `./compat/addons/transpiler/WGSLEncoder.js`                                        |
| `three/addons/loaders/TTFLoader.js`                                             | `./compat/addons/loaders/TTFLoader.js`                                             |
| `three/addons/objects/GaussianSplat.js`                                         | `./compat/addons/objects/GaussianSplat.js`                                         |
| `three/addons/utils/GaussianSplatUtils.js`                                      | `./compat/addons/utils/GaussianSplatUtils.js`                                      |
| `three/addons/renderers/Projector.js`                                           | `./compat/addons/renderers/Projector.js`                                           |
| `three/addons/renderers/SVGRenderer.js`                                         | `./compat/addons/renderers/SVGRenderer.js`                                         |
| `three/addons/webxr/VRButton.js`                                                | `./compat/addons/webxr/VRButton.js`                                                |
| `three/addons/webxr/ARButton.js`                                                | `./compat/addons/webxr/ARButton.js`                                                |
| `three/addons/webxr/XRButton.js`                                                | `./compat/addons/webxr/XRButton.js`                                                |
| `three/addons/webxr/Text2D.js`                                                  | `./compat/addons/webxr/Text2D.js`                                                  |
| `three/addons/postprocessing/ShaderPass.js`                                     | `./compat/addons/postprocessing/ShaderPass.js`                                     |
| `three/addons/shaders/ACESFilmicToneMappingShader.js`                           | `./compat/addons/shaders/ACESFilmicToneMappingShader.js`                           |
| `three/addons/shaders/BasicShader.js`                                           | `./compat/addons/shaders/BasicShader.js`                                           |
| `three/addons/shaders/BleachBypassShader.js`                                    | `./compat/addons/shaders/BleachBypassShader.js`                                    |
| `three/addons/shaders/BlendShader.js`                                           | `./compat/addons/shaders/BlendShader.js`                                           |
| `three/addons/shaders/BrightnessContrastShader.js`                              | `./compat/addons/shaders/BrightnessContrastShader.js`                              |
| `three/addons/shaders/ColorCorrectionShader.js`                                 | `./compat/addons/shaders/ColorCorrectionShader.js`                                 |
| `three/addons/shaders/ColorifyShader.js`                                        | `./compat/addons/shaders/ColorifyShader.js`                                        |
| `three/addons/shaders/ConvolutionShader.js`                                     | `./compat/addons/shaders/ConvolutionShader.js`                                     |
| `three/addons/shaders/CopyShader.js`                                            | `./compat/addons/shaders/CopyShader.js`                                            |
| `three/addons/shaders/DOFMipMapShader.js`                                       | `./compat/addons/shaders/DOFMipMapShader.js`                                       |
| `three/addons/shaders/ExposureShader.js`                                        | `./compat/addons/shaders/ExposureShader.js`                                        |
| `three/addons/shaders/FXAAShader.js`                                            | `./compat/addons/shaders/FXAAShader.js`                                            |
| `three/addons/shaders/FocusShader.js`                                           | `./compat/addons/shaders/FocusShader.js`                                           |
| `three/addons/shaders/FreiChenShader.js`                                        | `./compat/addons/shaders/FreiChenShader.js`                                        |
| `three/addons/shaders/GammaCorrectionShader.js`                                 | `./compat/addons/shaders/GammaCorrectionShader.js`                                 |
| `three/addons/shaders/HorizontalBlurShader.js`                                  | `./compat/addons/shaders/HorizontalBlurShader.js`                                  |
| `three/addons/shaders/HorizontalTiltShiftShader.js`                             | `./compat/addons/shaders/HorizontalTiltShiftShader.js`                             |
| `three/addons/shaders/HueSaturationShader.js`                                   | `./compat/addons/shaders/HueSaturationShader.js`                                   |
| `three/addons/shaders/KaleidoShader.js`                                         | `./compat/addons/shaders/KaleidoShader.js`                                         |
| `three/addons/shaders/LuminosityHighPassShader.js`                              | `./compat/addons/shaders/LuminosityHighPassShader.js`                              |
| `three/addons/shaders/LuminosityShader.js`                                      | `./compat/addons/shaders/LuminosityShader.js`                                      |
| `three/addons/shaders/MirrorShader.js`                                          | `./compat/addons/shaders/MirrorShader.js`                                          |
| `three/addons/shaders/NormalMapShader.js`                                       | `./compat/addons/shaders/NormalMapShader.js`                                       |
| `three/addons/shaders/OutputShader.js`                                          | `./compat/addons/shaders/OutputShader.js`                                          |
| `three/addons/shaders/RGBShiftShader.js`                                        | `./compat/addons/shaders/RGBShiftShader.js`                                        |
| `three/addons/shaders/SepiaShader.js`                                           | `./compat/addons/shaders/SepiaShader.js`                                           |
| `three/addons/shaders/SobelOperatorShader.js`                                   | `./compat/addons/shaders/SobelOperatorShader.js`                                   |
| `three/addons/shaders/TechnicolorShader.js`                                     | `./compat/addons/shaders/TechnicolorShader.js`                                     |
| `three/addons/shaders/TriangleBlurShader.js`                                    | `./compat/addons/shaders/TriangleBlurShader.js`                                    |
| `three/addons/shaders/UnpackDepthRGBAShader.js`                                 | `./compat/addons/shaders/UnpackDepthRGBAShader.js`                                 |
| `three/addons/shaders/VerticalBlurShader.js`                                    | `./compat/addons/shaders/VerticalBlurShader.js`                                    |
| `three/addons/shaders/VerticalTiltShiftShader.js`                               | `./compat/addons/shaders/VerticalTiltShiftShader.js`                               |
| `three/addons/shaders/VignetteShader.js`                                        | `./compat/addons/shaders/VignetteShader.js`                                        |
| `three/addons/csm/CSMShader.js`                                                 | `./compat/addons/csm/CSMShader.js`                                                 |
| `three/addons/shaders/ToonShader.js`                                            | `./compat/addons/shaders/ToonShader.js`                                            |
| `three/addons/shaders/SubsurfaceScatteringShader.js`                            | `./compat/addons/shaders/SubsurfaceScatteringShader.js`                            |
| `three/addons/shaders/VolumeShader.js`                                          | `./compat/addons/shaders/VolumeShader.js`                                          |
| `three/addons/shaders/WaterRefractionShader.js`                                 | `./compat/addons/shaders/WaterRefractionShader.js`                                 |
| `three/addons/shaders/BokehShader2.js`                                          | `./compat/addons/shaders/BokehShader2.js`                                          |
| `three/addons/shaders/DepthLimitedBlurShader.js`                                | `./compat/addons/shaders/DepthLimitedBlurShader.js`                                |
| `three/addons/shaders/GTAOShader.js`                                            | `./compat/addons/shaders/GTAOShader.js`                                            |
| `three/addons/shaders/PoissonDenoiseShader.js`                                  | `./compat/addons/shaders/PoissonDenoiseShader.js`                                  |
| `three/addons/shaders/SMAAShader.js`                                            | `./compat/addons/shaders/SMAAShader.js`                                            |
| `three/addons/shaders/SSAOShader.js`                                            | `./compat/addons/shaders/SSAOShader.js`                                            |
| `three/addons/shaders/SSRShader.js`                                             | `./compat/addons/shaders/SSRShader.js`                                             |
| `three/addons/shaders/AfterimageShader.js`                                      | `./compat/addons/shaders/AfterimageShader.js`                                      |
| `three/addons/shaders/BokehShader.js`                                           | `./compat/addons/shaders/BokehShader.js`                                           |
| `three/addons/shaders/DigitalGlitch.js`                                         | `./compat/addons/shaders/DigitalGlitch.js`                                         |
| `three/addons/shaders/DotScreenShader.js`                                       | `./compat/addons/shaders/DotScreenShader.js`                                       |
| `three/addons/shaders/FilmShader.js`                                            | `./compat/addons/shaders/FilmShader.js`                                            |
| `three/addons/shaders/HalftoneShader.js`                                        | `./compat/addons/shaders/HalftoneShader.js`                                        |
| `three/addons/shaders/SAOShader.js`                                             | `./compat/addons/shaders/SAOShader.js`                                             |
| `three/addons/shaders/VelocityShader.js`                                        | `./compat/addons/shaders/VelocityShader.js`                                        |
| `three/addons/misc/Volume.js`                                                   | `./compat/addons/misc/Volume.js`                                                   |
| `three/addons/misc/VolumeSlice.js`                                              | `./compat/addons/misc/VolumeSlice.js`                                              |
| `three/addons/misc/MorphAnimMesh.js`                                            | `./compat/addons/misc/MorphAnimMesh.js`                                            |
| `three/addons/misc/MorphBlendMesh.js`                                           | `./compat/addons/misc/MorphBlendMesh.js`                                           |
| `three/addons/misc/TileCreasedNormalsPlugin.js`                                 | `./compat/addons/misc/TileCreasedNormalsPlugin.js`                                 |
| `three/addons/materials/WoodNodeMaterial.js`                                    | `./compat/addons/materials/WoodNodeMaterial.js`                                    |
| `three/addons/materials/LDrawConditionalLineMaterial.js`                        | `./compat/addons/materials/LDrawConditionalLineMaterial.js`                        |
| `three/addons/materials/LDrawConditionalLineNodeMaterial.js`                    | `./compat/addons/materials/LDrawConditionalLineNodeMaterial.js`                    |
| `three/addons/utils/WebGLTextureUtils.js`                                       | `./compat/addons/utils/WebGLTextureUtils.js`                                       |
| `three/addons/utils/WebGPUTextureUtils.js`                                      | `./compat/addons/utils/WebGPUTextureUtils.js`                                      |
| `three/addons/interaction/InteractionManager.js`                                | `./compat/addons/interaction/InteractionManager.js`                                |
| `three/addons/lighting/LightProbeGrid.js`                                       | `./compat/addons/lighting/LightProbeGrid.js`                                       |
| `three/addons/lighting/LightProbeGridWebGL.js`                                  | `./compat/addons/lighting/LightProbeGridWebGL.js`                                  |
| `three/addons/lighting/LightProbeGridUtils.js`                                  | `./compat/addons/lighting/LightProbeGridUtils.js`                                  |
| `three/addons/helpers/LightProbeGridHelper.js`                                  | `./compat/addons/helpers/LightProbeGridHelper.js`                                  |
| `three/addons/helpers/LightProbeGridHelperWebGL.js`                             | `./compat/addons/helpers/LightProbeGridHelperWebGL.js`                             |
| `three/addons/lights/RectAreaLightUniformsLib.js`                               | `./compat/addons/lights/RectAreaLightUniformsLib.js`                               |
| `three/addons/lights/RectAreaLightTexturesLib.js`                               | `./compat/addons/lights/RectAreaLightTexturesLib.js`                               |
| `three/addons/lights/SunLight.js`                                               | `./compat/addons/lights/SunLight.js`                                               |
| `three/addons/lights/SunLightShadow.js`                                         | `./compat/addons/lights/SunLightShadow.js`                                         |
| `three/addons/physics/RapierPhysics.js`                                         | `./compat/addons/physics/RapierPhysics.js`                                         |
| `three/addons/helpers/RapierHelper.js`                                          | `./compat/addons/helpers/RapierHelper.js`                                          |
| `three/addons/generators/CityGenerator.js`                                      | `./compat/addons/generators/CityGenerator.js`                                      |
| `three/addons/generators/ForestGenerator.js`                                    | `./compat/addons/generators/ForestGenerator.js`                                    |
| `three/addons/generators/TerrainGenerator.js`                                   | `./compat/addons/generators/TerrainGenerator.js`                                   |
| `three/addons/generators/TreeGenerator.js`                                      | `./compat/addons/generators/TreeGenerator.js`                                      |
| `three/addons/generators/city/BenchGenerator.js`                                | `./compat/addons/generators/city/BenchGenerator.js`                                |
| `three/addons/generators/city/CarGenerator.js`                                  | `./compat/addons/generators/city/CarGenerator.js`                                  |
| `three/addons/generators/city/CityGeneratorUtils.js`                            | `./compat/addons/generators/city/CityGeneratorUtils.js`                            |
| `three/addons/generators/city/HydrantGenerator.js`                              | `./compat/addons/generators/city/HydrantGenerator.js`                              |
| `three/addons/generators/city/InstancedMeshGenerator.js`                        | `./compat/addons/generators/city/InstancedMeshGenerator.js`                        |
| `three/addons/generators/city/PersonGenerator.js`                               | `./compat/addons/generators/city/PersonGenerator.js`                               |
| `three/addons/generators/city/SidewalkGenerator.js`                             | `./compat/addons/generators/city/SidewalkGenerator.js`                             |
| `three/addons/generators/city/SkyscraperGenerator.js`                           | `./compat/addons/generators/city/SkyscraperGenerator.js`                           |
| `three/addons/generators/city/StreetTreeGenerator.js`                           | `./compat/addons/generators/city/StreetTreeGenerator.js`                           |
| `three/addons/generators/city/StreetlightGenerator.js`                          | `./compat/addons/generators/city/StreetlightGenerator.js`                          |
| `three/addons/generators/city/TrafficlightGenerator.js`                         | `./compat/addons/generators/city/TrafficlightGenerator.js`                         |
| `three/addons/generators/city/TrashcanGenerator.js`                             | `./compat/addons/generators/city/TrashcanGenerator.js`                             |
| `three/addons/misc/GPUComputationRenderer.js`                                   | `./compat/addons/misc/GPUComputationRenderer.js`                                   |
| `three/addons/misc/MD2Character.js`                                             | `./compat/addons/misc/MD2Character.js`                                             |
| `three/addons/misc/MD2CharacterComplex.js`                                      | `./compat/addons/misc/MD2CharacterComplex.js`                                      |
| `three/addons/misc/ProgressiveLightMap.js`                                      | `./compat/addons/misc/ProgressiveLightMap.js`                                      |
| `three/addons/misc/ProgressiveLightMapGPU.js`                                   | `./compat/addons/misc/ProgressiveLightMapGPU.js`                                   |
| `three/addons/misc/RollerCoaster.js`                                            | `./compat/addons/misc/RollerCoaster.js`                                            |
| `three/addons/misc/Sculptor.js`                                                 | `./compat/addons/misc/Sculptor.js`                                                 |
| `three/addons/misc/SculptorMesh.js`                                             | `./compat/addons/misc/SculptorMesh.js`                                             |
| `three/addons/misc/SculptorTools.js`                                            | `./compat/addons/misc/SculptorTools.js`                                            |
| `three/addons/misc/SculptorUtils.js`                                            | `./compat/addons/misc/SculptorUtils.js`                                            |

On 2026-12-31 the runtime name inventory found 352 of 443 exports on `three`, 355 of 637 on `three/webgpu` and 100 of 819 on `three/tsl`. The [TSL add-on list](../R187-PARITY-STATUS.md#tsl-math-shadows-and-webgl-nodes) records available exports and gaps. The 180 listed add-on modules expose their recorded named exports with zero missing names or type differences. The 211 shared constants and constant groups describe the targeted revision. For example, `REVISION` identifies the compatibility target, independent of the fourJS package version. The [inventory command](../R187-METHOD-REVIEW.md#import-coverage) lists the missing names.
`RectAreaLightUniformsLib.init()` and `RectAreaLightTexturesLib.init()` succeed but create nothing, because fourJS area lights need no LTC table. Each `RectAreaLightTexturesLib.LTC_*` texture throws an error when it is read.
`RapierPhysics` uses the exact triangles of a plain `BufferGeometry`. It also supports box, sphere, icosahedron, cylinder, capsule and cone geometries. For any other geometry type it logs an error and adds no body.
`ForestGenerator` places 5,000 trees by default, not 500,000, because each tree is a separate scene node. `setCameraPosition()` hides distant trees with the r187 `from` and `to` distances.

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
- **Inspector** provides the 19 `three/addons/inspector/*` core, `ui/*`, and `tabs/*` routes (`Inspector`, `RendererInspector`, `Extension`, `Storage`, `tabs/{Console,Memory,Parameters,Performance,Settings,Timeline,Viewer}`, `ui/{Graph,Item,List,Profiler,Style,Tab,Values,utils}`) backed by native fourJS resource allocation counters and `groupTimelineCalls`.
- **Physics, curve flow, and offscreen helpers** provide `three/addons/physics/{AmmoPhysics,JoltPhysics}.js` backed natively by `@fourjs/physics` + `@fourjs/physics-rapier`, `three/addons/modifiers/CurveModifierGPU.js` backed by `CurveFlow`, and `three/addons/offscreen/{jank,offscreen,scene}.js`. Call `step` to advance the physics world. Each mesh owns one body, so the setters throw for an instance index other than 0. `offscreen/scene.js` draws to the supplied canvas with WebGL2. `CurveModifierGPU.js` deforms every mesh of the clone. `SunLightNode.js`, `SunShadowNode.js` and `CSMShadowNode.js` have no route, because they extend the r187 light node graph and the native renderer applies sun light and shadows itself.
- **Counting sort** supports the CPU path of `three/addons/gpgpu/CountingSort.js`. Call `computeCPU` with a function that maps an element index to an integer bin, then read `orderAttribute`. `compute`, `setBinNode`, `orderRead` and `enableWebGLBuffers` throw, because this layer has no TSL storage buffers or compute passes.
- **Renderer-attached lighting and pipelines** have no alias. This applies to `ClusteredLighting`, `DynamicLighting`, `LightMapper`, `lighting/vxgi/*`, `BitonicSort`, `MeshletDrawingPipeline` and `VisibilityBufferDrawingPipeline`. They need renderer hooks or TSL scene inputs that this layer does not provide. Use the native `assignClusteredLights`, `LightMapper` and `VoxelConeTracer` from `@fourjs/render`, and `createSceneVoxelVolume` and `MeshletDraw` from `fourJS`.
- **TSL jitter** provides `computeHaltonOffsets` from `three/addons/tsl/utils/TAAUtils.js`.
- **WebXR hands, controllers, planes, light estimation, and glTF Gaussian splats** provide `three/addons/webxr/*` (`OculusHandModel`, `OculusHandPointerModel`, `WebGLXRFallback`, `XRControllerModelFactory`, `XREstimatedLight`, `XRHandMeshModel`, `XRHandModelFactory`, `XRHandPrimitiveModel`, `XRPlanes`) and `three/addons/loaders/GLTFGaussianSplatLoaderExtension.js` over native `@fourjs/render` `GaussianSplatMesh`.

Use [the method review](../R187-METHOD-REVIEW.md) to find native comparisons. Those comparisons include internal renderer behavior, constructor slots and empty base methods. Some have no public adapter. The aliases do not provide a universal substitute for every r187 package, add-on or private module.
