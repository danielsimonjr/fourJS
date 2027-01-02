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
| `three/tsl`                                                                     | `./compat/tsl`                                                                     |
| `three/webgpu`                                                                  | `./compat/webgpu`                                                                  |
| `three`                                                                         | `./compat/three`                                                                   |
| `three/addons/animation/AnimationClipCreator.js`                                | `./compat/addons/animation/AnimationClipCreator.js`                                |
| `three/addons/animation/CCDIKSolver.js`                                         | `./compat/addons/animation/CCDIKSolver.js`                                         |
| `three/addons/capabilities/WebGL.js`                                            | `./compat/addons/capabilities/WebGL.js`                                            |
| `three/addons/capabilities/WebGPU.js`                                           | `./compat/addons/capabilities/WebGPU.js`                                           |
| `three/addons/controls/ArcballControls.js`                                      | `./compat/addons/controls/ArcballControls.js`                                      |
| `three/addons/controls/DragControls.js`                                         | `./compat/addons/controls/DragControls.js`                                         |
| `three/addons/controls/FirstPersonControls.js`                                  | `./compat/addons/controls/FirstPersonControls.js`                                  |
| `three/addons/controls/FlyControls.js`                                          | `./compat/addons/controls/FlyControls.js`                                          |
| `three/addons/controls/MapControls.js`                                          | `./compat/addons/controls/MapControls.js`                                          |
| `three/addons/controls/OrbitControls.js`                                        | `./compat/addons/controls/OrbitControls.js`                                        |
| `three/addons/controls/PointerLockControls.js`                                  | `./compat/addons/controls/PointerLockControls.js`                                  |
| `three/addons/controls/TrackballControls.js`                                    | `./compat/addons/controls/TrackballControls.js`                                    |
| `three/addons/controls/TransformControls.js`                                    | `./compat/addons/controls/TransformControls.js`                                    |
| `three/addons/csm/CSM.js`                                                       | `./compat/addons/csm/CSM.js`                                                       |
| `three/addons/csm/CSMFrustum.js`                                                | `./compat/addons/csm/CSMFrustum.js`                                                |
| `three/addons/csm/CSMHelper.js`                                                 | `./compat/addons/csm/CSMHelper.js`                                                 |
| `three/addons/csm/CSMShader.js`                                                 | `./compat/addons/csm/CSMShader.js`                                                 |
| `three/addons/curves/CurveExtras.js`                                            | `./compat/addons/curves/CurveExtras.js`                                            |
| `three/addons/curves/NURBSCurve.js`                                             | `./compat/addons/curves/NURBSCurve.js`                                             |
| `three/addons/curves/NURBSSurface.js`                                           | `./compat/addons/curves/NURBSSurface.js`                                           |
| `three/addons/curves/NURBSUtils.js`                                             | `./compat/addons/curves/NURBSUtils.js`                                             |
| `three/addons/curves/NURBSVolume.js`                                            | `./compat/addons/curves/NURBSVolume.js`                                            |
| `three/addons/effects/AsciiEffect.js`                                           | `./compat/addons/effects/AsciiEffect.js`                                           |
| `three/addons/environments/ColorEnvironment.js`                                 | `./compat/addons/environments/ColorEnvironment.js`                                 |
| `three/addons/environments/DebugEnvironment.js`                                 | `./compat/addons/environments/DebugEnvironment.js`                                 |
| `three/addons/environments/RoomEnvironment.js`                                  | `./compat/addons/environments/RoomEnvironment.js`                                  |
| `three/addons/exporters/DRACOExporter.js`                                       | `./compat/addons/exporters/DRACOExporter.js`                                       |
| `three/addons/exporters/EXRExporter.js`                                         | `./compat/addons/exporters/EXRExporter.js`                                         |
| `three/addons/exporters/GLTFExporter.js`                                        | `./compat/addons/exporters/GLTFExporter.js`                                        |
| `three/addons/exporters/KTX2Exporter.js`                                        | `./compat/addons/exporters/KTX2Exporter.js`                                        |
| `three/addons/exporters/OBJExporter.js`                                         | `./compat/addons/exporters/OBJExporter.js`                                         |
| `three/addons/exporters/PLYExporter.js`                                         | `./compat/addons/exporters/PLYExporter.js`                                         |
| `three/addons/exporters/STLExporter.js`                                         | `./compat/addons/exporters/STLExporter.js`                                         |
| `three/addons/exporters/USDZExporter.js`                                        | `./compat/addons/exporters/USDZExporter.js`                                        |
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
| `three/addons/geometries/BoxLineGeometry.js`                                    | `./compat/addons/geometries/BoxLineGeometry.js`                                    |
| `three/addons/geometries/ConvexGeometry.js`                                     | `./compat/addons/geometries/ConvexGeometry.js`                                     |
| `three/addons/geometries/DecalGeometry.js`                                      | `./compat/addons/geometries/DecalGeometry.js`                                      |
| `three/addons/geometries/LoftGeometry.js`                                       | `./compat/addons/geometries/LoftGeometry.js`                                       |
| `three/addons/geometries/ParametricFunctions.js`                                | `./compat/addons/geometries/ParametricFunctions.js`                                |
| `three/addons/geometries/ParametricGeometry.js`                                 | `./compat/addons/geometries/ParametricGeometry.js`                                 |
| `three/addons/geometries/RoundedBoxGeometry.js`                                 | `./compat/addons/geometries/RoundedBoxGeometry.js`                                 |
| `three/addons/geometries/TeapotGeometry.js`                                     | `./compat/addons/geometries/TeapotGeometry.js`                                     |
| `three/addons/geometries/TextGeometry.js`                                       | `./compat/addons/geometries/TextGeometry.js`                                       |
| `three/addons/helpers/AnimationPathHelper.js`                                   | `./compat/addons/helpers/AnimationPathHelper.js`                                   |
| `three/addons/helpers/LightProbeGridHelper.js`                                  | `./compat/addons/helpers/LightProbeGridHelper.js`                                  |
| `three/addons/helpers/LightProbeGridHelperWebGL.js`                             | `./compat/addons/helpers/LightProbeGridHelperWebGL.js`                             |
| `three/addons/helpers/LightProbeHelper.js`                                      | `./compat/addons/helpers/LightProbeHelper.js`                                      |
| `three/addons/helpers/OctreeHelper.js`                                          | `./compat/addons/helpers/OctreeHelper.js`                                          |
| `three/addons/helpers/PositionalAudioHelper.js`                                 | `./compat/addons/helpers/PositionalAudioHelper.js`                                 |
| `three/addons/helpers/RapierHelper.js`                                          | `./compat/addons/helpers/RapierHelper.js`                                          |
| `three/addons/helpers/RectAreaLightHelper.js`                                   | `./compat/addons/helpers/RectAreaLightHelper.js`                                   |
| `three/addons/helpers/TextureHelper.js`                                         | `./compat/addons/helpers/TextureHelper.js`                                         |
| `three/addons/helpers/VertexNormalsHelper.js`                                   | `./compat/addons/helpers/VertexNormalsHelper.js`                                   |
| `three/addons/helpers/VertexTangentsHelper.js`                                  | `./compat/addons/helpers/VertexTangentsHelper.js`                                  |
| `three/addons/helpers/ViewHelper.js`                                            | `./compat/addons/helpers/ViewHelper.js`                                            |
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
| `three/addons/interaction/InteractionManager.js`                                | `./compat/addons/interaction/InteractionManager.js`                                |
| `three/addons/lighting/LightProbeGrid.js`                                       | `./compat/addons/lighting/LightProbeGrid.js`                                       |
| `three/addons/lighting/LightProbeGridUtils.js`                                  | `./compat/addons/lighting/LightProbeGridUtils.js`                                  |
| `three/addons/lighting/LightProbeGridWebGL.js`                                  | `./compat/addons/lighting/LightProbeGridWebGL.js`                                  |
| `three/addons/lights/LightProbeGenerator.js`                                    | `./compat/addons/lights/LightProbeGenerator.js`                                    |
| `three/addons/lights/RectAreaLightTexturesLib.js`                               | `./compat/addons/lights/RectAreaLightTexturesLib.js`                               |
| `three/addons/lights/RectAreaLightUniformsLib.js`                               | `./compat/addons/lights/RectAreaLightUniformsLib.js`                               |
| `three/addons/lights/SunLight.js`                                               | `./compat/addons/lights/SunLight.js`                                               |
| `three/addons/lights/SunLightShadow.js`                                         | `./compat/addons/lights/SunLightShadow.js`                                         |
| `three/addons/lines/Line2.js`                                                   | `./compat/addons/lines/Line2.js`                                                   |
| `three/addons/lines/LineGeometry.js`                                            | `./compat/addons/lines/LineGeometry.js`                                            |
| `three/addons/lines/LineMaterial.js`                                            | `./compat/addons/lines/LineMaterial.js`                                            |
| `three/addons/lines/LineSegments2.js`                                           | `./compat/addons/lines/LineSegments2.js`                                           |
| `three/addons/lines/LineSegmentsGeometry.js`                                    | `./compat/addons/lines/LineSegmentsGeometry.js`                                    |
| `three/addons/lines/Wireframe.js`                                               | `./compat/addons/lines/Wireframe.js`                                               |
| `three/addons/lines/WireframeGeometry2.js`                                      | `./compat/addons/lines/WireframeGeometry2.js`                                      |
| `three/addons/lines/webgpu/Line2.js`                                            | `./compat/addons/lines/webgpu/Line2.js`                                            |
| `three/addons/lines/webgpu/LineSegments2.js`                                    | `./compat/addons/lines/webgpu/LineSegments2.js`                                    |
| `three/addons/lines/webgpu/Wireframe.js`                                        | `./compat/addons/lines/webgpu/Wireframe.js`                                        |
| `three/addons/loaders/3DMLoader.js`                                             | `./compat/addons/loaders/3DMLoader.js`                                             |
| `three/addons/loaders/3MFLoader.js`                                             | `./compat/addons/loaders/3MFLoader.js`                                             |
| `three/addons/loaders/AMFLoader.js`                                             | `./compat/addons/loaders/AMFLoader.js`                                             |
| `three/addons/loaders/BVHLoader.js`                                             | `./compat/addons/loaders/BVHLoader.js`                                             |
| `three/addons/loaders/ColladaLoader.js`                                         | `./compat/addons/loaders/ColladaLoader.js`                                         |
| `three/addons/loaders/DDSLoader.js`                                             | `./compat/addons/loaders/DDSLoader.js`                                             |
| `three/addons/loaders/DRACOLoader.js`                                           | `./compat/addons/loaders/DRACOLoader.js`                                           |
| `three/addons/loaders/EXRLoader.js`                                             | `./compat/addons/loaders/EXRLoader.js`                                             |
| `three/addons/loaders/FBXLoader.js`                                             | `./compat/addons/loaders/FBXLoader.js`                                             |
| `three/addons/loaders/FontLoader.js`                                            | `./compat/addons/loaders/FontLoader.js`                                            |
| `three/addons/loaders/GCodeLoader.js`                                           | `./compat/addons/loaders/GCodeLoader.js`                                           |
| `three/addons/loaders/GLTFLoader.js`                                            | `./compat/addons/loaders/GLTFLoader.js`                                            |
| `three/addons/loaders/GaussianSplatPLYLoader.js`                                | `./compat/addons/loaders/GaussianSplatPLYLoader.js`                                |
| `three/addons/loaders/HDRCubeTextureLoader.js`                                  | `./compat/addons/loaders/HDRCubeTextureLoader.js`                                  |
| `three/addons/loaders/HDRLoader.js`                                             | `./compat/addons/loaders/HDRLoader.js`                                             |
| `three/addons/loaders/IESLoader.js`                                             | `./compat/addons/loaders/IESLoader.js`                                             |
| `three/addons/loaders/JXLLoader.js`                                             | `./compat/addons/loaders/JXLLoader.js`                                             |
| `three/addons/loaders/KMZLoader.js`                                             | `./compat/addons/loaders/KMZLoader.js`                                             |
| `three/addons/loaders/KSPLATLoader.js`                                          | `./compat/addons/loaders/KSPLATLoader.js`                                          |
| `three/addons/loaders/KTX2Loader.js`                                            | `./compat/addons/loaders/KTX2Loader.js`                                            |
| `three/addons/loaders/KTXLoader.js`                                             | `./compat/addons/loaders/KTXLoader.js`                                             |
| `three/addons/loaders/LDrawLoader.js`                                           | `./compat/addons/loaders/LDrawLoader.js`                                           |
| `three/addons/loaders/LUT3dlLoader.js`                                          | `./compat/addons/loaders/LUT3dlLoader.js`                                          |
| `three/addons/loaders/LUTCubeLoader.js`                                         | `./compat/addons/loaders/LUTCubeLoader.js`                                         |
| `three/addons/loaders/LUTImageLoader.js`                                        | `./compat/addons/loaders/LUTImageLoader.js`                                        |
| `three/addons/loaders/LWOLoader.js`                                             | `./compat/addons/loaders/LWOLoader.js`                                             |
| `three/addons/loaders/MD2Loader.js`                                             | `./compat/addons/loaders/MD2Loader.js`                                             |
| `three/addons/loaders/MDDLoader.js`                                             | `./compat/addons/loaders/MDDLoader.js`                                             |
| `three/addons/loaders/MTLLoader.js`                                             | `./compat/addons/loaders/MTLLoader.js`                                             |
| `three/addons/loaders/MaterialXLoader.js`                                       | `./compat/addons/loaders/MaterialXLoader.js`                                       |
| `three/addons/loaders/NRRDLoader.js`                                            | `./compat/addons/loaders/NRRDLoader.js`                                            |
| `three/addons/loaders/OBJLoader.js`                                             | `./compat/addons/loaders/OBJLoader.js`                                             |
| `three/addons/loaders/PCDLoader.js`                                             | `./compat/addons/loaders/PCDLoader.js`                                             |
| `three/addons/loaders/PDBLoader.js`                                             | `./compat/addons/loaders/PDBLoader.js`                                             |
| `three/addons/loaders/PLYLoader.js`                                             | `./compat/addons/loaders/PLYLoader.js`                                             |
| `three/addons/loaders/PVRLoader.js`                                             | `./compat/addons/loaders/PVRLoader.js`                                             |
| `three/addons/loaders/RGBELoader.js`                                            | `./compat/addons/loaders/RGBELoader.js`                                            |
| `three/addons/loaders/SPLATLoader.js`                                           | `./compat/addons/loaders/SPLATLoader.js`                                           |
| `three/addons/loaders/SPZLoader.js`                                             | `./compat/addons/loaders/SPZLoader.js`                                             |
| `three/addons/loaders/STLLoader.js`                                             | `./compat/addons/loaders/STLLoader.js`                                             |
| `three/addons/loaders/SVGLoader.js`                                             | `./compat/addons/loaders/SVGLoader.js`                                             |
| `three/addons/loaders/TDSLoader.js`                                             | `./compat/addons/loaders/TDSLoader.js`                                             |
| `three/addons/loaders/TGALoader.js`                                             | `./compat/addons/loaders/TGALoader.js`                                             |
| `three/addons/loaders/TIFFLoader.js`                                            | `./compat/addons/loaders/TIFFLoader.js`                                            |
| `three/addons/loaders/TTFLoader.js`                                             | `./compat/addons/loaders/TTFLoader.js`                                             |
| `three/addons/loaders/USDLoader.js`                                             | `./compat/addons/loaders/USDLoader.js`                                             |
| `three/addons/loaders/USDZLoader.js`                                            | `./compat/addons/loaders/USDZLoader.js`                                            |
| `three/addons/loaders/UltraHDRLoader.js`                                        | `./compat/addons/loaders/UltraHDRLoader.js`                                        |
| `three/addons/loaders/VOXLoader.js`                                             | `./compat/addons/loaders/VOXLoader.js`                                             |
| `three/addons/loaders/VRMLLoader.js`                                            | `./compat/addons/loaders/VRMLLoader.js`                                            |
| `three/addons/loaders/VTKLoader.js`                                             | `./compat/addons/loaders/VTKLoader.js`                                             |
| `three/addons/loaders/XYZLoader.js`                                             | `./compat/addons/loaders/XYZLoader.js`                                             |
| `three/addons/loaders/collada/ColladaComposer.js`                               | `./compat/addons/loaders/collada/ColladaComposer.js`                               |
| `three/addons/loaders/collada/ColladaParser.js`                                 | `./compat/addons/loaders/collada/ColladaParser.js`                                 |
| `three/addons/loaders/lwo/IFFParser.js`                                         | `./compat/addons/loaders/lwo/IFFParser.js`                                         |
| `three/addons/loaders/lwo/LWO2Parser.js`                                        | `./compat/addons/loaders/lwo/LWO2Parser.js`                                        |
| `three/addons/loaders/lwo/LWO3Parser.js`                                        | `./compat/addons/loaders/lwo/LWO3Parser.js`                                        |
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
| `three/addons/loaders/usd/USDAParser.js`                                        | `./compat/addons/loaders/usd/USDAParser.js`                                        |
| `three/addons/loaders/usd/USDCParser.js`                                        | `./compat/addons/loaders/usd/USDCParser.js`                                        |
| `three/addons/loaders/usd/USDComposer.js`                                       | `./compat/addons/loaders/usd/USDComposer.js`                                       |
| `three/addons/materials/LDrawConditionalLineMaterial.js`                        | `./compat/addons/materials/LDrawConditionalLineMaterial.js`                        |
| `three/addons/materials/LDrawConditionalLineNodeMaterial.js`                    | `./compat/addons/materials/LDrawConditionalLineNodeMaterial.js`                    |
| `three/addons/materials/WoodNodeMaterial.js`                                    | `./compat/addons/materials/WoodNodeMaterial.js`                                    |
| `three/addons/math/Capsule.js`                                                  | `./compat/addons/math/Capsule.js`                                                  |
| `three/addons/math/ColorConverter.js`                                           | `./compat/addons/math/ColorConverter.js`                                           |
| `three/addons/math/ColorSpaces.js`                                              | `./compat/addons/math/ColorSpaces.js`                                              |
| `three/addons/math/ConvexHull.js`                                               | `./compat/addons/math/ConvexHull.js`                                               |
| `three/addons/math/ImprovedNoise.js`                                            | `./compat/addons/math/ImprovedNoise.js`                                            |
| `three/addons/math/Lut.js`                                                      | `./compat/addons/math/Lut.js`                                                      |
| `three/addons/math/MeshSurfaceSampler.js`                                       | `./compat/addons/math/MeshSurfaceSampler.js`                                       |
| `three/addons/math/OBB.js`                                                      | `./compat/addons/math/OBB.js`                                                      |
| `three/addons/math/Octree.js`                                                   | `./compat/addons/math/Octree.js`                                                   |
| `three/addons/math/SimplexNoise.js`                                             | `./compat/addons/math/SimplexNoise.js`                                             |
| `three/addons/misc/ConvexObjectBreaker.js`                                      | `./compat/addons/misc/ConvexObjectBreaker.js`                                      |
| `three/addons/misc/GPUComputationRenderer.js`                                   | `./compat/addons/misc/GPUComputationRenderer.js`                                   |
| `three/addons/misc/MD2Character.js`                                             | `./compat/addons/misc/MD2Character.js`                                             |
| `three/addons/misc/MD2CharacterComplex.js`                                      | `./compat/addons/misc/MD2CharacterComplex.js`                                      |
| `three/addons/misc/MorphAnimMesh.js`                                            | `./compat/addons/misc/MorphAnimMesh.js`                                            |
| `three/addons/misc/MorphBlendMesh.js`                                           | `./compat/addons/misc/MorphBlendMesh.js`                                           |
| `three/addons/misc/ProgressiveLightMap.js`                                      | `./compat/addons/misc/ProgressiveLightMap.js`                                      |
| `three/addons/misc/ProgressiveLightMapGPU.js`                                   | `./compat/addons/misc/ProgressiveLightMapGPU.js`                                   |
| `three/addons/misc/RollerCoaster.js`                                            | `./compat/addons/misc/RollerCoaster.js`                                            |
| `three/addons/misc/Sculptor.js`                                                 | `./compat/addons/misc/Sculptor.js`                                                 |
| `three/addons/misc/SculptorMesh.js`                                             | `./compat/addons/misc/SculptorMesh.js`                                             |
| `three/addons/misc/SculptorTools.js`                                            | `./compat/addons/misc/SculptorTools.js`                                            |
| `three/addons/misc/SculptorUtils.js`                                            | `./compat/addons/misc/SculptorUtils.js`                                            |
| `three/addons/misc/TileCreasedNormalsPlugin.js`                                 | `./compat/addons/misc/TileCreasedNormalsPlugin.js`                                 |
| `three/addons/misc/Volume.js`                                                   | `./compat/addons/misc/Volume.js`                                                   |
| `three/addons/misc/VolumeSlice.js`                                              | `./compat/addons/misc/VolumeSlice.js`                                              |
| `three/addons/modifiers/CurveModifier.js`                                       | `./compat/addons/modifiers/CurveModifier.js`                                       |
| `three/addons/modifiers/EdgeSplitModifier.js`                                   | `./compat/addons/modifiers/EdgeSplitModifier.js`                                   |
| `three/addons/modifiers/SimplifyModifier.js`                                    | `./compat/addons/modifiers/SimplifyModifier.js`                                    |
| `three/addons/modifiers/TessellateModifier.js`                                  | `./compat/addons/modifiers/TessellateModifier.js`                                  |
| `three/addons/objects/GaussianSplat.js`                                         | `./compat/addons/objects/GaussianSplat.js`                                         |
| `three/addons/objects/GroundedSkybox.js`                                        | `./compat/addons/objects/GroundedSkybox.js`                                        |
| `three/addons/objects/Lensflare.js`                                             | `./compat/addons/objects/Lensflare.js`                                             |
| `three/addons/objects/MarchingCubes.js`                                         | `./compat/addons/objects/MarchingCubes.js`                                         |
| `three/addons/objects/Reflector.js`                                             | `./compat/addons/objects/Reflector.js`                                             |
| `three/addons/objects/ReflectorForSSRPass.js`                                   | `./compat/addons/objects/ReflectorForSSRPass.js`                                   |
| `three/addons/objects/Refractor.js`                                             | `./compat/addons/objects/Refractor.js`                                             |
| `three/addons/objects/ShadowMesh.js`                                            | `./compat/addons/objects/ShadowMesh.js`                                            |
| `three/addons/objects/Sky.js`                                                   | `./compat/addons/objects/Sky.js`                                                   |
| `three/addons/objects/Water.js`                                                 | `./compat/addons/objects/Water.js`                                                 |
| `three/addons/objects/Water2.js`                                                | `./compat/addons/objects/Water2.js`                                                |
| `three/addons/physics/RapierPhysics.js`                                         | `./compat/addons/physics/RapierPhysics.js`                                         |
| `three/addons/postprocessing/AfterimagePass.js`                                 | `./compat/addons/postprocessing/AfterimagePass.js`                                 |
| `three/addons/postprocessing/BloomPass.js`                                      | `./compat/addons/postprocessing/BloomPass.js`                                      |
| `three/addons/postprocessing/BokehPass.js`                                      | `./compat/addons/postprocessing/BokehPass.js`                                      |
| `three/addons/postprocessing/ClearPass.js`                                      | `./compat/addons/postprocessing/ClearPass.js`                                      |
| `three/addons/postprocessing/CubeTexturePass.js`                                | `./compat/addons/postprocessing/CubeTexturePass.js`                                |
| `three/addons/postprocessing/DotScreenPass.js`                                  | `./compat/addons/postprocessing/DotScreenPass.js`                                  |
| `three/addons/postprocessing/EffectComposer.js`                                 | `./compat/addons/postprocessing/EffectComposer.js`                                 |
| `three/addons/postprocessing/FXAAPass.js`                                       | `./compat/addons/postprocessing/FXAAPass.js`                                       |
| `three/addons/postprocessing/FilmPass.js`                                       | `./compat/addons/postprocessing/FilmPass.js`                                       |
| `three/addons/postprocessing/GTAOPass.js`                                       | `./compat/addons/postprocessing/GTAOPass.js`                                       |
| `three/addons/postprocessing/GlitchPass.js`                                     | `./compat/addons/postprocessing/GlitchPass.js`                                     |
| `three/addons/postprocessing/HalftonePass.js`                                   | `./compat/addons/postprocessing/HalftonePass.js`                                   |
| `three/addons/postprocessing/LUTPass.js`                                        | `./compat/addons/postprocessing/LUTPass.js`                                        |
| `three/addons/postprocessing/MaskPass.js`                                       | `./compat/addons/postprocessing/MaskPass.js`                                       |
| `three/addons/postprocessing/OutlinePass.js`                                    | `./compat/addons/postprocessing/OutlinePass.js`                                    |
| `three/addons/postprocessing/OutputPass.js`                                     | `./compat/addons/postprocessing/OutputPass.js`                                     |
| `three/addons/postprocessing/Pass.js`                                           | `./compat/addons/postprocessing/Pass.js`                                           |
| `three/addons/postprocessing/RenderPass.js`                                     | `./compat/addons/postprocessing/RenderPass.js`                                     |
| `three/addons/postprocessing/RenderPixelatedPass.js`                            | `./compat/addons/postprocessing/RenderPixelatedPass.js`                            |
| `three/addons/postprocessing/RenderTransitionPass.js`                           | `./compat/addons/postprocessing/RenderTransitionPass.js`                           |
| `three/addons/postprocessing/SAOPass.js`                                        | `./compat/addons/postprocessing/SAOPass.js`                                        |
| `three/addons/postprocessing/SMAAPass.js`                                       | `./compat/addons/postprocessing/SMAAPass.js`                                       |
| `three/addons/postprocessing/SSAARenderPass.js`                                 | `./compat/addons/postprocessing/SSAARenderPass.js`                                 |
| `three/addons/postprocessing/SSAOPass.js`                                       | `./compat/addons/postprocessing/SSAOPass.js`                                       |
| `three/addons/postprocessing/SSRPass.js`                                        | `./compat/addons/postprocessing/SSRPass.js`                                        |
| `three/addons/postprocessing/SavePass.js`                                       | `./compat/addons/postprocessing/SavePass.js`                                       |
| `three/addons/postprocessing/ShaderPass.js`                                     | `./compat/addons/postprocessing/ShaderPass.js`                                     |
| `three/addons/postprocessing/TAARenderPass.js`                                  | `./compat/addons/postprocessing/TAARenderPass.js`                                  |
| `three/addons/postprocessing/TexturePass.js`                                    | `./compat/addons/postprocessing/TexturePass.js`                                    |
| `three/addons/postprocessing/UnrealBloomPass.js`                                | `./compat/addons/postprocessing/UnrealBloomPass.js`                                |
| `three/addons/renderers/CSS2DRenderer.js`                                       | `./compat/addons/renderers/CSS2DRenderer.js`                                       |
| `three/addons/renderers/CSS3DRenderer.js`                                       | `./compat/addons/renderers/CSS3DRenderer.js`                                       |
| `three/addons/renderers/Projector.js`                                           | `./compat/addons/renderers/Projector.js`                                           |
| `three/addons/renderers/SVGRenderer.js`                                         | `./compat/addons/renderers/SVGRenderer.js`                                         |
| `three/addons/shaders/ACESFilmicToneMappingShader.js`                           | `./compat/addons/shaders/ACESFilmicToneMappingShader.js`                           |
| `three/addons/shaders/AfterimageShader.js`                                      | `./compat/addons/shaders/AfterimageShader.js`                                      |
| `three/addons/shaders/BasicShader.js`                                           | `./compat/addons/shaders/BasicShader.js`                                           |
| `three/addons/shaders/BleachBypassShader.js`                                    | `./compat/addons/shaders/BleachBypassShader.js`                                    |
| `three/addons/shaders/BlendShader.js`                                           | `./compat/addons/shaders/BlendShader.js`                                           |
| `three/addons/shaders/BokehShader.js`                                           | `./compat/addons/shaders/BokehShader.js`                                           |
| `three/addons/shaders/BokehShader2.js`                                          | `./compat/addons/shaders/BokehShader2.js`                                          |
| `three/addons/shaders/BrightnessContrastShader.js`                              | `./compat/addons/shaders/BrightnessContrastShader.js`                              |
| `three/addons/shaders/ColorCorrectionShader.js`                                 | `./compat/addons/shaders/ColorCorrectionShader.js`                                 |
| `three/addons/shaders/ColorifyShader.js`                                        | `./compat/addons/shaders/ColorifyShader.js`                                        |
| `three/addons/shaders/ConvolutionShader.js`                                     | `./compat/addons/shaders/ConvolutionShader.js`                                     |
| `three/addons/shaders/CopyShader.js`                                            | `./compat/addons/shaders/CopyShader.js`                                            |
| `three/addons/shaders/DOFMipMapShader.js`                                       | `./compat/addons/shaders/DOFMipMapShader.js`                                       |
| `three/addons/shaders/DepthLimitedBlurShader.js`                                | `./compat/addons/shaders/DepthLimitedBlurShader.js`                                |
| `three/addons/shaders/DigitalGlitch.js`                                         | `./compat/addons/shaders/DigitalGlitch.js`                                         |
| `three/addons/shaders/DotScreenShader.js`                                       | `./compat/addons/shaders/DotScreenShader.js`                                       |
| `three/addons/shaders/ExposureShader.js`                                        | `./compat/addons/shaders/ExposureShader.js`                                        |
| `three/addons/shaders/FXAAShader.js`                                            | `./compat/addons/shaders/FXAAShader.js`                                            |
| `three/addons/shaders/FilmShader.js`                                            | `./compat/addons/shaders/FilmShader.js`                                            |
| `three/addons/shaders/FocusShader.js`                                           | `./compat/addons/shaders/FocusShader.js`                                           |
| `three/addons/shaders/FreiChenShader.js`                                        | `./compat/addons/shaders/FreiChenShader.js`                                        |
| `three/addons/shaders/GTAOShader.js`                                            | `./compat/addons/shaders/GTAOShader.js`                                            |
| `three/addons/shaders/GammaCorrectionShader.js`                                 | `./compat/addons/shaders/GammaCorrectionShader.js`                                 |
| `three/addons/shaders/HalftoneShader.js`                                        | `./compat/addons/shaders/HalftoneShader.js`                                        |
| `three/addons/shaders/HorizontalBlurShader.js`                                  | `./compat/addons/shaders/HorizontalBlurShader.js`                                  |
| `three/addons/shaders/HorizontalTiltShiftShader.js`                             | `./compat/addons/shaders/HorizontalTiltShiftShader.js`                             |
| `three/addons/shaders/HueSaturationShader.js`                                   | `./compat/addons/shaders/HueSaturationShader.js`                                   |
| `three/addons/shaders/KaleidoShader.js`                                         | `./compat/addons/shaders/KaleidoShader.js`                                         |
| `three/addons/shaders/LuminosityHighPassShader.js`                              | `./compat/addons/shaders/LuminosityHighPassShader.js`                              |
| `three/addons/shaders/LuminosityShader.js`                                      | `./compat/addons/shaders/LuminosityShader.js`                                      |
| `three/addons/shaders/MirrorShader.js`                                          | `./compat/addons/shaders/MirrorShader.js`                                          |
| `three/addons/shaders/NormalMapShader.js`                                       | `./compat/addons/shaders/NormalMapShader.js`                                       |
| `three/addons/shaders/OutputShader.js`                                          | `./compat/addons/shaders/OutputShader.js`                                          |
| `three/addons/shaders/PoissonDenoiseShader.js`                                  | `./compat/addons/shaders/PoissonDenoiseShader.js`                                  |
| `three/addons/shaders/RGBShiftShader.js`                                        | `./compat/addons/shaders/RGBShiftShader.js`                                        |
| `three/addons/shaders/SAOShader.js`                                             | `./compat/addons/shaders/SAOShader.js`                                             |
| `three/addons/shaders/SMAAShader.js`                                            | `./compat/addons/shaders/SMAAShader.js`                                            |
| `three/addons/shaders/SSAOShader.js`                                            | `./compat/addons/shaders/SSAOShader.js`                                            |
| `three/addons/shaders/SSRShader.js`                                             | `./compat/addons/shaders/SSRShader.js`                                             |
| `three/addons/shaders/SepiaShader.js`                                           | `./compat/addons/shaders/SepiaShader.js`                                           |
| `three/addons/shaders/SobelOperatorShader.js`                                   | `./compat/addons/shaders/SobelOperatorShader.js`                                   |
| `three/addons/shaders/SubsurfaceScatteringShader.js`                            | `./compat/addons/shaders/SubsurfaceScatteringShader.js`                            |
| `three/addons/shaders/TechnicolorShader.js`                                     | `./compat/addons/shaders/TechnicolorShader.js`                                     |
| `three/addons/shaders/ToonShader.js`                                            | `./compat/addons/shaders/ToonShader.js`                                            |
| `three/addons/shaders/TriangleBlurShader.js`                                    | `./compat/addons/shaders/TriangleBlurShader.js`                                    |
| `three/addons/shaders/UnpackDepthRGBAShader.js`                                 | `./compat/addons/shaders/UnpackDepthRGBAShader.js`                                 |
| `three/addons/shaders/VelocityShader.js`                                        | `./compat/addons/shaders/VelocityShader.js`                                        |
| `three/addons/shaders/VerticalBlurShader.js`                                    | `./compat/addons/shaders/VerticalBlurShader.js`                                    |
| `three/addons/shaders/VerticalTiltShiftShader.js`                               | `./compat/addons/shaders/VerticalTiltShiftShader.js`                               |
| `three/addons/shaders/VignetteShader.js`                                        | `./compat/addons/shaders/VignetteShader.js`                                        |
| `three/addons/shaders/VolumeShader.js`                                          | `./compat/addons/shaders/VolumeShader.js`                                          |
| `three/addons/shaders/WaterRefractionShader.js`                                 | `./compat/addons/shaders/WaterRefractionShader.js`                                 |
| `three/addons/textures/FlakesTexture.js`                                        | `./compat/addons/textures/FlakesTexture.js`                                        |
| `three/addons/transpiler/AST.js`                                                | `./compat/addons/transpiler/AST.js`                                                |
| `three/addons/transpiler/GLSLDecoder.js`                                        | `./compat/addons/transpiler/GLSLDecoder.js`                                        |
| `three/addons/transpiler/Linker.js`                                             | `./compat/addons/transpiler/Linker.js`                                             |
| `three/addons/transpiler/ShaderToyDecoder.js`                                   | `./compat/addons/transpiler/ShaderToyDecoder.js`                                   |
| `three/addons/transpiler/TSLEncoder.js`                                         | `./compat/addons/transpiler/TSLEncoder.js`                                         |
| `three/addons/transpiler/Transpiler.js`                                         | `./compat/addons/transpiler/Transpiler.js`                                         |
| `three/addons/transpiler/TranspilerUtils.js`                                    | `./compat/addons/transpiler/TranspilerUtils.js`                                    |
| `three/addons/transpiler/WGSLEncoder.js`                                        | `./compat/addons/transpiler/WGSLEncoder.js`                                        |
| `three/addons/utils/BufferGeometryUtils.js`                                     | `./compat/addons/utils/BufferGeometryUtils.js`                                     |
| `three/addons/utils/CameraUtils.js`                                             | `./compat/addons/utils/CameraUtils.js`                                             |
| `three/addons/utils/ColorUtils.js`                                              | `./compat/addons/utils/ColorUtils.js`                                              |
| `three/addons/utils/GaussianSplatUtils.js`                                      | `./compat/addons/utils/GaussianSplatUtils.js`                                      |
| `three/addons/utils/GeometryCompressionUtils.js`                                | `./compat/addons/utils/GeometryCompressionUtils.js`                                |
| `three/addons/utils/GeometryUtils.js`                                           | `./compat/addons/utils/GeometryUtils.js`                                           |
| `three/addons/utils/MeshletGeometryUtils.js`                                    | `./compat/addons/utils/MeshletGeometryUtils.js`                                    |
| `three/addons/utils/SceneOptimizer.js`                                          | `./compat/addons/utils/SceneOptimizer.js`                                          |
| `three/addons/utils/SceneUtils.js`                                              | `./compat/addons/utils/SceneUtils.js`                                              |
| `three/addons/utils/ShadowMapViewer.js`                                         | `./compat/addons/utils/ShadowMapViewer.js`                                         |
| `three/addons/utils/SkeletonUtils.js`                                           | `./compat/addons/utils/SkeletonUtils.js`                                           |
| `three/addons/utils/SortUtils.js`                                               | `./compat/addons/utils/SortUtils.js`                                               |
| `three/addons/utils/UVsDebug.js`                                                | `./compat/addons/utils/UVsDebug.js`                                                |
| `three/addons/utils/WebGLTextureUtils.js`                                       | `./compat/addons/utils/WebGLTextureUtils.js`                                       |
| `three/addons/utils/WebGPUTextureUtils.js`                                      | `./compat/addons/utils/WebGPUTextureUtils.js`                                      |
| `three/addons/utils/WorkerPool.js`                                              | `./compat/addons/utils/WorkerPool.js`                                              |
| `three/addons/utils/unwrapUVs.js`                                               | `./compat/addons/utils/unwrapUVs.js`                                               |
| `three/addons/webxr/ARButton.js`                                                | `./compat/addons/webxr/ARButton.js`                                                |
| `three/addons/webxr/Text2D.js`                                                  | `./compat/addons/webxr/Text2D.js`                                                  |
| `three/addons/webxr/VRButton.js`                                                | `./compat/addons/webxr/VRButton.js`                                                |
| `three/addons/webxr/XRButton.js`                                                | `./compat/addons/webxr/XRButton.js`                                                |
| `three/addons/interactive/SelectionBox.js`                                      | `./compat/addons/interactive/SelectionBox.js`                                      |
| `three/addons/interactive/SelectionHelper.js`                                   | `./compat/addons/interactive/SelectionHelper.js`                                   |
| `three/addons/interactive/InteractiveGroup.js`                                  | `./compat/addons/interactive/InteractiveGroup.js`                                  |
| `three/addons/interactive/HTMLMesh.js`                                          | `./compat/addons/interactive/HTMLMesh.js`                                          |
| `three/addons/effects/StereoEffect.js`                                          | `./compat/addons/effects/StereoEffect.js`                                          |
| `three/addons/effects/AnaglyphEffect.js`                                        | `./compat/addons/effects/AnaglyphEffect.js`                                        |
| `three/addons/effects/ParallaxBarrierEffect.js`                                 | `./compat/addons/effects/ParallaxBarrierEffect.js`                                 |
| `three/addons/effects/OutlineEffect.js`                                         | `./compat/addons/effects/OutlineEffect.js`                                         |
| `three/addons/objects/SkyMesh.js`                                               | `./compat/addons/objects/SkyMesh.js`                                               |
| `three/addons/objects/WaterMesh.js`                                             | `./compat/addons/objects/WaterMesh.js`                                             |
| `three/addons/objects/Water2Mesh.js`                                            | `./compat/addons/objects/Water2Mesh.js`                                            |
| `three/addons/objects/LensflareMesh.js`                                         | `./compat/addons/objects/LensflareMesh.js`                                         |
| `three/addons/helpers/LightProbeHelperGPU.js`                                   | `./compat/addons/helpers/LightProbeHelperGPU.js`                                   |
| `three/addons/helpers/TextureHelperGPU.js`                                      | `./compat/addons/helpers/TextureHelperGPU.js`                                      |
| `three/addons/utils/ShadowMapViewerGPU.js`                                      | `./compat/addons/utils/ShadowMapViewerGPU.js`                                      |
| `three/addons/utils/LDrawUtils.js`                                              | `./compat/addons/utils/LDrawUtils.js`                                              |
| `three/addons/misc/Gyroscope.js`                                                | `./compat/addons/misc/Gyroscope.js`                                                |
| `three/addons/misc/TubePainter.js`                                              | `./compat/addons/misc/TubePainter.js`                                              |
| `three/addons/tsl/lighting/data/AmbientLightDataNode.js`                        | `./compat/addons/tsl/lighting/data/AmbientLightDataNode.js`                        |
| `three/addons/tsl/display/BleachBypass.js`                                      | `./compat/addons/tsl/display/BleachBypass.js`                                      |
| `three/addons/tsl/display/Sepia.js`                                             | `./compat/addons/tsl/display/Sepia.js`                                             |
| `three/addons/tsl/display/Shape.js`                                             | `./compat/addons/tsl/display/Shape.js`                                             |

A 2026-12-31 runtime name inventory found 439 of 443 exports on `three` (the 4 missing names are RFC 0012 shader-source non-goals), 485 of 637 on `three/webgpu` and 574 of 819 on `three/tsl`. The inventory also checked 175 add-on modules and reported zero type differences. The 211 shared constants and constant groups describe the targeted revision. For example, `REVISION` identifies the compatibility target, independent of the fourJS package version. Run the [inventory command](../R187-METHOD-REVIEW.md#import-coverage) to check the current export counts and missing names.
`three/webgpu` also exports `TSL`, `PostProcessing`, `RenderPipeline`, `QuadMesh`, `ClippingGroup`, `BundleGroup`, `PassNode`, `ToonOutlinePassNode`, `ReflectorNode`, `RTTNode`, `RenderOutputNode`, `StorageBufferAttribute`, `StorageInstancedBufferAttribute`, `IndirectStorageBufferAttribute`, `StorageTexture`, `Storage3DTexture`, `StorageArrayTexture`, `NodeMaterialObserver`, `NodeUtils`, `InspectorBase`, `NodeError`, `StackTrace`, `RendererUtils`, and the r187 node enums/constants (`NodeAccess`, `NodeShaderStage`, `NodeType`, `NodeUpdateType`, `defaultBuildStages`, `defaultShaderStages`, `shaderStages`, `vectorComponents`). `three/tsl` includes bounded `Loop`/`Break`/`Continue` (unrolled up to 256 total iterations inside `Fn`), `Discard` (via native fragment coverage), live `material*` property accessors (including physical sheen, iridescence, anisotropy, transmission, thickness, attenuation, dispersion, clearcoat normal, AO, lightmap, and environment rotation), `pass`/`depthPass`/`passTexture`/`toonOutlinePass`, `reflector`, `rtt`/`convertToTexture`, GPU `storage`/`storageElement`/`attributeArray`/`instancedArray` (WebGPU-only per §82; WebGL2 refuses storage graphs), `storageTexture`/`storageTexture3D`, `buffer`, `bufferAttribute`/`dynamicBufferAttribute`/`instancedBufferAttribute`/`instancedDynamicBufferAttribute`, `uniformTexture`/`uniformCubeTexture`, `userData`/`rendererReference`/`referenceBuffer`, `backgroundIntensity`/`backgroundBlurriness`/`backgroundRotation`, `velocity`/`positionPrevious`, `clipping`/`clippingAlpha`/`hardwareClipping`, `subBuild`, `vertexStage`, `property`/`varyingProperty`/`parameter`/`label`/`setName`/`inspect`/`uniformFlow`/`mergeContext`/`stack`/`replaceDefaultUV`, `reference`/`materialReference`/`range`, `fog`, `billboarding`, `pmremTexture`, `viewportLinearDepth`, `refractView`/`refractVector`, `LTC_Uv`/`LTC_Evaluate`/`LTC_Evaluate_Volume`, planar and point shadow filters (`BasicShadowFilter`, `BasicPointShadowFilter`, `PCFShadowFilter`, `PointShadowFilter`, `VSMShadowFilter`), `sample`, `defined`, `Color4`, `ChainMap`, `Three_TSL`, `uniformGroup`/`sharedUniformGroup`/`frameGroup`/`renderGroup`/`objectGroup`, and `builtinAOContext`/`builtinGIContext`/`builtinShadowContext`.
`RectAreaLightUniformsLib.init()` and `RectAreaLightTexturesLib.init()` succeed but create nothing, because fourJS area lights need no LTC table. Each `RectAreaLightTexturesLib.LTC_*` texture throws an error when it is read.
`RapierPhysics` uses the exact triangles of a plain `BufferGeometry`. It also supports box, sphere, icosahedron, cylinder, capsule and cone geometries. For any other geometry type it logs an error and adds no body.
`ForestGenerator` places 5,000 trees by default, not 500,000, because each tree is a separate scene node. `setCameraPosition()` hides distant trees with the r187 `from` and `to` distances.

### Use TSL lighting and display add-ons

Use `AmbientLightDataNode.setLights(lights)` to supply the ambient lights. Call
`setup()` to get the irradiance expression for a compatibility graph. The
uniform reads the current light colors and intensities each time the material
renders.

Use `bleach(color, opacity)` or `sepia(color)` to grade an RGBA expression.
Both functions preserve the input alpha. The default bleach opacity is 1.
Use `circle(scale, softness, coord)` to create a circular mask. The defaults
are scale 1, softness 0.5 and the geometry UV.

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

## Compose screen effects

Use the exact postprocessing imports below. Each resolves to the corresponding `./compat/addons/postprocessing/` module. Both compatibility backends use the same synchronous passes. Await `renderer.init()` before building the chain so the composer can choose half-float buffers when the backend supports them.

```js
import { ReinhardToneMapping } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

await renderer.init();
renderer.toneMapping = ReinhardToneMapping;
renderer.toneMappingExposure = 1.25;

const composer = new EffectComposer(renderer);
const passes = [
  new RenderPass(scene, camera),
  new FXAAPass(),
  new OutputPass(),
];
for (const pass of passes) composer.addPass(pass);

function resize(width, height, ratio) {
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height);
  composer.setPixelRatio(ratio);
  composer.setSize(width, height);
}

function draw(deltaSeconds) {
  composer.render(deltaSeconds);
}

function releaseEffects() {
  composer.dispose();
  for (const pass of passes) pass.dispose();
}
```

The composer renders enabled passes in order. A scene pass writes into the current read buffer. A swapping pass reads that buffer and writes into the other one. Only the last enabled pass presents to the screen. Keep `OutputPass` last for sRGB display. Direct scene rendering and composed output support linear, Reinhard, Cineon, ACES Filmic, AgX and Neutral tone mapping. With tone mapping disabled, changing exposure has no effect. Set `composer.renderToScreen = false` to sample `composer.readBuffer.texture` after rendering. Offscreen output retains linear RGB, including after tone mapping.

The default buffers use RGBA16F when available and RGBA8 otherwise. A supplied `WebGLRenderTarget` must be a live 2D target without a sampled depth attachment. Use one sample or, where supported, four samples per pixel. Its initial dimensions are physical pixels at ratio 1. The composer resizes that borrowed target along with its own scratch surface. `reset()` returns to the renderer’s current size and pixel ratio. The composer releases the targets it allocates. The application owns supplied targets and passes. A zero logical dimension pauses draws. Each color surface must fit the backend texture limits and the 64 MiB raster limit, including multisample storage.

Import `Pass` and `FullScreenQuad` from `three/addons/postprocessing/Pass.js` to build a custom step with a compatibility material. Keep the sampled texture separate from the write target. Dispose the quad and its borrowed material separately. `RenderPass` supports mesh overrides that respect `allowOverride`. The native scene draw starts with fresh depth even when `clear = false` retains color. `MaskPass` and `ClearMaskPass` scope subsequent swapping passes inside `EffectComposer` using native coverage-texture masking (`red >= 0.5`). `SMAAPass`, `GlitchPass`, `LUTPass`, `HalftonePass`, `BokehPass`, `OutlinePass`, `RenderPixelatedPass`, `SSAARenderPass`, `TAARenderPass`, `SSAOPass`, `GTAOPass`, `SAOPass`, `SSRPass`, `RenderTransitionPass` and `CubeTexturePass` delegate directly to native `@fourjs/render` passes; depth-backed passes reuse a depth attachment when present or lazily capture scene depth. Custom tone mapping and raw GLSL `ShaderPass` strings remain unsupported under RFC 0012.

### Hold a frame and blend it with later frames

Insert the following steps after `RenderPass` and before `OutputPass`. The first draw captures the scene. Later draws mix that frozen image with the live scene and its motion trails.

```js
import { AfterimagePass } from "three/addons/postprocessing/AfterimagePass.js";
import { SavePass } from "three/addons/postprocessing/SavePass.js";
import { TexturePass } from "three/addons/postprocessing/TexturePass.js";

const trails = new AfterimagePass(0.85);
const snapshot = new SavePass();
const overlay = new TexturePass(snapshot.renderTarget.texture, 0.35);
overlay.enabled = false;
for (const pass of [trails, snapshot, overlay]) {
  composer.insertPass(pass, composer.passes.length - 1);
  passes.push(pass); // releaseEffects disposes these too
}

composer.render(0);
snapshot.enabled = false;
overlay.enabled = true;
```

`AfterimagePass` uses two half-float history surfaces. Each frame retains a fraction of the previous value for each channel above 0.1, then takes the maximum of that result and the current input. Set `trails.uniforms.damp.value` between 0 and 1 or call `trails.reset()` on a camera cut. A change of renderer or input dimensions starts fresh history.

`SavePass` copies the current read buffer to its own half-float target without swapping or presenting. Keep the snapshot separate from both composer buffers. To save bytes instead, supply a separate unsigned-byte `WebGLRenderTarget`. The composer resizes the save target even when capture is disabled. Capture again after a resize. Dispose a supplied target yourself.

`TexturePass` borrows a live 2D texture or a saved color attachment. WebGPU requires `float32-filterable` for 32-bit float overlays. At unit opacity it replaces the input. Below one it blends premultiplied RGBA over the current image, or over the renderer's clear color and alpha when `overlay.clear = true`. To fill the current buffer explicitly, import `ClearPass` from `three/addons/postprocessing/ClearPass.js` and add `new ClearPass(0x102030, 1)` before the overlay. Both passes keep the current read buffer.

## Draw two views

Use `new FrustumArray().setFromArrayCamera(camera)` to test visibility across the subcameras. The union includes an object if at least one active view intersects it. After moving a camera, call `setFromArrayCamera` again. `getFrustum(index)` exposes mutable planes. Shrinking the view count keeps those objects for reuse and excludes the inactive views from queries.

Create a `StereoCamera` and pass its left and right eyes to an `ArrayCamera`. Leave the eyes unparented. The stereo rig writes each eye's world pose from the source camera and preserves its viewport. Call `update` before drawing whenever the source pose or lens changes.

```ts
import { ArrayCamera, StereoCamera, Vector4 } from "three";

const rig = new StereoCamera();
rig.aspect = 0.5;
const pair = new ArrayCamera([rig.cameraL, rig.cameraR]);
const width = renderer.domElement.width;
const height = renderer.domElement.height;
const half = Math.floor(width / 2);
rig.cameraL.viewport = new Vector4(0, 0, half, height);
rig.cameraR.viewport = new Vector4(half, 0, width - half, height);
rig.update(camera);
camera.getWorldPosition(pair.position);
renderer.render(scene, pair);
```

Viewports use drawing-buffer pixels. Recompute the rectangles when the buffer is resized. Save the source camera and rebuild the stereo rig and view list at runtime. An `LOD` picks one visible level from the array camera's position and zoom for both eyes and the shared shadow pass. Set `autoUpdate` to false for manual selection. Each level needs a distinct direct child, a finite distance and a hysteresis fraction between zero and one.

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
- The glTF adapter imports triangle meshes, points, independent line segments, strips and loops, supported PBR and unlit surfaces, cameras, punctual lights and linear or stepped transform and triangle morph animation. Call `model.dispose()` when finished with its resources. Supply a texture decoder if browser image decoding is unavailable. Use the native glTF APIs in [fourJS](../../packages/fourjs/README.md) for cubic tracks. The adapter does not import Gaussian splats.
- glTF and GLB preserve the logical point and line topology, index order, vertex colors, tint and alpha. Core glTF has no portable fields for dash patterns, stroke widths or sprite size. Dashes reload as continuous lines and points as one-pixel sprites.
- The exporter emits GLB when `binary` is true and a JSON object with an embedded buffer otherwise. It groups loose objects in a scene and omits invisible subtrees by default. Supply complete position, scale and quaternion tracks or matching morph weights in `animations`. A custom plugin can edit nodes, meshes, materials and document metadata. Low-level writer internals and third-party decoder interfaces differ from the reference. The native texture hook returns RGBA8 bytes. The exporter snapshots target directions on spot and directional lights. Independently animated targets require additional rotation keys.

### Navigate the scene

Use `FirstPersonControls` to look and move or `FlyControls` to fly and roll. Pass elapsed seconds to `update` on each frame. For `PointerLockControls`, call `lock()` from a user gesture and use `moveForward` and `moveRight` for keyboard movement. The controls release held input on blur. Call `dispose()` when switching views.

### Rig a model

Use `Bone`, `Skeleton` and `SkinnedMesh` for triangles with one material, four joint influences per vertex and unsigned 16-bit joint indices. Call `bind()` after updating the world matrices. The adapter computes vertex poses on the CPU, including for bounds and ray hits. The optional bone palette is a native RGBA32F texture. Its layout differs from a byte-backed `DataTexture`.

Object JSON preserves attached and detached binds. glTF accepts attached binds, including explicit bind matrices. The glTF reader imports `JOINTS_0` and `WEIGHTS_0` and uses identity inverse matrices when the file omits them. Keep joints in the scene that uses them. Each copy gets an independent pose. Bind UUID tracks to the original scene. Skinned lines and points and detached glTF export are unsupported.

### Generate motion and aim a chain

`AnimationClipCreator` generates editable clips for the compatibility mixer. Use seconds for the duration and `"x"`, `"y"` or `"z"` for an axis. The rotation track uses an Euler component so it can complete a full turn. The scale track grows one axis from zero to one. Visibility switches off halfway through the period and returns at the end. Color clips animate `.material.color` on meshes with a single material.

```js
import { AnimationMixer, Vector3 } from "three";
import { AnimationClipCreator } from "three/addons/animation/AnimationClipCreator.js";
import { CCDIKSolver } from "three/addons/animation/CCDIKSolver.js";

// The mesh has bones in shoulder, elbow, hand, target order.
// Attach the target outside the moving arm.
const ik = {
  target: 3,
  effector: 2,
  links: [{ index: 1, limitation: new Vector3(0, 0, 1) }, { index: 0 }],
  iteration: 12,
  maxAngle: Math.PI / 4,
};
const solver = new CCDIKSolver(mesh, [ik]);
const guide = solver.createHelper(0.05);
scene.add(guide);

const mixer = new AnimationMixer(mesh);
mixer.clipAction(AnimationClipCreator.CreateRotationAnimation(4, "y")).play();

function pose(deltaSeconds) {
  mixer.update(deltaSeconds);
  solver.update();
}

function release() {
  scene.remove(guide);
  guide.dispose();
  mixer.uncacheRoot(mesh);
}
```

`CreateShakeAnimation(seconds, scaleVector)` and `CreatePulsationAnimation(seconds, amplitude)` sample at 10 Hz and hold the final sample. Both accept an optional third argument returning uniform values in [0, 1). The default is the fourJS deterministic random stream. A generated clip can contain up to 100,000 keys.

Call `updateOne(ik, blend)` to solve just one chain. `update(blend)` solves all chains in order. Each chain's `blendFactor` overrides that blend, which defaults to 1. List links from the effector's parent outward. A disabled link stops traversal. Use a unit vector for a hinge and local XYZ radians for `rotationMin` and `rotationMax`. `minAngle` and `maxAngle` bound each angular step. Reach depends on the lengths, limits and iteration count.

The solver temporarily takes constraint authority over manual, animated or constraint-driven joints. Keep their local and world matrices automatic. At most 128 chains, 512 links total, 256 iterations per chain and 32,768 link steps per update are supported. The guide follows the pose on each world-matrix update. Recreate it after changing the number or lengths of chains.

### Animate related objects

Use a group for objects sharing a pose. Each active member keeps its own original values for restoration.

```js
const group = new AnimationObjectGroup(left, right);
const mixer = new AnimationMixer(group);
const track = new NumberKeyframeTrack(".position[y]", [0, 1], [0, 2]);
const clip = new AnimationClip("Rise", 1, [track]);
mixer.clipAction(clip).play();
mixer.update(0.25);
group.add(third);
mixer.update(0.25);
mixer.uncacheRoot(group);
```

`PropertyBinding` accepts supported transform components, quaternions, names, visibility, light and material colors and material opacity. Use a bone’s name or UUID directly, or address its transform on a skinned mesh with `.bones[Hand].quaternion` or `.bones[0].position`. Use `.morphTargetInfluences` for a packed weight track on a mesh and `.morphTargetInfluences[Smile]` or `.morphTargetInfluences[0]` for a single scalar on a mesh or group. See the [morph and joint playback limits](../../packages/fourjs/README.md#morph-and-joint-playback). Nested property traversal and indexed material paths remain unsupported. Groups allow up to 100,000 cached binding slots. For manual `PropertyMixer` updates, alternate the accumulation index after each apply.

### Load Wavefront files

```js
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";

const materials = await new MTLLoader().loadAsync("model/paint.mtl");
try {
  const group = await new OBJLoader()
    .setMaterials(materials)
    .loadAsync("model/panel.obj");
  scene.add(group);
} finally {
  materials.dispose();
}
```

The loaders also accept a string through `parse()`. The OBJ reader separates contiguous face, line and point ranges into draws with independent material state. Read the declared libraries from `group.materialLibraries`. Each import accepts up to 10,000 ranges or named materials. Supply a `resolveMap` function with `setMaterialOptions()` to return caller-owned diffuse textures. The loader makes no implicit companion requests. It converts the diffuse and emissive colors to the working space and approximates shininess with standard material roughness. Dispose the returned draw resources when removing the model.

## Export mesh geometry

Pass a mesh or a scene root to the exporter's `parse` method. The native writers include hidden meshes, transform vertices to world space, honor draw ranges and correct triangle winding after mirrored transforms. Set the desired draw ranges before exporting.

| Format | Result                       | Details                                                                                                                                                        |
| ------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OBJ    | Text                         | Includes UVs, normals and material names when present. Write any required MTL file separately.                                                                 |
| STL    | Text or binary `DataView`    | Set `binary: true` for binary output. Uses posed vertex positions for supported animated meshes.                                                               |
| PLY    | Text or binary `ArrayBuffer` | Use `parse(root, null, options)` for synchronous return or pass a completion callback. Binary data defaults to big endian. Use `littleEndian: true` to switch. |

PLY accepts `excludeAttributes` entries for `normal`, `uv`, `color` and `index`. Excluding the index produces a point cloud. Mixed point and triangle data also produces a cloud. STL and PLY omit line geometry.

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

## Set up a scene

Use `AxesHelper`, `GridHelper`, `PolarGridHelper` and `ArrowHelper` as visual references. `PlaneHelper` and `Box3Helper` track a plane and an explicit box. Call `BoxHelper.update()` after moving the object it encloses. Call `update()` on a camera helper after changing its projection or on a light helper after changing the aim, color or cone. Camera helpers accept a finite second argument to draw a frustum with an infinite far plane. Remove and dispose of each guide when finished. Recreate guides from the scene objects they describe after loading a scene.

For repeated objects, allocate the capacity once and set `count` to the active prefix. This example creates two boxes with a shared geometry and material.

```js
import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
} from "three";

const boxes = new InstancedMesh(
  new BoxGeometry(),
  new MeshStandardMaterial(),
  2,
);
boxes.setMatrixAt(0, new Matrix4().makeTranslation(-1, 0, 0));
boxes.setMatrixAt(1, new Matrix4().makeTranslation(1, 0, 0));
boxes.instanceMatrix.needsUpdate = true;
scene.add(boxes);
```

Each ray hit includes an `instanceId`. Use `setColorAt` for individual tints and mark the color buffer for upload after a batch of edits. Standard and physical instances can share a native instanced draw. Unlit instances use merged batches. Distinct tints can split the draws. The adapter supports one material, rigid transforms and up to 100,000 poses per set or imported document. Use Object JSON to preserve instances. Expand them into ordinary meshes before exporting glTF, OBJ, PLY or STL.

See the [color and texture example](../../packages/fourjs/README.md) for color conversion, texture fitting and byte sizing. The working space applies to subsequent color edits. Native lighting still expects linear sRGB.

### Draw instances from custom attributes

Use `InstancedBufferGeometry` when a shader determines placement. For example, draw four panels from one plane and two color tuples. Each tuple colors two consecutive panels.

```js
import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { attribute, positionLocal, vec3 } from "three/tsl";

const plane = new PlaneGeometry(0.75, 1);
const geometry = new InstancedBufferGeometry().copy(plane);
plane.dispose();
geometry.setAttribute(
  "shift",
  new InstancedBufferAttribute(new Float32Array([-1.5, -0.5, 0.5, 1.5]), 1),
);
geometry.setAttribute(
  "paint",
  new InstancedBufferAttribute(
    new Uint8Array([255, 110, 0, 40, 100, 255]),
    3,
    true,
    2,
  ),
);
const surface = new MeshBasicNodeMaterial({
  positionNode: positionLocal.add(vec3(attribute("shift", "float"), 0, 0)),
  colorNode: attribute("paint", "vec3"),
});
const panels = new Mesh(geometry, surface);
panels.frustumCulled = false;
scene.add(panels);
```

Both renderers infer the step rate from each named attribute. Use `float`, `vec2`, `vec3` or `vec4` and a custom name. Standard position, normal, UV and color fields remain per vertex. `instanceCount` defaults to `Infinity`, so the shortest instance stream used by the shader limits the draw. Set it to an integer from zero through 1,048,576 to pause or limit the draw. With no active instance streams, an explicit count repeats the same surface and the default draws once.

Use a regular `Mesh` with this geometry. `InstancedMesh` controls its own count and rejects nested repetition. Culling, raycasting and model export use the original mesh coordinates. Disable frustum culling if the shader moves instances beyond the original bounds. Object JSON preserves the geometry, divisors and count. Recreate live node expressions in code after loading the geometry with `BufferGeometryLoader`. See the [WebGL2 and WebGPU readback test](../../tests/browser/fixtures/compat-instanced-check.ts).

## Draw lines and points

Use `BufferGeometry.setFromPoints` with a `Line`, `LineLoop`, `LineSegments` or `Points` draw. These objects can share geometry. A loop closes the strip. Segments consume independent pairs and ignore an unmatched last point. Set `vertexColors` to use the color attribute. Call `computeLineDistances()` on a non-indexed line before using `LineDashedMaterial`. Picking uses the logical line, including gaps in the dashes.

Strokes render one physical pixel wide. Width, joins and caps are stored as metadata. Point size uses drawing-buffer units. Each draw accepts one material and does not animate morphs. Dispose the draw's derived resources separately from shared geometry and materials. OBJ exports the authored edges independent of dashes. PLY includes points and omits lines.

### Billboards and skeletons

A `Sprite` faces the camera and supports a color, rotation, center, a single color map, alpha testing and hashed transparency. Ray hits include UV coordinates. A separate alpha map is unsupported. To inspect bones, add a `SkeletonHelper` for the rig, call `update()` when the pose changes and dispose of the helper when finished.

### Reuse a material

`MaterialLoader.parse` reads the base material, basic, standard and physical mesh surfaces, points, basic and dashed lines, and sprite materials. Pass a UUID dictionary of textures to `setTextures` for shared images. An entry there takes precedence over embedded pixels. Release textures after their last user. The loader skips external image requests and rejects unsupported material classes. Authored node graphs stay in memory.

`UniformsUtils.merge([UniformsLib.common, UniformsLib.fog])` copies the templates. Later declarations win. This subset provides common, fog and surface map records. Use the following snapshot when a native fourJS node material declares `tint` as a three-component vector and `gain` as a float.

```js
const group = new UniformsGroup()
  .add(new Uniform(new Color(0xffffff)))
  .add(new Uniform(0.5));
const values = group.toMaterialGroup(["tint", "gain"]);
const detach = values.bind(material);
values.set("gain", 0.75);
// After the final draw
detach();
values.dispose();
group.dispose();
```

The snapshot accepts finite scalars, vectors, colors and matrices. Each bound material shares later edits to the snapshot. Changes to the original cells remain independent.

### Batch several shapes

Use `BatchedMesh` for different rigid triangle shapes sharing one solid basic, standard or physical material. All shapes must agree on the standard vertex streams and index mode.

```js
const batch = new BatchedMesh(32, 2048, 6144, material);
const shape = batch.addGeometry(box);
const instance = batch.addInstance(shape);
batch.setMatrixAt(instance, transform);
batch.setColorAt(instance, new Color(0xffaa33));
scene.add(batch);
```

The renderer stages a transformed copy for each instance. Both reserved geometry and expanded draws must fit within 1,048,576 vertices and 3,145,728 indices. A batch supports up to 100,000 slots. Deleted slots can be reused, so discard their IDs. Use the batch’s bounds methods for indexed geometry with unused vertices. Generic world bounds can include those unused positions.

Use Object JSON for round trips. Expand instances to ordinary meshes before exporting OBJ, STL, PLY or glTF. A custom sort callback is unsupported.

## Import point clouds and toolpaths

Import `PCDLoader` from `three/addons/loaders/PCDLoader.js` with the fourJS alias map. It reads ASCII, binary and LZF-compressed point clouds. Set `littleEndian` before parsing binary fields. Check the returned points geometry for normal, color, intensity and label attributes.

Use `GCodeLoader` from `three/addons/loaders/GCodeLoader.js` to display linear travel and extrusion paths in a Y-up scene. Set `splitLayer` to group the segments by layer, up to 5,000 layers. Convert arcs to linear segments before loading. This view describes tool motion and does not simulate the deposited material.

### Draw live HTML into a texture

In a browser with drawable canvas support, insert an element under a canvas with `content="drawable"`. Pass that child to `new HTMLTexture(element)`. The texture listens for paint events and tracks the child's current pixel dimensions. Set `needsUpdate` after moving the element to another canvas. Dispose each cloned texture to release its snapshots and listeners. The host retains its elements and existing event handlers.

Use `WebGLUtils(gl, extensions).convert(format, colorSpace)` for GL enums, where `extensions.get(name)` queries the current device. Check for a null result before using a compressed format. The [browser check](../../tests/browser/fixtures/html-texture-page.ts) tests both live sampling and device-specific enum selection.

### Borrow GPU textures and copy framebuffers

For an application-owned 2D WebGL color texture, configure filtering and wrapping on the host, then use `new ExternalTexture(handle, width, height)` as a map. Assign another live handle of the same dimensions to `sourceTexture` to reuse the binding. For WebGPU, use `await ExternalTexture.fromWebGPU(device, handle, "linear")` or select `"nearest"`. Import each new WebGPU handle before use. The graphics context or device must match the renderer. Clones have independent lifetimes. Disposing a view leaves the application responsible for the GPU allocation.

To copy pixels, render into an ordinary 2D target and keep it selected. The origin is the lower left of the source. Copying writes directly into the selected level of the destination, which remains available after the next draw.

```js
const snapshot = new FramebufferTexture(128, 128);
renderer.copyFramebufferToTexture(snapshot, new Vector2(16, 16));
material.map = snapshot;
```

The destination defaults to linear RGBA bytes, nearest filtering and no mipmaps. For linear RGBA16F targets, set `snapshot.type = HalfFloatType` before first use. Select a nonzero level with the third argument only when the destination has a mip chain. The rectangle must fit and the base image is limited to 64 MiB. Canvas copies require a compatible capture surface. Recreate both kinds of device texture after loading a saved scene.

## Use layered pixel data

Use `Data3DTexture` for a volume or `DataArrayTexture` for discrete layers. The constructor takes a packed byte array followed by width, height and depth. Choose `RedFormat`, `RGFormat`, `RGBFormat` or the default `RGBAFormat`. The decoded image must fit in 64 MiB. RGB expands to four bytes per pixel.

```js
const pixels = new Uint8Array(4 * 4 * 3);
const mask = new DataArrayTexture(pixels, 4, 4, 3);
mask.format = RedFormat;
const material = graph.build({ textures: { mask: mask.native } });
pixels.fill(255, 16, 32);
mask.addLayerUpdate(1);
mask.needsUpdate = true;
mask.clearLayerUpdates();
```

In this example the native shader graph uses an array sampler named `mask`. Announce each changed layer before setting `needsUpdate`. Conversions, storage replacement and changes to sampling settings can require a full upload. Dispose the texture when finished.

### Load authored block textures

Use `CompressedTextureLoader` or the `DDSLoader` and `KTXLoader` add-on paths for precompressed DDS and KTX 1 files. Pass a single file or an ordered array of six face URLs. Wait for the load to finish before binding the texture.

```js
import { DDSLoader } from "three/addons/loaders/DDSLoader.js";

const detail = await new DDSLoader().loadAsync("detail.dds");
const surface = new MeshBasicMaterial({ map: detail });
```

This example uses the fourJS aliases. For byte views you already have, pass the authored levels to `CompressedTexture`, `CompressedArrayTexture` or `CompressedCubeTexture`. Each level has a pixel width, height and packed byte array. Cube faces use positive and negative X, Y and Z order. A texture array stores every layer at each level. Announce an edited layer with `addLayerUpdate` and set `needsUpdate` to publish its blocks.

Check the native renderer’s `compressedTextureFormats` before selecting a file. The base dimensions must align to the format’s block footprint. The encoded file group and authored block payload each have a 64 MiB limit. Supply the complete set of levels that you intend to sample. Automatic mip generation, vertical flips and premultiplication require preprocessing. Keep the source files for reload because Object JSON cannot carry the compressed levels.

## Light a scene with an image

Use `scene.background` for a flat image, a panorama or a cube. Use `scene.environment` for lighting. The two assignments can share a texture and have independent rotation and intensity. An ordinary UV texture works as a screen background. Set `EquirectangularReflectionMapping` for a panorama before using it for lighting.

For a cube, use `CubeTextureLoader.loadAsync` with six equally sized square images ordered +X, −X, +Y, −Y, +Z, −Z. Their combined decoded data is limited to 64 MiB. Pass trusted URLs to the loader. Scene JSON accepts embedded byte images only. Derived panorama faces are limited to 384 pixels per side and use roughness filtering when mipmaps are enabled. Dispose a texture when every scene using it is finished. The texture owns its derived images.

### Inspect shadows and surface data

Change `light.shadow.mapSize`, the shadow camera or bias before the next draw. Set `autoUpdate` to false and `needsUpdate` to true to refresh on demand. The native renderer allocates a square tile using the larger map dimension. Six point-light viewports use a local three-by-two layout. These coordinates describe the light’s faces independently of the packed GPU atlas. Spotlights use the native cone limits. The renderer keeps ownership of its atlas. Disposing a shadow also disposes any custom `map` or `mapPass` assigned to it.

Use `MeshDepthMaterial` for depth packing into one to four channels or `MeshNormalMaterial` for view-space normals. Their texture controls use the primary UV coordinates and byte images. Material and object loaders preserve supported map references. Dispose images separately. These two surfaces support ordinary and skinned meshes. Instanced meshes and variable wireframe widths remain unsupported.

### Choose a lighting model

`MeshLambertMaterial`, `MeshPhongMaterial` and `MeshToonMaterial` use scene lights. Use a gradient map to set toon bands. Native light slot limits apply. Rectangular emitters and light probes are outside the classic model. `MeshMatcapMaterial` samples a capture using view-space normals and falls back to a grey gradient. `MeshDistanceMaterial` measures radial distance to its reference point and writes the normalized value to red. Its near and far distances must remain distinct as float32 values.

`ShadowMaterial` draws a tinted receiver where a light's shadow falls. It supports a constant tint and opacity. Leave its texture slots empty. Use these materials on ordinary or skinned triangle meshes. Instanced surfaces and secondary UV sets remain unsupported.

### Filter a scene environment

Pass readable pixels to `PMREMGenerator.fromEquirectangular` or `fromCubemap`, or capture a scene directly with `PMREMGenerator.fromScene(scene, sigma, near, far, options)` on `WebGLRenderer` (for example with `RoomEnvironment`, `DebugEnvironment` or `ColorEnvironment`). Assign the returned target’s texture to `scene.environment`. The WebGPU and TSL entry points expose `fromEquirectangularAsync`, `fromCubemapAsync` and `fromSceneAsync` because WebGPU cube readback is asynchronous. Generation filters pixels on the CPU and builds linear half-float cube mip levels. Reuse a target of the same size to replace the image. The generator limits decoded input to 64 MiB and produces power-of-two faces up to 512 pixels (256 by default for scene capture).

The scene borrows the target’s texture. Dispose the target after removing it from all scenes. Disposing the generator leaves existing results available. `compileCubemapShader` and `compileEquirectangularShader` verify generator liveness (CPU prefiltering compiles no shader program). Serialization of generated mip levels remains unsupported.

Use `three/addons/capabilities/WebGL.js` and `three/addons/capabilities/WebGPU.js` for browser feature checks (`isWebGL2Available`, `isColorSpaceAvailable`, `isAvailable`) and fallback notice elements.

### Light individual surfaces

Assign a cube, a reflection panorama or a filtered texture to a standard or physical material. For example, a polished object can use a studio reflection while other surfaces keep the scene lighting.

```js
const polished = new MeshStandardMaterial({
  metalness: 1,
  roughness: 0.18,
  envMap: studio.texture,
  envMapIntensity: 1.5,
});
polished.envMapRotation.y = Math.PI / 2;
```

Set `polished.envMap = null` to return to scene lighting. Materials borrow their maps. Dispose the filtered target only after the last user has finished with it. For JSON export, keep the original cube or panorama and regenerate any filtered textures on load.

WebGPU shares lighting data across surfaces with the same cube, intensity and rotation. The lighting buffer must fit within both 64 MiB and the device limit.

## Animate a shader value

The typed lighting helpers include Lambert, EON, sheen and GGX responses, Schlick reflectance, visibility and distribution terms, spherical harmonics and geometry roughness. Pass normal and view directions explicitly for screen-space graphs. On a mesh, light responses default to the surface normal and camera direction. Supply the sheen color and roughness explicitly. Anisotropic GGX needs an `anisotropy` record containing `tangent`, `bitangent` and `alphaT`. Custom Fresnel inputs and iridescence are unsupported in this helper.

An environment response can sample the native GGX scale and bias table directly. The following surface uses a fixed viewing cosine to inspect the table as the roughness changes.

```js
const roughness = TSL.uniform(0.25);
const material = new MeshBasicNodeMaterial({
  colorNode: TSL.EnvironmentBRDF({
    roughness,
    dotNV: 0.5,
    specularColor: TSL.vec3(0.75, 0.25, 0.125),
    specularF90: 1,
  }),
});
roughness.value = 0.75;
```

`MeshBasicNodeMaterial` binds the half-float table when a reachable `DFGLUT` or `EnvironmentBRDF` expression needs it. Replacing the graph with one that has no lookup releases the table on the next material update. Disposing the material also releases it.

With the exact aliases above, build a deferred color expression and change its phase between draws. Keep the node and material alive while the scene uses them.

```ts
import { MeshBasicNodeMaterial } from "three/webgpu";
import { oscSquare, uniform, vec3 } from "three/tsl";

const phase = uniform(0.25);
const on = oscSquare(phase);
const surface = new MeshBasicNodeMaterial({
  colorNode: vec3(on.oneMinus(), on, 0),
});

// The first draw is red. Set this before the next draw to turn it green.
phase.value = 0.75;
```

Bind `surface` to a mesh and dispose it when finished. Uniform slots accept numbers, colors, floating-point vectors and matrices. Preserve the type and the length of uniform arrays. The renderer reads reachable values once per frame and updates object and view data at draw time. `frameId` counts renderer frames, including those where the surface was hidden. The clock starts when the renderer first uses `time` or `deltaTime`. Its delta spans the interval between frames that used the clock.

Integer operations, color transforms, blend modes, UV mapping, oscillators and selected camera and object attributes use the same typed fourJS graph. A helper can require specific input dimensions, geometry attributes or a particular graph stage. Screen passes need the corresponding texture bindings. Tone mapping takes an explicit input color. The [browser test](../../tests/browser/webgpu/mrt.spec.ts) checks the rendered result of changing a uniform on both backends.

## Capture diagnostics

`setConsoleFunction((level, message, ...details) => { /* record the message */ })` handles compatibility messages and loader errors without an explicit callback. Use `getConsoleFunction()` to save the previous function and restore it in a `finally` block. Passing `null` restores the host console. The compatibility helpers retain the upstream message prefix. `warnOnce` remembers up to 4,096 distinct messages. The native fourJS development logger stays independent.

## Check the application contract

- **Scenes** support live transforms, parenting, groups, perspective and orthographic cameras, lights, per-light shadow settings, solid and textured backgrounds, fog, primitive picking and orbit controls. Recompute projection matrices after editing lens settings. To render shadows, set `renderer.shadowMap.enabled = true`, set `castShadow` on a light and a mesh, and set `receiveShadow` on a lit surface.
- **Shadows** support the native nine-tap PCF filter with either `PCFShadowMap` or `PCFSoftShadowMap`. The adapters reject Basic and VSM modes. With `renderer.shadowMap.autoUpdate = false`, set `renderer.shadowMap.needsUpdate = true` to refresh the atlas. A new allocation or changed projection can still trigger an update.
- **Geometry** supports editable buffer attributes and common solids, paths, shapes and extrusions. Secondary UVs use `uv1` with two components. The four-component `tangent` stores handedness in the last component. Both streams survive cloning, vertex expansion and geometry JSON round trips. Mark modified streams with `needsUpdate`. Validate custom attribute layouts and geometry extensions explicitly.
- **Buffer data** accepts typed integer, binary16 and float32 attributes. Use `DataUtils.toHalfFloat` to pack constructor words for `Float16BufferAttribute`. Its component setters accept unpacked values. Use `.native` on clamped attributes to share the same bytes with native geometry. Named per-instance streams have a 64 MiB expansion limit. Use `InterleavedBufferAttribute` for shared strided data with one to four components. The renderer packs fields and expands repeated instance values. Object JSON preserves sharing for whole-word buffers and falls back to independent packed fields otherwise. WebGL2 accepts borrowed GPU buffers for named custom inputs. Standard geometry streams require CPU access.
- **Materials** include unlit, standard and physical views. Standard and physical materials apply live base-map UV transforms. Basic materials use the original UV coordinates. A render target's color texture can supply the map and follows resizes. Render target pixels cannot be embedded in scene JSON. The WebGPU entry also accepts typed position, color and opacity expressions on `MeshBasicNodeMaterial`. A constant or class name alone does not establish support for every renderer state.
- **Scene JSON** preserves UUID references to shared geometry, materials, shapes, embedded unsigned-byte textures and supported animation clips in the supported subset. The adapter expects one material per mesh and a base map on the primary UV channel. Rigid mesh instances and skeletal rigs preserve their authored streams. External image URLs, cube and floating-point image records and additional maps require separate handling.
- **Animation** supports packed position, scale, quaternion and scalar transform tracks. Actions bind to the root, a name or a UUID. Animate light colors with `ColorKeyframeTrack` on `.color` and `.groundColor`, or use `.material.color` and `.material.emissive` on an object with a single compatible material. Each key supplies three working RGB components. `BooleanKeyframeTrack` on `.visible` and `StringKeyframeTrack` on `.name` hold each value until the next key. These paths are explicit. The mixer rejects arbitrary property traversal. Scalar, color and vector tracks accept discrete, linear, smooth and Bézier interpolation. Pass paired `inTangents` and `outTangents` arrays of absolute time and value coordinates after `InterpolateBezier`. Quaternion tracks use discrete or linear interpolation. Use `AnimationUtils.subclip` for a half-open frame range or `makeClipAdditive` to convert a clip relative to a sampled pose.
- **Shaders** support deferred numeric expressions and selected typed operations. [RFC 0012](../rfcs/0012-shader-source-compatibility.md) excludes arbitrary GLSL and WGSL input. No runtime compilation of supplied shader strings or source patches is provided. `ShaderPass` accepts only the typed screen shaders in the table above. `ACESFilmicToneMappingShader` writes sRGB, unlike r187, which writes linear values. Do not put `GammaCorrectionShader` or `OutputShader` after it, because the frame is then encoded twice.
- **Inspector** provides the 19 `three/addons/inspector/*` core, `ui/*`, and `tabs/*` routes (`Inspector`, `RendererInspector`, `Extension`, `Storage`, `tabs/{Console,Memory,Parameters,Performance,Settings,Timeline,Viewer}`, `ui/{Graph,Item,List,Profiler,Style,Tab,Values,utils}`) backed by native fourJS resource allocation counters and `groupTimelineCalls`.
- **Physics, curve flow, and offscreen helpers** provide `three/addons/physics/{AmmoPhysics,JoltPhysics}.js` backed natively by `@fourjs/physics` + `@fourjs/physics-rapier`, `three/addons/modifiers/CurveModifierGPU.js` backed by `CurveFlow`, and `three/addons/offscreen/{jank,offscreen,scene}.js`. Call `step` to advance the physics world. Each mesh owns one body, so the setters throw for an instance index other than 0. `offscreen/scene.js` draws to the supplied canvas with WebGL2. `CurveModifierGPU.js` deforms every mesh of the clone. `SunLightNode.js`, `SunShadowNode.js` and `CSMShadowNode.js` have no route, because they extend the r187 light node graph and the native renderer applies sun light and shadows itself.
- **Counting sort** supports the CPU path of `three/addons/gpgpu/CountingSort.js`. Call `computeCPU` with a function that maps an element index to an integer bin, then read `orderAttribute`. `compute`, `setBinNode`, `orderRead` and `enableWebGLBuffers` throw, because this layer has no TSL storage buffers or compute passes.
- **Renderer-attached lighting and pipelines** have no alias. This applies to `ClusteredLighting`, `DynamicLighting`, `LightMapper`, `lighting/vxgi/*`, `BitonicSort`, `MeshletDrawingPipeline` and `VisibilityBufferDrawingPipeline`. They need renderer hooks or TSL scene inputs that this layer does not provide. Use the native `assignClusteredLights`, `LightMapper` and `VoxelConeTracer` from `@fourjs/render`, and `createSceneVoxelVolume` and `MeshletDraw` from `fourJS`.
- **TSL jitter** provides `computeHaltonOffsets` from `three/addons/tsl/utils/TAAUtils.js`.
- **WebXR hands, controllers, planes, light estimation, and glTF Gaussian splats** provide `three/addons/webxr/*` (`OculusHandModel`, `OculusHandPointerModel`, `WebGLXRFallback`, `XRControllerModelFactory`, `XREstimatedLight`, `XRHandMeshModel`, `XRHandModelFactory`, `XRHandPrimitiveModel`, `XRPlanes`) and `three/addons/loaders/GLTFGaussianSplatLoaderExtension.js` over native `@fourjs/render` `GaussianSplatMesh`.

Use [the method review](../R187-METHOD-REVIEW.md) to find native comparisons. Those comparisons include internal renderer behavior, constructor slots and empty base methods. Some have no public adapter. The aliases do not provide a universal substitute for every r187 package, add-on or private module.

### Sample a render target's depth

Attach a `DepthTexture` to a 2D target or a `CubeDepthTexture` to a cube target before rendering. Draw into a different target when sampling the result. Each depth texture has one owner, tracks its target's size and is disposed with it unless detached first.

```js
const depth = new DepthTexture();
const surface = new RenderTarget(256, 256, { depthTexture: depth });
renderer.setRenderTarget(surface);
renderer.render(scene, camera);
renderer.setRenderTarget(null);
previewMaterial.map = depth;
```

The sampled RGB channels carry normalized device depth and alpha is one. The backend uses D24 on WebGL or D32F on WebGPU. The declared unsigned int, unsigned short or float type is descriptor metadata. The live resolve requires float render targets and one additional pass into RGBA16F, limited to 64 MiB at eight bytes per pixel. A cube also requires six RGBA16F faces and a bounded float atlas readback, limiting the edge to 836 pixels. Devices can impose lower limits. Await cube capture on WebGPU.

Use DepthFormat and matching nearest or linear filters. Comparison sampling, stencil, multisampling, mip levels and depth attachments on layered targets are unsupported. Saving the descriptor preserves the configuration. Render again to populate the pixels.

### Use a WebGL buffer as a custom vertex input

Upload a tightly packed buffer on the renderer's WebGL2 context. For a color stored as three normalized unsigned bytes per vertex, use the following setup.

```js
const field = new GLBufferAttribute(
  buffer,
  gl.UNSIGNED_BYTE,
  3,
  1,
  count,
  true,
);
geometry.setAttribute("paint", field);
const material = new MeshBasicNodeMaterial({
  colorNode: attribute("paint", "vec3"),
});
```

Use a named vertex-rate field with one to four components and the original mesh vertex count. The renderer validates context and allocation at draw time, binds the custom input for that draw and then restores the previous bindings. Clones share the underlying WebGL buffer. Replace lost handles and delete buffers when all users have finished.

Keep positions, indices and built-in attributes on the CPU. Derived layouts such as wireframes, instanced and skinned adapters, lines, points, CPU conversion, export and WebGPU require ordinary attributes.

### Sample a rational curve

The curve, surface and volume classes accept normalized parameters. A control point stores Cartesian coordinates and a weight, defaulting to one. This quadratic curve traces a quarter circle.

```js
import { Vector4 } from "three";
import { NURBSCurve } from "three/addons/curves/NURBSCurve.js";

const arc = new NURBSCurve(
  2,
  [0, 0, 0, 1, 1, 1],
  [
    new Vector4(1, 0, 0, 1),
    new Vector4(1, 1, 0, Math.SQRT1_2),
    new Vector4(0, 1, 0, 1),
  ],
);
const middle = arc.getPoint(0.5);
```

Use `NURBSSurface` for rectangular control nets indexed by U then V, and `NURBSVolume` for lattices indexed by U, V then W. Control edits affect the next sample. After editing a curve call `updateArcLengths()` before distance-based queries. The functions in `NURBSUtils.js` use the original knot coordinates. A selected span disambiguates one-sided derivatives at a repeated knot. Degree and derivative order are each limited to 64. Projecting a zero total weight fails.

### Geometry queries and scalar colors

Use `Capsule` or `OBB` to test local bounds and `MeshSurfaceSampler` to sample triangles. Set a per-vertex density with `setWeightAttribute(name)`, then call `build()`. A random generator returning values in [0, 1) makes scattering reproducible. Samples are in local coordinates. CPU sampling cannot read a borrowed WebGL buffer.

`ColorConverter` works in the current RGB space. The Display P3, linear Rec. 2020 and extended sRGB descriptors in `ColorSpaces.js` are already registered by fourJS. `Lut` maps a scalar to a range of up to 65,536 intervals. The table includes both endpoints. Creating a legend canvas requires a browser document.

### Test a model for collisions

Use `MD2Loader` to read MD2 version 8 meshes. Named suffixes such as `walk01` and `walk02` produce looping 10 fps morph clips in `geometry.animations`. Play them with an `AnimationMixer` on a mesh built from that geometry. The indexed mesh preserves UV seams. Skin filenames are available in `geometry.userData.skins`. No skin images are fetched. The absolute morph palette has a 2,048-frame and 64 MiB limit. For larger animations use the packed native `createMd2Loader` sampler.

`VOXLoader` reads MagicaVoxel 150 and 200 data. Add `result.scene` to the scene or use `buildMesh(result.chunks[0])` and `buildData3DTexture(result.chunks[0])` to make independent assets. The native mesher merges adjacent solid faces and converts coordinates to Y-up. Occupancy textures preserve the file axes and enclosed cells. Each chunk has packed XYZI bytes and a shared 256-entry RGBA palette. Rebuild after changing a chunk. The loader limits scene expansion to 65,536 objects. Call `result.dispose()` when done with its shared surfaces. Dispose of independent assets separately.

Use `VertexNormalsHelper` or `VertexTangentsHelper` to inspect CPU-readable geometry. Add each helper at the scene root and call `update()` after editing attributes or moving the mesh. The helpers draw one segment per vertex from the base geometry. Skinned poses and morph deformation are outside this view. Non-uniform scaling affects the normal and tangent directions independently. The length stays in world units.

`OctreeHelper` draws twelve edges for each nonempty box. Call `update()` after rebuilding the tree. Disposing a helper releases its own rendering resources and leaves the observed object or tree intact.

Build a static world-space snapshot with `new ConvexHull().setFromObject(object)` or `new Octree().fromGraphNode(object)`. Rebuild after editing transforms or geometry. A hull requires a noncoplanar volume and up to 16,384 finite points. Walk its faces using their connected half-edges. Face order depends on the native hull solver.

The octree accepts up to 131,072 triangles and a subdivision depth from 0 to 16. When further subdivision would exceed its budget, the remaining triangles stay in a leaf for exact testing. Rays hit front-facing triangles. A box, sphere or capsule query computes one correction pass. Recheck after applying a correction when multiple surfaces overlap.

### Keep bright values when exchanging images

Use `EXRLoader` or `HDRLoader` for linear images whose highlights exceed 1. Both default to half precision. Select `FloatType` for 32-bit samples. Use `HDRCubeTextureLoader` for six Radiance files in positive and negative X, Y, Z order. The legacy `RGBELoader` name shares the Radiance decoder.

```js
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import {
  EXRExporter,
  ZIP_COMPRESSION,
} from "three/addons/exporters/EXRExporter.js";
import { KTX2Exporter } from "three/addons/exporters/KTX2Exporter.js";

const image = await new EXRLoader().setPart(0).loadAsync("studio.exr");
const exr = await new EXRExporter().parse(image, {
  compression: ZIP_COMPRESSION,
});
const ktx = await new KTX2Exporter().parse(image);
```

Await `parse(buffer)` for EXR, TIFF and Targa. Radiance parsing is synchronous. One- and two-channel EXR data expand to RGBA for drawing. For export, supply RGBA data. KTX2 writes uncompressed levels. To read back a resolved 2D target, pass the renderer and target to the exporter. Use a half-float target for OpenEXR.

### Draw a thick line

```js
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

const path = new LineGeometry().setPositions([0, 0, 0, 1, 1, 0, 2, 0, 0]);
const line = new Line2(
  path,
  new LineMaterial({ color: 0x3377ff, linewidth: 5 }),
);
line.computeLineDistances();
scene.add(line);
```

Widths default to pixels. For camera-facing ribbons measured in scene units, set `worldUnits`. Picking tests the centerline and includes gaps in dashed strokes. Create at most 1,048,576 segments per geometry. Mesh export rejects the drawing template. Keep the source path when exporting a project.

### Make a label from a local typeface

```js
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";

const font = await new FontLoader().loadAsync("fonts/label.typeface.json");
const label = new TextGeometry("Level 1", { font, size: 1, depth: 0.1 });
```

Text produces buffer geometry with cap and wall groups. Use the buffer geometry API to edit its vertices. The constructor does not inherit from `ExtrudeGeometry`. Saved geometry contains the generated buffers so reopening works without the typeface or a JavaScript sampling function. Project decals onto the base mesh pose. Instance transforms are not applied.

### Load a color table or measured light profile

```js
import { FloatType } from "three";
import { LUTCubeLoader } from "three/addons/loaders/LUTCubeLoader.js";
import { IESLoader } from "three/addons/loaders/IESLoader.js";

const grade = await new LUTCubeLoader()
  .setType(FloatType)
  .loadAsync("grade.cube");
const intensity = await new IESLoader().loadAsync("lamp.ies");
```

Read the volume from `grade.texture3D`. Normalize the input color with `domainMin` and `domainMax` before sampling. The default byte format clamps outputs to the unit interval. Float tables retain the original samples on the CPU and upload as RGBA16F. `LUT3dlLoader` reads 3DL data and `LUTImageLoader` accepts an RGBA strip of square slices in either direction. Its `flip` option reverses the rows inside each slice.

An IES texture stores peak-normalized intensity. The horizontal axis measures polar angle and the vertical axis measures azimuth. Axially symmetric lights only require one row. Assigning a color table or light profile to a shader is a separate step.

### Decode Draco meshes, KTX2/PVR textures and SVG paths

`DRACOLoader` decodes standalone `.drc` meshes and point clouds and attaches to `GLTFLoader.setDRACOLoader()` for `KHR_draco_mesh_compression`. In line with fourJS's untrusted-content policy, `DRACOLoader` does not fetch or execute remote decoder scripts from `setDecoderPath()`; pass an application-owned Google Draco decoder module through `setDecoderConfig({ module })` or `setDecoderConfig({ createModule })`.

`KTX2Loader` reads raw Vulkan-format 2D and 3D images (round-tripping `KTX2Exporter` output) and precompressed BC, ETC2 and ASTC mip chains directly without an external transcoder. For BasisLZ or UASTC payloads and `GLTFLoader.setKTX2Loader()` (`KHR_texture_basisu`), supply a native transcoder via `setBasisTranscoder()` or `setTranscoderConfig({ wasmBinary })` and call `detectSupport(renderer)` or `detectSupportAsync(renderer)`.

`PVRLoader` parses PVRTC1 v2 and v3 2D textures and cubemaps into `CompressedTexture` mip chains. Uploading PVRTC blocks still requires a backend format table that supports PVRTC.

`SVGLoader` uses the native bounded SVG parser and stroke expander to build `ShapePath` arrays, `Shape` contours via `SVGLoader.createShapes()`, stroke meshes via `SVGLoader.pointsToStroke()` and `pointsToStrokeWithBuffers()`, and fill or stroke materials. Hostile `<!DOCTYPE` and `<!ENTITY` declarations are rejected before parsing.

### Clone rigs, transform scenes and modify meshes

- `SkeletonUtils.clone()` deep-clones hierarchies while rebinding every `SkinnedMesh` to its cloned bones and independent `Skeleton`. `retarget()` and `retargetClip()` align bind-pose orientations and optional hip translations across different rig proportions.
- `SceneUtils` exposes `createMeshesFromInstancedMesh`, `createMeshesFromMultiMaterialMesh`, `createMultiMaterialObject`, `reduceVertices`, `sortInstancedMesh` (backed by native `sortInstanceAttributes`), and the three traversal generators.
- `SimplifyModifier`, `TessellateModifier` and `EdgeSplitModifier` delegate directly to native `@fourjs/geometry` `simplifyGeometry`, `tessellateMesh` and `splitMeshEdges`.
- `RectAreaLightHelper` draws an outline and back-face quad tracking a `RectAreaLight`'s world transform, dimensions and color.
