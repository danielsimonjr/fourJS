/** Exact routes for a bundler, import map generator or Node resolve hook.
 * Workspace tests pass "fourJS" for the package name.
 */
export function threeAliases(packageName = "@danielsimonjr/fourjs") {
  const prefix = packageName + "/compat/";
  return Object.freeze({
    three: prefix + "three",
    "three/webgpu": prefix + "webgpu",
    "three/addons/animation/AnimationClipCreator.js":
      prefix + "addons/animation/AnimationClipCreator.js",
    "three/addons/animation/CCDIKSolver.js":
      prefix + "addons/animation/CCDIKSolver.js",
    "three/addons/capabilities/WebGL.js":
      prefix + "addons/capabilities/WebGL.js",
    "three/addons/capabilities/WebGPU.js":
      prefix + "addons/capabilities/WebGPU.js",
    "three/addons/environments/RoomEnvironment.js":
      prefix + "addons/environments/RoomEnvironment.js",
    "three/addons/environments/DebugEnvironment.js":
      prefix + "addons/environments/DebugEnvironment.js",
    "three/addons/environments/ColorEnvironment.js":
      prefix + "addons/environments/ColorEnvironment.js",
    "three/addons/controls/OrbitControls.js":
      prefix + "addons/controls/OrbitControls.js",
    "three/addons/controls/MapControls.js":
      prefix + "addons/controls/MapControls.js",
    "three/addons/controls/TransformControls.js":
      prefix + "addons/controls/TransformControls.js",
    "three/addons/controls/PointerLockControls.js":
      prefix + "addons/controls/PointerLockControls.js",
    "three/addons/controls/ArcballControls.js":
      prefix + "addons/controls/ArcballControls.js",
    "three/addons/controls/TrackballControls.js":
      prefix + "addons/controls/TrackballControls.js",
    "three/addons/controls/DragControls.js":
      prefix + "addons/controls/DragControls.js",
    "three/addons/controls/FlyControls.js":
      prefix + "addons/controls/FlyControls.js",
    "three/addons/controls/FirstPersonControls.js":
      prefix + "addons/controls/FirstPersonControls.js",
    "three/addons/lines/Line2.js": prefix + "addons/lines/Line2.js",
    "three/addons/lines/LineSegments2.js":
      prefix + "addons/lines/LineSegments2.js",
    "three/addons/lines/Wireframe.js": prefix + "addons/lines/Wireframe.js",
    "three/addons/lines/WireframeGeometry2.js":
      prefix + "addons/lines/WireframeGeometry2.js",
    "three/addons/lines/LineGeometry.js":
      prefix + "addons/lines/LineGeometry.js",
    "three/addons/lines/LineSegmentsGeometry.js":
      prefix + "addons/lines/LineSegmentsGeometry.js",
    "three/addons/lines/LineMaterial.js":
      prefix + "addons/lines/LineMaterial.js",
    "three/addons/lines/webgpu/Line2.js":
      prefix + "addons/lines/webgpu/Line2.js",
    "three/addons/lines/webgpu/LineSegments2.js":
      prefix + "addons/lines/webgpu/LineSegments2.js",
    "three/addons/lines/webgpu/Wireframe.js":
      prefix + "addons/lines/webgpu/Wireframe.js",
    "three/addons/utils/BufferGeometryUtils.js":
      prefix + "addons/utils/BufferGeometryUtils.js",
    "three/addons/utils/SceneUtils.js": prefix + "addons/utils/SceneUtils.js",
    "three/addons/utils/SkeletonUtils.js":
      prefix + "addons/utils/SkeletonUtils.js",
    "three/addons/modifiers/SimplifyModifier.js":
      prefix + "addons/modifiers/SimplifyModifier.js",
    "three/addons/modifiers/TessellateModifier.js":
      prefix + "addons/modifiers/TessellateModifier.js",
    "three/addons/modifiers/EdgeSplitModifier.js":
      prefix + "addons/modifiers/EdgeSplitModifier.js",
    "three/addons/postprocessing/Pass.js":
      prefix + "addons/postprocessing/Pass.js",
    "three/addons/postprocessing/EffectComposer.js":
      prefix + "addons/postprocessing/EffectComposer.js",
    "three/addons/postprocessing/RenderPass.js":
      prefix + "addons/postprocessing/RenderPass.js",
    "three/addons/postprocessing/FXAAPass.js":
      prefix + "addons/postprocessing/FXAAPass.js",
    "three/addons/postprocessing/OutputPass.js":
      prefix + "addons/postprocessing/OutputPass.js",
    "three/addons/postprocessing/AfterimagePass.js":
      prefix + "addons/postprocessing/AfterimagePass.js",
    "three/addons/postprocessing/ClearPass.js":
      prefix + "addons/postprocessing/ClearPass.js",
    "three/addons/postprocessing/SavePass.js":
      prefix + "addons/postprocessing/SavePass.js",
    "three/addons/postprocessing/TexturePass.js":
      prefix + "addons/postprocessing/TexturePass.js",
    "three/addons/postprocessing/BloomPass.js":
      prefix + "addons/postprocessing/BloomPass.js",
    "three/addons/postprocessing/UnrealBloomPass.js":
      prefix + "addons/postprocessing/UnrealBloomPass.js",
    "three/addons/postprocessing/DotScreenPass.js":
      prefix + "addons/postprocessing/DotScreenPass.js",
    "three/addons/postprocessing/FilmPass.js":
      prefix + "addons/postprocessing/FilmPass.js",
    "three/addons/postprocessing/SMAAPass.js":
      prefix + "addons/postprocessing/SMAAPass.js",
    "three/addons/postprocessing/GlitchPass.js":
      prefix + "addons/postprocessing/GlitchPass.js",
    "three/addons/postprocessing/LUTPass.js":
      prefix + "addons/postprocessing/LUTPass.js",
    "three/addons/postprocessing/HalftonePass.js":
      prefix + "addons/postprocessing/HalftonePass.js",
    "three/addons/postprocessing/BokehPass.js":
      prefix + "addons/postprocessing/BokehPass.js",
    "three/addons/postprocessing/OutlinePass.js":
      prefix + "addons/postprocessing/OutlinePass.js",
    "three/addons/postprocessing/RenderPixelatedPass.js":
      prefix + "addons/postprocessing/RenderPixelatedPass.js",
    "three/addons/postprocessing/SSAARenderPass.js":
      prefix + "addons/postprocessing/SSAARenderPass.js",
    "three/addons/postprocessing/TAARenderPass.js":
      prefix + "addons/postprocessing/TAARenderPass.js",
    "three/addons/postprocessing/SSAOPass.js":
      prefix + "addons/postprocessing/SSAOPass.js",
    "three/addons/postprocessing/GTAOPass.js":
      prefix + "addons/postprocessing/GTAOPass.js",
    "three/addons/postprocessing/SAOPass.js":
      prefix + "addons/postprocessing/SAOPass.js",
    "three/addons/postprocessing/SSRPass.js":
      prefix + "addons/postprocessing/SSRPass.js",
    "three/addons/postprocessing/RenderTransitionPass.js":
      prefix + "addons/postprocessing/RenderTransitionPass.js",
    "three/addons/postprocessing/CubeTexturePass.js":
      prefix + "addons/postprocessing/CubeTexturePass.js",
    "three/addons/postprocessing/MaskPass.js":
      prefix + "addons/postprocessing/MaskPass.js",
    "three/addons/loaders/DDSLoader.js": prefix + "addons/loaders/DDSLoader.js",
    "three/addons/loaders/DRACOLoader.js":
      prefix + "addons/loaders/DRACOLoader.js",
    "three/addons/loaders/KTXLoader.js": prefix + "addons/loaders/KTXLoader.js",
    "three/addons/loaders/KTX2Loader.js":
      prefix + "addons/loaders/KTX2Loader.js",
    "three/addons/loaders/PVRLoader.js": prefix + "addons/loaders/PVRLoader.js",
    "three/addons/loaders/SVGLoader.js": prefix + "addons/loaders/SVGLoader.js",
    "three/addons/loaders/FBXLoader.js": prefix + "addons/loaders/FBXLoader.js",
    "three/addons/loaders/ColladaLoader.js":
      prefix + "addons/loaders/ColladaLoader.js",
    "three/addons/loaders/KMZLoader.js": prefix + "addons/loaders/KMZLoader.js",
    "three/addons/loaders/USDLoader.js": prefix + "addons/loaders/USDLoader.js",
    "three/addons/loaders/USDZLoader.js":
      prefix + "addons/loaders/USDZLoader.js",
    "three/addons/loaders/3MFLoader.js": prefix + "addons/loaders/3MFLoader.js",
    "three/addons/loaders/AMFLoader.js": prefix + "addons/loaders/AMFLoader.js",
    "three/addons/loaders/TDSLoader.js": prefix + "addons/loaders/TDSLoader.js",
    "three/addons/loaders/VRMLLoader.js":
      prefix + "addons/loaders/VRMLLoader.js",
    "three/addons/loaders/GLTFLoader.js":
      prefix + "addons/loaders/GLTFLoader.js",
    "three/addons/exporters/GLTFExporter.js":
      prefix + "addons/exporters/GLTFExporter.js",
    "three/addons/exporters/EXRExporter.js":
      prefix + "addons/exporters/EXRExporter.js",
    "three/addons/exporters/KTX2Exporter.js":
      prefix + "addons/exporters/KTX2Exporter.js",
    "three/addons/exporters/OBJExporter.js":
      prefix + "addons/exporters/OBJExporter.js",
    "three/addons/exporters/PLYExporter.js":
      prefix + "addons/exporters/PLYExporter.js",
    "three/addons/exporters/STLExporter.js":
      prefix + "addons/exporters/STLExporter.js",
    "three/addons/exporters/USDZExporter.js":
      prefix + "addons/exporters/USDZExporter.js",
    "three/tsl": prefix + "tsl",
    "three/addons/curves/CurveExtras.js":
      prefix + "addons/curves/CurveExtras.js",
    "three/addons/curves/NURBSCurve.js": prefix + "addons/curves/NURBSCurve.js",
    "three/addons/curves/NURBSSurface.js":
      prefix + "addons/curves/NURBSSurface.js",
    "three/addons/curves/NURBSUtils.js": prefix + "addons/curves/NURBSUtils.js",
    "three/addons/curves/NURBSVolume.js":
      prefix + "addons/curves/NURBSVolume.js",
    "three/addons/math/Capsule.js": prefix + "addons/math/Capsule.js",
    "three/addons/math/ColorConverter.js":
      prefix + "addons/math/ColorConverter.js",
    "three/addons/math/ColorSpaces.js": prefix + "addons/math/ColorSpaces.js",
    "three/addons/math/Lut.js": prefix + "addons/math/Lut.js",
    "three/addons/math/MeshSurfaceSampler.js":
      prefix + "addons/math/MeshSurfaceSampler.js",
    "three/addons/math/OBB.js": prefix + "addons/math/OBB.js",
    "three/addons/math/ImprovedNoise.js":
      prefix + "addons/math/ImprovedNoise.js",
    "three/addons/math/SimplexNoise.js": prefix + "addons/math/SimplexNoise.js",
    "three/addons/math/ConvexHull.js": prefix + "addons/math/ConvexHull.js",
    "three/addons/helpers/VertexNormalsHelper.js":
      prefix + "addons/helpers/VertexNormalsHelper.js",
    "three/addons/helpers/VertexTangentsHelper.js":
      prefix + "addons/helpers/VertexTangentsHelper.js",
    "three/addons/helpers/OctreeHelper.js":
      prefix + "addons/helpers/OctreeHelper.js",
    "three/addons/helpers/RectAreaLightHelper.js":
      prefix + "addons/helpers/RectAreaLightHelper.js",
    "three/addons/math/Octree.js": prefix + "addons/math/Octree.js",
    "three/addons/loaders/IESLoader.js": prefix + "addons/loaders/IESLoader.js",
    "three/addons/loaders/LUT3dlLoader.js":
      prefix + "addons/loaders/LUT3dlLoader.js",
    "three/addons/loaders/LUTCubeLoader.js":
      prefix + "addons/loaders/LUTCubeLoader.js",
    "three/addons/loaders/LUTImageLoader.js":
      prefix + "addons/loaders/LUTImageLoader.js",
    "three/addons/loaders/EXRLoader.js": prefix + "addons/loaders/EXRLoader.js",
    "three/addons/loaders/HDRLoader.js": prefix + "addons/loaders/HDRLoader.js",
    "three/addons/loaders/HDRCubeTextureLoader.js":
      prefix + "addons/loaders/HDRCubeTextureLoader.js",
    "three/addons/loaders/RGBELoader.js":
      prefix + "addons/loaders/RGBELoader.js",
    "three/addons/loaders/TGALoader.js": prefix + "addons/loaders/TGALoader.js",
    "three/addons/loaders/TIFFLoader.js":
      prefix + "addons/loaders/TIFFLoader.js",
    "three/addons/geometries/BoxLineGeometry.js":
      prefix + "addons/geometries/BoxLineGeometry.js",
    "three/addons/geometries/ConvexGeometry.js":
      prefix + "addons/geometries/ConvexGeometry.js",
    "three/addons/geometries/DecalGeometry.js":
      prefix + "addons/geometries/DecalGeometry.js",
    "three/addons/geometries/LoftGeometry.js":
      prefix + "addons/geometries/LoftGeometry.js",
    "three/addons/geometries/ParametricFunctions.js":
      prefix + "addons/geometries/ParametricFunctions.js",
    "three/addons/geometries/ParametricGeometry.js":
      prefix + "addons/geometries/ParametricGeometry.js",
    "three/addons/geometries/RoundedBoxGeometry.js":
      prefix + "addons/geometries/RoundedBoxGeometry.js",
    "three/addons/geometries/TeapotGeometry.js":
      prefix + "addons/geometries/TeapotGeometry.js",
    "three/addons/geometries/TextGeometry.js":
      prefix + "addons/geometries/TextGeometry.js",
    "three/addons/loaders/FontLoader.js":
      prefix + "addons/loaders/FontLoader.js",
    "three/addons/loaders/OBJLoader.js": prefix + "addons/loaders/OBJLoader.js",
    "three/addons/loaders/MTLLoader.js": prefix + "addons/loaders/MTLLoader.js",
    "three/addons/loaders/GCodeLoader.js":
      prefix + "addons/loaders/GCodeLoader.js",
    "three/addons/loaders/PCDLoader.js": prefix + "addons/loaders/PCDLoader.js",
    "three/addons/loaders/BVHLoader.js": prefix + "addons/loaders/BVHLoader.js",
    "three/addons/loaders/MD2Loader.js": prefix + "addons/loaders/MD2Loader.js",
    "three/addons/loaders/VOXLoader.js": prefix + "addons/loaders/VOXLoader.js",
    "three/addons/loaders/MDDLoader.js": prefix + "addons/loaders/MDDLoader.js",
    "three/addons/loaders/PDBLoader.js": prefix + "addons/loaders/PDBLoader.js",
    "three/addons/loaders/VTKLoader.js": prefix + "addons/loaders/VTKLoader.js",
    "three/addons/loaders/PLYLoader.js": prefix + "addons/loaders/PLYLoader.js",
    "three/addons/loaders/STLLoader.js": prefix + "addons/loaders/STLLoader.js",
    "three/addons/loaders/XYZLoader.js": prefix + "addons/loaders/XYZLoader.js",
    "three/addons/exporters/DRACOExporter.js":
      prefix + "addons/exporters/DRACOExporter.js",
    "three/addons/loaders/3DMLoader.js": prefix + "addons/loaders/3DMLoader.js",
    "three/addons/loaders/LDrawLoader.js":
      prefix + "addons/loaders/LDrawLoader.js",
    "three/addons/loaders/LWOLoader.js": prefix + "addons/loaders/LWOLoader.js",
    "three/addons/loaders/MaterialXLoader.js":
      prefix + "addons/loaders/MaterialXLoader.js",
    "three/addons/loaders/NRRDLoader.js":
      prefix + "addons/loaders/NRRDLoader.js",
    "three/addons/loaders/UltraHDRLoader.js":
      prefix + "addons/loaders/UltraHDRLoader.js",
    "three/addons/loaders/JXLLoader.js": prefix + "addons/loaders/JXLLoader.js",
    "three/addons/loaders/SPLATLoader.js":
      prefix + "addons/loaders/SPLATLoader.js",
    "three/addons/loaders/KSPLATLoader.js":
      prefix + "addons/loaders/KSPLATLoader.js",
    "three/addons/loaders/SPZLoader.js": prefix + "addons/loaders/SPZLoader.js",
    "three/addons/loaders/GaussianSplatPLYLoader.js":
      prefix + "addons/loaders/GaussianSplatPLYLoader.js",
    "three/addons/objects/Sky.js": prefix + "addons/objects/Sky.js",
    "three/addons/objects/GroundedSkybox.js":
      prefix + "addons/objects/GroundedSkybox.js",
    "three/addons/objects/ShadowMesh.js":
      prefix + "addons/objects/ShadowMesh.js",
    "three/addons/objects/Lensflare.js": prefix + "addons/objects/Lensflare.js",
    "three/addons/objects/MarchingCubes.js":
      prefix + "addons/objects/MarchingCubes.js",
    "three/addons/helpers/PositionalAudioHelper.js":
      prefix + "addons/helpers/PositionalAudioHelper.js",
    "three/addons/helpers/AnimationPathHelper.js":
      prefix + "addons/helpers/AnimationPathHelper.js",
    "three/addons/helpers/ViewHelper.js":
      prefix + "addons/helpers/ViewHelper.js",
    "three/addons/utils/ColorUtils.js": prefix + "addons/utils/ColorUtils.js",
    "three/addons/utils/GeometryUtils.js":
      prefix + "addons/utils/GeometryUtils.js",
    "three/addons/utils/CameraUtils.js": prefix + "addons/utils/CameraUtils.js",
    "three/addons/utils/SortUtils.js": prefix + "addons/utils/SortUtils.js",
    "three/addons/utils/WorkerPool.js": prefix + "addons/utils/WorkerPool.js",
    "three/addons/utils/unwrapUVs.js": prefix + "addons/utils/unwrapUVs.js",
    "three/addons/objects/Reflector.js": prefix + "addons/objects/Reflector.js",
    "three/addons/objects/Refractor.js": prefix + "addons/objects/Refractor.js",
    "three/addons/objects/Water.js": prefix + "addons/objects/Water.js",
    "three/addons/objects/Water2.js": prefix + "addons/objects/Water2.js",
    "three/addons/objects/ReflectorForSSRPass.js":
      prefix + "addons/objects/ReflectorForSSRPass.js",
    "three/addons/renderers/CSS2DRenderer.js":
      prefix + "addons/renderers/CSS2DRenderer.js",
    "three/addons/renderers/CSS3DRenderer.js":
      prefix + "addons/renderers/CSS3DRenderer.js",
    "three/addons/effects/AsciiEffect.js":
      prefix + "addons/effects/AsciiEffect.js",
    "three/addons/helpers/TextureHelper.js":
      prefix + "addons/helpers/TextureHelper.js",
    "three/addons/helpers/LightProbeHelper.js":
      prefix + "addons/helpers/LightProbeHelper.js",
    "three/addons/utils/ShadowMapViewer.js":
      prefix + "addons/utils/ShadowMapViewer.js",
    "three/addons/utils/SceneOptimizer.js":
      prefix + "addons/utils/SceneOptimizer.js",
    "three/addons/modifiers/CurveModifier.js":
      prefix + "addons/modifiers/CurveModifier.js",
    "three/addons/textures/FlakesTexture.js":
      prefix + "addons/textures/FlakesTexture.js",
    "three/addons/lights/LightProbeGenerator.js":
      prefix + "addons/lights/LightProbeGenerator.js",
    "three/addons/csm/CSMFrustum.js": prefix + "addons/csm/CSMFrustum.js",
    "three/addons/csm/CSM.js": prefix + "addons/csm/CSM.js",
    "three/addons/csm/CSMHelper.js": prefix + "addons/csm/CSMHelper.js",
    "three/addons/misc/ConvexObjectBreaker.js":
      prefix + "addons/misc/ConvexObjectBreaker.js",
    "three/addons/utils/GeometryCompressionUtils.js":
      prefix + "addons/utils/GeometryCompressionUtils.js",
    "three/addons/utils/MeshletGeometryUtils.js":
      prefix + "addons/utils/MeshletGeometryUtils.js",
    "three/addons/utils/UVsDebug.js": prefix + "addons/utils/UVsDebug.js",
    "three/addons/loaders/lwo/IFFParser.js":
      prefix + "addons/loaders/lwo/IFFParser.js",
    "three/addons/loaders/lwo/LWO2Parser.js":
      prefix + "addons/loaders/lwo/LWO2Parser.js",
    "three/addons/loaders/lwo/LWO3Parser.js":
      prefix + "addons/loaders/lwo/LWO3Parser.js",
    "three/addons/loaders/usd/USDAParser.js":
      prefix + "addons/loaders/usd/USDAParser.js",
    "three/addons/loaders/usd/USDCParser.js":
      prefix + "addons/loaders/usd/USDCParser.js",
    "three/addons/loaders/usd/USDComposer.js":
      prefix + "addons/loaders/usd/USDComposer.js",
    "three/addons/loaders/collada/ColladaParser.js":
      prefix + "addons/loaders/collada/ColladaParser.js",
    "three/addons/loaders/collada/ColladaComposer.js":
      prefix + "addons/loaders/collada/ColladaComposer.js",
    "three/addons/loaders/materialx/MaterialXArchive.js":
      prefix + "addons/loaders/materialx/MaterialXArchive.js",
    "three/addons/loaders/materialx/MaterialXDocument.js":
      prefix + "addons/loaders/materialx/MaterialXDocument.js",
    "three/addons/loaders/materialx/MaterialXHextile.js":
      prefix + "addons/loaders/materialx/MaterialXHextile.js",
    "three/addons/loaders/materialx/MaterialXInterfaceValidation.js":
      prefix + "addons/loaders/materialx/MaterialXInterfaceValidation.js",
    "three/addons/loaders/materialx/MaterialXLog.js":
      prefix + "addons/loaders/materialx/MaterialXLog.js",
    "three/addons/loaders/materialx/MaterialXNodeDefs.js":
      prefix + "addons/loaders/materialx/MaterialXNodeDefs.js",
    "three/addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js":
      prefix + "addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js",
    "three/addons/loaders/materialx/MaterialXNodeLibrary.js":
      prefix + "addons/loaders/materialx/MaterialXNodeLibrary.js",
    "three/addons/loaders/materialx/MaterialXSurfaceMappings.js":
      prefix + "addons/loaders/materialx/MaterialXSurfaceMappings.js",
    "three/addons/loaders/materialx/MaterialXUtils.js":
      prefix + "addons/loaders/materialx/MaterialXUtils.js",
    "three/addons/loaders/materialx/compile/MaterialXCompileRegistry.js":
      prefix + "addons/loaders/materialx/compile/MaterialXCompileRegistry.js",
    "three/addons/loaders/materialx/parse/MaterialXParser.js":
      prefix + "addons/loaders/materialx/parse/MaterialXParser.js",
    "three/addons/inspector/Extension.js":
      prefix + "addons/inspector/Extension.js",
    "three/addons/inspector/Inspector.js":
      prefix + "addons/inspector/Inspector.js",
    "three/addons/inspector/RendererInspector.js":
      prefix + "addons/inspector/RendererInspector.js",
    "three/addons/inspector/Storage.js": prefix + "addons/inspector/Storage.js",
    "three/addons/inspector/tabs/Console.js":
      prefix + "addons/inspector/tabs/Console.js",
    "three/addons/inspector/tabs/Memory.js":
      prefix + "addons/inspector/tabs/Memory.js",
    "three/addons/inspector/tabs/Parameters.js":
      prefix + "addons/inspector/tabs/Parameters.js",
    "three/addons/inspector/tabs/Performance.js":
      prefix + "addons/inspector/tabs/Performance.js",
    "three/addons/inspector/tabs/Settings.js":
      prefix + "addons/inspector/tabs/Settings.js",
    "three/addons/inspector/tabs/Timeline.js":
      prefix + "addons/inspector/tabs/Timeline.js",
    "three/addons/inspector/tabs/Viewer.js":
      prefix + "addons/inspector/tabs/Viewer.js",
    "three/addons/inspector/ui/Graph.js":
      prefix + "addons/inspector/ui/Graph.js",
    "three/addons/inspector/ui/Item.js": prefix + "addons/inspector/ui/Item.js",
    "three/addons/inspector/ui/List.js": prefix + "addons/inspector/ui/List.js",
    "three/addons/inspector/ui/Profiler.js":
      prefix + "addons/inspector/ui/Profiler.js",
    "three/addons/inspector/ui/Style.js":
      prefix + "addons/inspector/ui/Style.js",
    "three/addons/inspector/ui/Tab.js": prefix + "addons/inspector/ui/Tab.js",
    "three/addons/inspector/ui/Values.js":
      prefix + "addons/inspector/ui/Values.js",
    "three/addons/inspector/ui/utils.js":
      prefix + "addons/inspector/ui/utils.js",
    "three/addons/inspector/extensions/color-grading/ColorGrading.js":
      prefix + "addons/inspector/extensions/color-grading/ColorGrading.js",
    "three/addons/inspector/extensions/color-grading/ColorWheel.js":
      prefix + "addons/inspector/extensions/color-grading/ColorWheel.js",
    "three/addons/inspector/extensions/color-grading/CurveEditor.js":
      prefix + "addons/inspector/extensions/color-grading/CurveEditor.js",
    "three/addons/inspector/extensions/color-grading/LUT3DStyle.js":
      prefix + "addons/inspector/extensions/color-grading/LUT3DStyle.js",
    "three/addons/inspector/extensions/color-grading/LUTMath.js":
      prefix + "addons/inspector/extensions/color-grading/LUTMath.js",
    "three/addons/inspector/extensions/color-grading/modules/BrightnessModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/BrightnessModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ColorWheelModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ContrastModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ContrastModule.js",
    "three/addons/inspector/extensions/color-grading/modules/CurvesModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/CurvesModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ExposureHueModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ExposureModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ExposureModule.js",
    "three/addons/inspector/extensions/color-grading/modules/HueModule.js":
      prefix + "addons/inspector/extensions/color-grading/modules/HueModule.js",
    "three/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js",
    "three/addons/inspector/extensions/color-grading/modules/Module.js":
      prefix + "addons/inspector/extensions/color-grading/modules/Module.js",
    "three/addons/inspector/extensions/color-grading/modules/OutputModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/OutputModule.js",
    "three/addons/inspector/extensions/color-grading/modules/RendererModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/RendererModule.js",
    "three/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/SatVibranceModule.js",
    "three/addons/inspector/extensions/color-grading/modules/SaturationModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/SaturationModule.js",
    "three/addons/inspector/extensions/color-grading/modules/VibranceModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/VibranceModule.js",
    "three/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js":
      prefix +
      "addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js",
    "three/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js":
      prefix + "addons/inspector/extensions/tsl-graph/TSLGraphEditor.js",
    "three/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js":
      prefix + "addons/inspector/extensions/tsl-graph/TSLGraphLoader.js",
    "three/addons/transpiler/AST.js": prefix + "addons/transpiler/AST.js",
    "three/addons/transpiler/GLSLDecoder.js":
      prefix + "addons/transpiler/GLSLDecoder.js",
    "three/addons/transpiler/Linker.js": prefix + "addons/transpiler/Linker.js",
    "three/addons/transpiler/ShaderToyDecoder.js":
      prefix + "addons/transpiler/ShaderToyDecoder.js",
    "three/addons/transpiler/TSLEncoder.js":
      prefix + "addons/transpiler/TSLEncoder.js",
    "three/addons/transpiler/Transpiler.js":
      prefix + "addons/transpiler/Transpiler.js",
    "three/addons/transpiler/TranspilerUtils.js":
      prefix + "addons/transpiler/TranspilerUtils.js",
    "three/addons/transpiler/WGSLEncoder.js":
      prefix + "addons/transpiler/WGSLEncoder.js",

    "three/addons/misc/Volume.js": prefix + "addons/misc/Volume.js",
    "three/addons/misc/VolumeSlice.js": prefix + "addons/misc/VolumeSlice.js",
    "three/addons/misc/MorphAnimMesh.js":
      prefix + "addons/misc/MorphAnimMesh.js",
    "three/addons/misc/MorphBlendMesh.js":
      prefix + "addons/misc/MorphBlendMesh.js",
    "three/addons/misc/TileCreasedNormalsPlugin.js":
      prefix + "addons/misc/TileCreasedNormalsPlugin.js",
    "three/addons/materials/WoodNodeMaterial.js":
      prefix + "addons/materials/WoodNodeMaterial.js",
    "three/addons/materials/LDrawConditionalLineMaterial.js":
      prefix + "addons/materials/LDrawConditionalLineMaterial.js",
    "three/addons/materials/LDrawConditionalLineNodeMaterial.js":
      prefix + "addons/materials/LDrawConditionalLineNodeMaterial.js",
    "three/addons/utils/WebGLTextureUtils.js":
      prefix + "addons/utils/WebGLTextureUtils.js",
    "three/addons/utils/WebGPUTextureUtils.js":
      prefix + "addons/utils/WebGPUTextureUtils.js",
    "three/addons/interaction/InteractionManager.js":
      prefix + "addons/interaction/InteractionManager.js",
    "three/addons/lighting/LightProbeGrid.js":
      prefix + "addons/lighting/LightProbeGrid.js",
    "three/addons/lighting/LightProbeGridWebGL.js":
      prefix + "addons/lighting/LightProbeGridWebGL.js",
    "three/addons/lighting/LightProbeGridUtils.js":
      prefix + "addons/lighting/LightProbeGridUtils.js",
    "three/addons/helpers/LightProbeGridHelper.js":
      prefix + "addons/helpers/LightProbeGridHelper.js",
    "three/addons/helpers/LightProbeGridHelperWebGL.js":
      prefix + "addons/helpers/LightProbeGridHelperWebGL.js",
    "three/addons/lights/RectAreaLightUniformsLib.js":
      prefix + "addons/lights/RectAreaLightUniformsLib.js",
    "three/addons/lights/RectAreaLightTexturesLib.js":
      prefix + "addons/lights/RectAreaLightTexturesLib.js",
    "three/addons/lights/SunLight.js": prefix + "addons/lights/SunLight.js",
    "three/addons/lights/SunLightShadow.js":
      prefix + "addons/lights/SunLightShadow.js",
    "three/addons/physics/RapierPhysics.js":
      prefix + "addons/physics/RapierPhysics.js",
    "three/addons/helpers/RapierHelper.js":
      prefix + "addons/helpers/RapierHelper.js",
    "three/addons/generators/CityGenerator.js":
      prefix + "addons/generators/CityGenerator.js",
    "three/addons/generators/ForestGenerator.js":
      prefix + "addons/generators/ForestGenerator.js",
    "three/addons/generators/TerrainGenerator.js":
      prefix + "addons/generators/TerrainGenerator.js",
    "three/addons/generators/TreeGenerator.js":
      prefix + "addons/generators/TreeGenerator.js",
    "three/addons/generators/city/BenchGenerator.js":
      prefix + "addons/generators/city/BenchGenerator.js",
    "three/addons/generators/city/CarGenerator.js":
      prefix + "addons/generators/city/CarGenerator.js",
    "three/addons/generators/city/CityGeneratorUtils.js":
      prefix + "addons/generators/city/CityGeneratorUtils.js",
    "three/addons/generators/city/HydrantGenerator.js":
      prefix + "addons/generators/city/HydrantGenerator.js",
    "three/addons/generators/city/InstancedMeshGenerator.js":
      prefix + "addons/generators/city/InstancedMeshGenerator.js",
    "three/addons/generators/city/PersonGenerator.js":
      prefix + "addons/generators/city/PersonGenerator.js",
    "three/addons/generators/city/SidewalkGenerator.js":
      prefix + "addons/generators/city/SidewalkGenerator.js",
    "three/addons/generators/city/SkyscraperGenerator.js":
      prefix + "addons/generators/city/SkyscraperGenerator.js",
    "three/addons/generators/city/StreetTreeGenerator.js":
      prefix + "addons/generators/city/StreetTreeGenerator.js",
    "three/addons/generators/city/StreetlightGenerator.js":
      prefix + "addons/generators/city/StreetlightGenerator.js",
    "three/addons/generators/city/TrafficlightGenerator.js":
      prefix + "addons/generators/city/TrafficlightGenerator.js",
    "three/addons/generators/city/TrashcanGenerator.js":
      prefix + "addons/generators/city/TrashcanGenerator.js",
    "three/addons/misc/GPUComputationRenderer.js":
      prefix + "addons/misc/GPUComputationRenderer.js",
    "three/addons/misc/MD2Character.js": prefix + "addons/misc/MD2Character.js",
    "three/addons/misc/MD2CharacterComplex.js":
      prefix + "addons/misc/MD2CharacterComplex.js",
    "three/addons/misc/ProgressiveLightMap.js":
      prefix + "addons/misc/ProgressiveLightMap.js",
    "three/addons/misc/ProgressiveLightMapGPU.js":
      prefix + "addons/misc/ProgressiveLightMapGPU.js",
    "three/addons/misc/RollerCoaster.js":
      prefix + "addons/misc/RollerCoaster.js",
    "three/addons/misc/Sculptor.js": prefix + "addons/misc/Sculptor.js",
    "three/addons/misc/SculptorMesh.js": prefix + "addons/misc/SculptorMesh.js",
    "three/addons/misc/SculptorTools.js":
      prefix + "addons/misc/SculptorTools.js",
    "three/addons/misc/SculptorUtils.js":
      prefix + "addons/misc/SculptorUtils.js",
    "three/addons/loaders/TTFLoader.js": prefix + "addons/loaders/TTFLoader.js",
    "three/addons/objects/GaussianSplat.js":
      prefix + "addons/objects/GaussianSplat.js",
    "three/addons/utils/GaussianSplatUtils.js":
      prefix + "addons/utils/GaussianSplatUtils.js",
    "three/addons/renderers/Projector.js":
      prefix + "addons/renderers/Projector.js",
    "three/addons/renderers/SVGRenderer.js":
      prefix + "addons/renderers/SVGRenderer.js",
    "three/addons/webxr/VRButton.js": prefix + "addons/webxr/VRButton.js",
    "three/addons/webxr/ARButton.js": prefix + "addons/webxr/ARButton.js",
    "three/addons/webxr/XRButton.js": prefix + "addons/webxr/XRButton.js",
    "three/addons/webxr/Text2D.js": prefix + "addons/webxr/Text2D.js",
    "three/addons/csm/CSMShader.js": prefix + "addons/csm/CSMShader.js",
    "three/addons/shaders/ToonShader.js":
      prefix + "addons/shaders/ToonShader.js",
    "three/addons/shaders/SubsurfaceScatteringShader.js":
      prefix + "addons/shaders/SubsurfaceScatteringShader.js",
    "three/addons/shaders/VolumeShader.js":
      prefix + "addons/shaders/VolumeShader.js",
    "three/addons/shaders/WaterRefractionShader.js":
      prefix + "addons/shaders/WaterRefractionShader.js",
    "three/addons/shaders/BokehShader2.js":
      prefix + "addons/shaders/BokehShader2.js",
    "three/addons/shaders/DepthLimitedBlurShader.js":
      prefix + "addons/shaders/DepthLimitedBlurShader.js",
    "three/addons/shaders/GTAOShader.js":
      prefix + "addons/shaders/GTAOShader.js",
    "three/addons/shaders/PoissonDenoiseShader.js":
      prefix + "addons/shaders/PoissonDenoiseShader.js",
    "three/addons/shaders/SMAAShader.js":
      prefix + "addons/shaders/SMAAShader.js",
    "three/addons/shaders/SSAOShader.js":
      prefix + "addons/shaders/SSAOShader.js",
    "three/addons/shaders/SSRShader.js": prefix + "addons/shaders/SSRShader.js",
    "three/addons/postprocessing/ShaderPass.js":
      prefix + "addons/postprocessing/ShaderPass.js",
    "three/addons/shaders/ACESFilmicToneMappingShader.js":
      prefix + "addons/shaders/ACESFilmicToneMappingShader.js",
    "three/addons/shaders/BasicShader.js":
      prefix + "addons/shaders/BasicShader.js",
    "three/addons/shaders/BleachBypassShader.js":
      prefix + "addons/shaders/BleachBypassShader.js",
    "three/addons/shaders/BlendShader.js":
      prefix + "addons/shaders/BlendShader.js",
    "three/addons/shaders/BrightnessContrastShader.js":
      prefix + "addons/shaders/BrightnessContrastShader.js",
    "three/addons/shaders/ColorCorrectionShader.js":
      prefix + "addons/shaders/ColorCorrectionShader.js",
    "three/addons/shaders/ColorifyShader.js":
      prefix + "addons/shaders/ColorifyShader.js",
    "three/addons/shaders/ConvolutionShader.js":
      prefix + "addons/shaders/ConvolutionShader.js",
    "three/addons/shaders/CopyShader.js":
      prefix + "addons/shaders/CopyShader.js",
    "three/addons/shaders/DOFMipMapShader.js":
      prefix + "addons/shaders/DOFMipMapShader.js",
    "three/addons/shaders/ExposureShader.js":
      prefix + "addons/shaders/ExposureShader.js",
    "three/addons/shaders/FXAAShader.js":
      prefix + "addons/shaders/FXAAShader.js",
    "three/addons/shaders/FocusShader.js":
      prefix + "addons/shaders/FocusShader.js",
    "three/addons/shaders/FreiChenShader.js":
      prefix + "addons/shaders/FreiChenShader.js",
    "three/addons/shaders/GammaCorrectionShader.js":
      prefix + "addons/shaders/GammaCorrectionShader.js",
    "three/addons/shaders/HorizontalBlurShader.js":
      prefix + "addons/shaders/HorizontalBlurShader.js",
    "three/addons/shaders/HorizontalTiltShiftShader.js":
      prefix + "addons/shaders/HorizontalTiltShiftShader.js",
    "three/addons/shaders/HueSaturationShader.js":
      prefix + "addons/shaders/HueSaturationShader.js",
    "three/addons/shaders/KaleidoShader.js":
      prefix + "addons/shaders/KaleidoShader.js",
    "three/addons/shaders/LuminosityHighPassShader.js":
      prefix + "addons/shaders/LuminosityHighPassShader.js",
    "three/addons/shaders/LuminosityShader.js":
      prefix + "addons/shaders/LuminosityShader.js",
    "three/addons/shaders/MirrorShader.js":
      prefix + "addons/shaders/MirrorShader.js",
    "three/addons/shaders/NormalMapShader.js":
      prefix + "addons/shaders/NormalMapShader.js",
    "three/addons/shaders/OutputShader.js":
      prefix + "addons/shaders/OutputShader.js",
    "three/addons/shaders/RGBShiftShader.js":
      prefix + "addons/shaders/RGBShiftShader.js",
    "three/addons/shaders/SepiaShader.js":
      prefix + "addons/shaders/SepiaShader.js",
    "three/addons/shaders/SobelOperatorShader.js":
      prefix + "addons/shaders/SobelOperatorShader.js",
    "three/addons/shaders/TechnicolorShader.js":
      prefix + "addons/shaders/TechnicolorShader.js",
    "three/addons/shaders/TriangleBlurShader.js":
      prefix + "addons/shaders/TriangleBlurShader.js",
    "three/addons/shaders/UnpackDepthRGBAShader.js":
      prefix + "addons/shaders/UnpackDepthRGBAShader.js",
    "three/addons/shaders/VerticalBlurShader.js":
      prefix + "addons/shaders/VerticalBlurShader.js",
    "three/addons/shaders/VerticalTiltShiftShader.js":
      prefix + "addons/shaders/VerticalTiltShiftShader.js",
    "three/addons/shaders/VignetteShader.js":
      prefix + "addons/shaders/VignetteShader.js",
    "three/addons/shaders/AfterimageShader.js":
      prefix + "addons/shaders/AfterimageShader.js",
    "three/addons/shaders/BokehShader.js":
      prefix + "addons/shaders/BokehShader.js",
    "three/addons/shaders/DigitalGlitch.js":
      prefix + "addons/shaders/DigitalGlitch.js",
    "three/addons/shaders/DotScreenShader.js":
      prefix + "addons/shaders/DotScreenShader.js",
    "three/addons/shaders/FilmShader.js":
      prefix + "addons/shaders/FilmShader.js",
    "three/addons/shaders/HalftoneShader.js":
      prefix + "addons/shaders/HalftoneShader.js",
    "three/addons/shaders/SAOShader.js": prefix + "addons/shaders/SAOShader.js",
    "three/addons/shaders/VelocityShader.js":
      prefix + "addons/shaders/VelocityShader.js",
    "three/addons/physics/AmmoPhysics.js":
      prefix + "addons/physics/AmmoPhysics.js",
    "three/addons/physics/JoltPhysics.js":
      prefix + "addons/physics/JoltPhysics.js",
    "three/addons/modifiers/CurveModifierGPU.js":
      prefix + "addons/modifiers/CurveModifierGPU.js",
    "three/addons/offscreen/jank.js": prefix + "addons/offscreen/jank.js",
    "three/addons/offscreen/offscreen.js":
      prefix + "addons/offscreen/offscreen.js",
    "three/addons/offscreen/scene.js": prefix + "addons/offscreen/scene.js",
    "three/addons/gpgpu/CountingSort.js":
      prefix + "addons/gpgpu/CountingSort.js",
    "three/addons/tsl/utils/TAAUtils.js":
      prefix + "addons/tsl/utils/TAAUtils.js",
    "three/addons/webxr/OculusHandModel.js":
      prefix + "addons/webxr/OculusHandModel.js",
    "three/addons/webxr/OculusHandPointerModel.js":
      prefix + "addons/webxr/OculusHandPointerModel.js",
    "three/addons/webxr/WebGLXRFallback.js":
      prefix + "addons/webxr/WebGLXRFallback.js",
    "three/addons/webxr/XRControllerModelFactory.js":
      prefix + "addons/webxr/XRControllerModelFactory.js",
    "three/addons/webxr/XREstimatedLight.js":
      prefix + "addons/webxr/XREstimatedLight.js",
    "three/addons/webxr/XRHandMeshModel.js":
      prefix + "addons/webxr/XRHandMeshModel.js",
    "three/addons/webxr/XRHandModelFactory.js":
      prefix + "addons/webxr/XRHandModelFactory.js",
    "three/addons/webxr/XRHandPrimitiveModel.js":
      prefix + "addons/webxr/XRHandPrimitiveModel.js",
    "three/addons/webxr/XRPlanes.js": prefix + "addons/webxr/XRPlanes.js",
    "three/addons/loaders/GLTFGaussianSplatLoaderExtension.js":
      prefix + "addons/loaders/GLTFGaussianSplatLoaderExtension.js",
    "three/addons/interactive/SelectionBox.js":
      prefix + "addons/interactive/SelectionBox.js",
    "three/addons/interactive/SelectionHelper.js":
      prefix + "addons/interactive/SelectionHelper.js",
    "three/addons/interactive/InteractiveGroup.js":
      prefix + "addons/interactive/InteractiveGroup.js",
    "three/addons/interactive/HTMLMesh.js":
      prefix + "addons/interactive/HTMLMesh.js",
    "three/addons/effects/StereoEffect.js":
      prefix + "addons/effects/StereoEffect.js",
    "three/addons/effects/AnaglyphEffect.js":
      prefix + "addons/effects/AnaglyphEffect.js",
    "three/addons/effects/ParallaxBarrierEffect.js":
      prefix + "addons/effects/ParallaxBarrierEffect.js",
    "three/addons/effects/OutlineEffect.js":
      prefix + "addons/effects/OutlineEffect.js",
    "three/addons/objects/SkyMesh.js": prefix + "addons/objects/SkyMesh.js",
    "three/addons/objects/WaterMesh.js": prefix + "addons/objects/WaterMesh.js",
    "three/addons/objects/Water2Mesh.js":
      prefix + "addons/objects/Water2Mesh.js",
    "three/addons/objects/LensflareMesh.js":
      prefix + "addons/objects/LensflareMesh.js",
    "three/addons/helpers/LightProbeHelperGPU.js":
      prefix + "addons/helpers/LightProbeHelperGPU.js",
    "three/addons/helpers/TextureHelperGPU.js":
      prefix + "addons/helpers/TextureHelperGPU.js",
    "three/addons/utils/ShadowMapViewerGPU.js":
      prefix + "addons/utils/ShadowMapViewerGPU.js",
    "three/addons/utils/LDrawUtils.js": prefix + "addons/utils/LDrawUtils.js",
    "three/addons/misc/Gyroscope.js": prefix + "addons/misc/Gyroscope.js",
    "three/addons/misc/TubePainter.js": prefix + "addons/misc/TubePainter.js",
    "three/addons/tsl/lighting/data/AmbientLightDataNode.js":
      prefix + "addons/tsl/lighting/data/AmbientLightDataNode.js",
    "three/addons/tsl/display/BleachBypass.js":
      prefix + "addons/tsl/display/BleachBypass.js",
    "three/addons/tsl/display/Sepia.js": prefix + "addons/tsl/display/Sepia.js",
    "three/addons/tsl/display/Shape.js": prefix + "addons/tsl/display/Shape.js",
  });
}

/** Exact regular expressions for Vite and Rollup's alias plugin. */
export function threeViteAliases(packageName?: string) {
  return Object.entries(threeAliases(packageName)).map(
    ([name, replacement]) => ({
      find: new RegExp("^" + name.replaceAll(".", "\\.") + "$"),
      replacement,
    }),
  );
}
