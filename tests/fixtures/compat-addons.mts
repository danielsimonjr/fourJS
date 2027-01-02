// Compiled with the exact fourJS aliases only, without ambient Node declarations.
import { FileLoader, LoadingManager, PerspectiveCamera, Scene } from "three";
import { HTMLTexture, WebGLUtils, UnsignedByteType } from "three";

export function elementMap(
  element: HTMLDivElement,
  gl: WebGL2RenderingContext,
) {
  const { convert } = WebGLUtils(gl, { get: (name) => gl.getExtension(name) });
  const token: number | null = convert(UnsignedByteType);
  const map = new HTMLTexture(element);
  map.needsUpdate = true;
  return { map, token };
}
import {
  CompressedTextureLoader,
  CompressedArrayTexture,
  CompressedCubeTexture,
  RGBA_S3TC_DXT1_Format,
} from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export function compose(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
) {
  const composer = new EffectComposer(renderer);
  const passes: Pass[] = [
    new RenderPass(scene, camera),
    new FXAAPass(),
    new OutputPass(),
  ];
  for (const pass of passes) composer.addPass(pass);
  const quad = new FullScreenQuad(new MeshBasicMaterial());
  composer.setSize(640, 360);
  composer.render(0.016);
  return { composer, passes, quad };
}

import { DDSLoader } from "three/addons/loaders/DDSLoader.js";
import { KTXLoader } from "three/addons/loaders/KTXLoader.js";

export async function loadBlockTextures(url: string, faces: string[]) {
  const files: CompressedTextureLoader[] = [new DDSLoader(), new KTXLoader()];
  const sheet = await files[0].loadAsync(url);
  const array = new CompressedArrayTexture(
    sheet.mipmaps,
    sheet.width,
    sheet.height,
    1,
    sheet.format,
  );
  array.addLayerUpdate(0);
  array.needsUpdate = true;
  const cube = await files[1].loadAsync(faces);
  return {
    sheet,
    array,
    cube,
    empty: new CompressedCubeTexture([], RGBA_S3TC_DXT1_Format),
  };
}
import {
  Audio,
  type AudioListener,
  AudioLoader,
  DataUtils,
  Data3DTexture,
  DataArrayTexture,
  InstancedBufferAttribute,
  Float16BufferAttribute,
  Uint8ClampedBufferAttribute,
  Shape,
  Path,
  ShapeGeometry,
  Vector2,
  LineCurve,
  CurvePath,
} from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { FlyControls } from "three/addons/controls/FlyControls.js";
import { FirstPersonControls } from "three/addons/controls/FirstPersonControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { PCDLoader } from "three/addons/loaders/PCDLoader.js";
import { GCodeLoader } from "three/addons/loaders/GCodeLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { PLYExporter } from "three/addons/exporters/PLYExporter.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";

export function exportSurfaces(scene: Scene) {
  const obj: string = new OBJExporter().parse(scene);
  const ascii: string = new STLExporter().parse(scene);
  const stl: DataView = new STLExporter().parse(scene, { binary: true });
  const ply = new PLYExporter();
  const text: string = ply.parse(scene, (data) => data.startsWith("ply"));
  const binary: ArrayBuffer = ply.parse(scene, (data) => new DataView(data), {
    binary: true,
    littleEndian: true,
    excludeAttributes: ["color"],
  });
  return { obj, ascii, stl, text, binary };
}

import { FlakesTexture } from "three/addons/textures/FlakesTexture.js";
import { LightProbeGenerator } from "three/addons/lights/LightProbeGenerator.js";
import { CSMFrustum } from "three/addons/csm/CSMFrustum.js";
import { CSM } from "three/addons/csm/CSM.js";
import { CSMHelper } from "three/addons/csm/CSMHelper.js";
import { ConvexObjectBreaker } from "three/addons/misc/ConvexObjectBreaker.js";
import {
  compressNormals,
  compressPositions,
  compressUvs,
} from "three/addons/utils/GeometryCompressionUtils.js";
import {
  MAX_LODS,
  MESHLET_SIZE,
  createMeshlets,
  ready,
} from "three/addons/utils/MeshletGeometryUtils.js";
import { UVsDebug } from "three/addons/utils/UVsDebug.js";
import { IFFParser } from "three/addons/loaders/lwo/IFFParser.js";
import { LWO2Parser } from "three/addons/loaders/lwo/LWO2Parser.js";
import { LWO3Parser } from "three/addons/loaders/lwo/LWO3Parser.js";
import { USDAParser } from "three/addons/loaders/usd/USDAParser.js";
import { USDCParser } from "three/addons/loaders/usd/USDCParser.js";
import { SpecType, USDComposer } from "three/addons/loaders/usd/USDComposer.js";
import {
  ColladaParser,
  getElementsByTagName,
  parseFloats,
  parseId,
  parseInts,
  parseStrings,
} from "three/addons/loaders/collada/ColladaParser.js";
import { ColladaComposer } from "three/addons/loaders/collada/ColladaComposer.js";
import {
  createArchiveResolver,
  isZipBuffer,
  readMtlxArchive,
} from "three/addons/loaders/materialx/MaterialXArchive.js";
import { MaterialXDocument } from "three/addons/loaders/materialx/MaterialXDocument.js";
import {
  mxHextileComputeBlendWeights,
  mxHextileCoord,
} from "three/addons/loaders/materialx/MaterialXHextile.js";
import { createStrictInterfaceValidator } from "three/addons/loaders/materialx/MaterialXInterfaceValidation.js";
import {
  MaterialXLog,
  MaterialXLogCodes,
} from "three/addons/loaders/materialx/MaterialXLog.js";
import {
  getNodeDefNames,
  resolveNodeDef,
} from "three/addons/loaders/materialx/MaterialXNodeDefs.js";
import MaterialXNodeInterfaceRegistry from "three/addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js";
import { MtlXLibrary } from "three/addons/loaders/materialx/MaterialXNodeLibrary.js";
import {
  MaterialXSurfaceMappings,
  getSupportedSurfaceCategories,
} from "three/addons/loaders/materialx/MaterialXSurfaceMappings.js";
import {
  resolveTextureAddressMode,
  toVec3Channels,
} from "three/addons/loaders/materialx/MaterialXUtils.js";
import {
  compileNodeFromRegistry,
  createMaterialXCompileRegistry,
} from "three/addons/loaders/materialx/compile/MaterialXCompileRegistry.js";
import {
  parseMaterialXNodeTree,
  parseMaterialXText,
} from "three/addons/loaders/materialx/parse/MaterialXParser.js";
import { Extension } from "three/addons/inspector/Extension.js";
import { Inspector } from "three/addons/inspector/Inspector.js";
import { RendererInspector } from "three/addons/inspector/RendererInspector.js";
import { getItem, setItem } from "three/addons/inspector/Storage.js";
import { Console } from "three/addons/inspector/tabs/Console.js";
import { Memory } from "three/addons/inspector/tabs/Memory.js";
import { Parameters as InspectorParameters } from "three/addons/inspector/tabs/Parameters.js";
import { Performance } from "three/addons/inspector/tabs/Performance.js";
import { Settings } from "three/addons/inspector/tabs/Settings.js";
import { Timeline } from "three/addons/inspector/tabs/Timeline.js";
import { Viewer } from "three/addons/inspector/tabs/Viewer.js";
import { Graph } from "three/addons/inspector/ui/Graph.js";
import { Item } from "three/addons/inspector/ui/Item.js";
import { List } from "three/addons/inspector/ui/List.js";
import { Profiler } from "three/addons/inspector/ui/Profiler.js";
import { Style } from "three/addons/inspector/ui/Style.js";
import { Tab } from "three/addons/inspector/ui/Tab.js";
import { ValueSlider } from "three/addons/inspector/ui/Values.js";
import { formatBytes } from "three/addons/inspector/ui/utils.js";
import { ColorGrading } from "three/addons/inspector/extensions/color-grading/ColorGrading.js";
import { ColorWheel } from "three/addons/inspector/extensions/color-grading/ColorWheel.js";
import { CurveEditor } from "three/addons/inspector/extensions/color-grading/CurveEditor.js";
import { LUT3DStyle } from "three/addons/inspector/extensions/color-grading/LUT3DStyle.js";
import {
  LUT_PRESETS,
  applyColorTransform,
  createDefaultParams,
  evaluateSpline,
  exportCubeFormat,
  exportLUTCanvas,
  generate3DLUTData,
  hsvToRgb,
  parseCubeFormat,
  rgbToHsv,
  sample3DLUT,
} from "three/addons/inspector/extensions/color-grading/LUTMath.js";
import { BrightnessModule } from "three/addons/inspector/extensions/color-grading/modules/BrightnessModule.js";
import { ColorWheelModule } from "three/addons/inspector/extensions/color-grading/modules/ColorWheelModule.js";
import { ContrastModule } from "three/addons/inspector/extensions/color-grading/modules/ContrastModule.js";
import { CurvesModule } from "three/addons/inspector/extensions/color-grading/modules/CurvesModule.js";
import { ExposureHueModule } from "three/addons/inspector/extensions/color-grading/modules/ExposureHueModule.js";
import { ExposureModule } from "three/addons/inspector/extensions/color-grading/modules/ExposureModule.js";
import { HueModule } from "three/addons/inspector/extensions/color-grading/modules/HueModule.js";
import { ImportedCubeModule } from "three/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js";
import { Module } from "three/addons/inspector/extensions/color-grading/modules/Module.js";
import { OutputModule } from "three/addons/inspector/extensions/color-grading/modules/OutputModule.js";
import { RendererModule } from "three/addons/inspector/extensions/color-grading/modules/RendererModule.js";
import { SatVibranceModule } from "three/addons/inspector/extensions/color-grading/modules/SatVibranceModule.js";
import { SaturationModule } from "three/addons/inspector/extensions/color-grading/modules/SaturationModule.js";
import { VibranceModule } from "three/addons/inspector/extensions/color-grading/modules/VibranceModule.js";
import { WhiteBalanceModule } from "three/addons/inspector/extensions/color-grading/modules/WhiteBalanceModule.js";
import TSLGraphEditor from "three/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js";
import { TSLGraphLoader } from "three/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js";
import { Program } from "three/addons/transpiler/AST.js";
import GLSLDecoder from "three/addons/transpiler/GLSLDecoder.js";
import Linker from "three/addons/transpiler/Linker.js";
import ShaderToyDecoder from "three/addons/transpiler/ShaderToyDecoder.js";
import TSLEncoder from "three/addons/transpiler/TSLEncoder.js";
import Transpiler from "three/addons/transpiler/Transpiler.js";
import { isBuiltinType } from "three/addons/transpiler/TranspilerUtils.js";
import WGSLEncoder from "three/addons/transpiler/WGSLEncoder.js";
import { Volume } from "three/addons/misc/Volume.js";
import { VolumeSlice } from "three/addons/misc/VolumeSlice.js";
import { MorphAnimMesh } from "three/addons/misc/MorphAnimMesh.js";
import { MorphBlendMesh } from "three/addons/misc/MorphBlendMesh.js";
import { TileCreasedNormalsPlugin } from "three/addons/misc/TileCreasedNormalsPlugin.js";
import {
  Finishes,
  GetWoodPreset,
  WoodGenuses,
  WoodNodeMaterial,
} from "three/addons/materials/WoodNodeMaterial.js";
import { LDrawConditionalLineMaterial } from "three/addons/materials/LDrawConditionalLineMaterial.js";
import { LDrawConditionalLineMaterial as LDrawNodeMaterial } from "three/addons/materials/LDrawConditionalLineNodeMaterial.js";
import { decompress as decompressGl } from "three/addons/utils/WebGLTextureUtils.js";
import { decompress as decompressGpu } from "three/addons/utils/WebGPUTextureUtils.js";
import { InteractionManager } from "three/addons/interaction/InteractionManager.js";
import { LightProbeGrid } from "three/addons/lighting/LightProbeGrid.js";
import { LightProbeGridWebGL } from "three/addons/lighting/LightProbeGridWebGL.js";
import {
  replaceSunLights,
  restoreSunLights,
} from "three/addons/lighting/LightProbeGridUtils.js";
import { LightProbeGridHelper } from "three/addons/helpers/LightProbeGridHelper.js";
import { LightProbeGridHelperWebGL } from "three/addons/helpers/LightProbeGridHelperWebGL.js";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js";
import { SunLight } from "three/addons/lights/SunLight.js";
import type { SunLightShadow } from "three/addons/lights/SunLightShadow.js";
import { RapierPhysics } from "three/addons/physics/RapierPhysics.js";
import { RapierHelper } from "three/addons/helpers/RapierHelper.js";
import {
  CityGenerator,
  createBuildingMaterial,
  createRoadMaterial,
} from "three/addons/generators/CityGenerator.js";
import {
  ForestGenerator,
  createForestMaterial,
} from "three/addons/generators/ForestGenerator.js";
import { TerrainGenerator } from "three/addons/generators/TerrainGenerator.js";
import {
  TreeGenerator,
  createTreeMaterial,
} from "three/addons/generators/TreeGenerator.js";
import { BenchGenerator } from "three/addons/generators/city/BenchGenerator.js";
import { CarGenerator } from "three/addons/generators/city/CarGenerator.js";
import {
  bumpNormal,
  part,
} from "three/addons/generators/city/CityGeneratorUtils.js";
import { HydrantGenerator } from "three/addons/generators/city/HydrantGenerator.js";
import {
  InstancedMeshGenerator,
  createInstances,
  updateInstances,
} from "three/addons/generators/city/InstancedMeshGenerator.js";
import { PersonGenerator } from "three/addons/generators/city/PersonGenerator.js";
import { SidewalkGenerator } from "three/addons/generators/city/SidewalkGenerator.js";
import {
  SkyscraperGenerator,
  buildingPalette,
  createSkyscraperMaterial,
  pickBuildingColor,
} from "three/addons/generators/city/SkyscraperGenerator.js";
import { StreetTreeGenerator } from "three/addons/generators/city/StreetTreeGenerator.js";
import { StreetlightGenerator } from "three/addons/generators/city/StreetlightGenerator.js";
import { TrafficlightGenerator } from "three/addons/generators/city/TrafficlightGenerator.js";
import { TrashcanGenerator } from "three/addons/generators/city/TrashcanGenerator.js";
import { float } from "three/tsl";
import { GPUComputationRenderer } from "three/addons/misc/GPUComputationRenderer.js";
import { MD2Character } from "three/addons/misc/MD2Character.js";
import { MD2CharacterComplex } from "three/addons/misc/MD2CharacterComplex.js";
import { ProgressiveLightMap } from "three/addons/misc/ProgressiveLightMap.js";
import { ProgressiveLightMap as ProgressiveLightMapGPU } from "three/addons/misc/ProgressiveLightMapGPU.js";
import {
  RollerCoasterGeometry,
  RollerCoasterLiftersGeometry,
  RollerCoasterShadowGeometry,
  SkyGeometry,
  TreesGeometry,
} from "three/addons/misc/RollerCoaster.js";
import { Sculptor } from "three/addons/misc/Sculptor.js";
import { SculptorMesh } from "three/addons/misc/SculptorMesh.js";
import { areaCenter, toolBrush } from "three/addons/misc/SculptorTools.js";
import { falloff } from "three/addons/misc/SculptorUtils.js";
import { TTFLoader } from "three/addons/loaders/TTFLoader.js";
import { GaussianSplat } from "three/addons/objects/GaussianSplat.js";
import {
  SH_C0,
  createGaussianSplatGeometry,
} from "three/addons/utils/GaussianSplatUtils.js";
import { Projector } from "three/addons/renderers/Projector.js";
import { SVGObject, SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { VRButton } from "three/addons/webxr/VRButton.js";
import { ARButton } from "three/addons/webxr/ARButton.js";
import { XRButton } from "three/addons/webxr/XRButton.js";
import { createText } from "three/addons/webxr/Text2D.js";
import { CSMShader } from "three/addons/csm/CSMShader.js";
import {
  ToonShader1,
  ToonShader2,
  ToonShaderDotted,
  ToonShaderHatching,
} from "three/addons/shaders/ToonShader.js";
import { SubsurfaceScatteringShader } from "three/addons/shaders/SubsurfaceScatteringShader.js";
import { VolumeRenderShader1 } from "three/addons/shaders/VolumeShader.js";
import { WaterRefractionShader } from "three/addons/shaders/WaterRefractionShader.js";
import {
  BokehDepthShader,
  BokehShader as BokehShader2,
} from "three/addons/shaders/BokehShader2.js";
import {
  BlurShaderUtils,
  DepthLimitedBlurShader,
} from "three/addons/shaders/DepthLimitedBlurShader.js";
import {
  GTAOBlendShader,
  GTAODepthShader,
  GTAOShader,
  generateMagicSquareNoise,
} from "three/addons/shaders/GTAOShader.js";
import {
  PoissonDenoiseShader,
  generatePdSamplePointInitializer,
} from "three/addons/shaders/PoissonDenoiseShader.js";
import {
  SMAABlendShader,
  SMAAEdgesShader,
  SMAAWeightsShader,
} from "three/addons/shaders/SMAAShader.js";
import {
  SSAOBlurShader,
  SSAODepthShader,
  SSAOShader,
} from "three/addons/shaders/SSAOShader.js";
import {
  SSRBlurShader,
  SSRDepthShader,
  SSRShader,
} from "three/addons/shaders/SSRShader.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { ACESFilmicToneMappingShader } from "three/addons/shaders/ACESFilmicToneMappingShader.js";
import { BasicShader } from "three/addons/shaders/BasicShader.js";
import { BleachBypassShader } from "three/addons/shaders/BleachBypassShader.js";
import { BlendShader } from "three/addons/shaders/BlendShader.js";
import { BrightnessContrastShader } from "three/addons/shaders/BrightnessContrastShader.js";
import { ColorCorrectionShader } from "three/addons/shaders/ColorCorrectionShader.js";
import { ColorifyShader } from "three/addons/shaders/ColorifyShader.js";
import { ConvolutionShader } from "three/addons/shaders/ConvolutionShader.js";
import { CopyShader } from "three/addons/shaders/CopyShader.js";
import { DOFMipMapShader } from "three/addons/shaders/DOFMipMapShader.js";
import { ExposureShader } from "three/addons/shaders/ExposureShader.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { FocusShader } from "three/addons/shaders/FocusShader.js";
import { FreiChenShader } from "three/addons/shaders/FreiChenShader.js";
import { GammaCorrectionShader } from "three/addons/shaders/GammaCorrectionShader.js";
import { HorizontalBlurShader } from "three/addons/shaders/HorizontalBlurShader.js";
import { HorizontalTiltShiftShader } from "three/addons/shaders/HorizontalTiltShiftShader.js";
import { HueSaturationShader } from "three/addons/shaders/HueSaturationShader.js";
import { KaleidoShader } from "three/addons/shaders/KaleidoShader.js";
import { LuminosityHighPassShader } from "three/addons/shaders/LuminosityHighPassShader.js";
import { LuminosityShader } from "three/addons/shaders/LuminosityShader.js";
import { MirrorShader } from "three/addons/shaders/MirrorShader.js";
import { NormalMapShader } from "three/addons/shaders/NormalMapShader.js";
import { OutputShader } from "three/addons/shaders/OutputShader.js";
import { RGBShiftShader } from "three/addons/shaders/RGBShiftShader.js";
import { SepiaShader } from "three/addons/shaders/SepiaShader.js";
import { SobelOperatorShader } from "three/addons/shaders/SobelOperatorShader.js";
import { TechnicolorShader } from "three/addons/shaders/TechnicolorShader.js";
import { TriangleBlurShader } from "three/addons/shaders/TriangleBlurShader.js";
import { UnpackDepthRGBAShader } from "three/addons/shaders/UnpackDepthRGBAShader.js";
import { VerticalBlurShader } from "three/addons/shaders/VerticalBlurShader.js";
import { VerticalTiltShiftShader } from "three/addons/shaders/VerticalTiltShiftShader.js";
import { VignetteShader } from "three/addons/shaders/VignetteShader.js";
import { AfterimageShader } from "three/addons/shaders/AfterimageShader.js";
import { BokehShader } from "three/addons/shaders/BokehShader.js";
import { DigitalGlitch } from "three/addons/shaders/DigitalGlitch.js";
import { DotScreenShader } from "three/addons/shaders/DotScreenShader.js";
import { FilmShader } from "three/addons/shaders/FilmShader.js";
import { HalftoneShader } from "three/addons/shaders/HalftoneShader.js";
import { SAOShader } from "three/addons/shaders/SAOShader.js";
import { VelocityShader } from "three/addons/shaders/VelocityShader.js";
import { AmmoPhysics } from "three/addons/physics/AmmoPhysics.js";
import { JoltPhysics } from "three/addons/physics/JoltPhysics.js";
import { Flow } from "three/addons/modifiers/CurveModifierGPU.js";
import {
  Flow as MeshFlow,
  InstancedFlow,
} from "three/addons/modifiers/CurveModifier.js";
import initJank from "three/addons/offscreen/jank.js";
import "three/addons/offscreen/offscreen.js";
import initOffscreenScene from "three/addons/offscreen/scene.js";

export function verifyLoaderSubmodules() {
  return {
    IFFParser,
    LWO2Parser,
    LWO3Parser,
    USDAParser,
    USDCParser,
    SpecType,
    USDComposer,
    ColladaParser,
    ColladaComposer,
    getElementsByTagName,
    parseFloats,
    parseId,
    parseInts,
    parseStrings,
  };
}

export function verifyInspectorExtensions() {
  return {
    ColorGrading,
    ColorWheel,
    CurveEditor,
    LUT3DStyle,
    LUT_PRESETS,
    applyColorTransform,
    createDefaultParams,
    evaluateSpline,
    exportCubeFormat,
    exportLUTCanvas,
    generate3DLUTData,
    hsvToRgb,
    parseCubeFormat,
    rgbToHsv,
    sample3DLUT,
    BrightnessModule,
    ColorWheelModule,
    ContrastModule,
    CurvesModule,
    ExposureHueModule,
    ExposureModule,
    HueModule,
    ImportedCubeModule,
    Module,
    OutputModule,
    RendererModule,
    SatVibranceModule,
    SaturationModule,
    VibranceModule,
    WhiteBalanceModule,
    TSLGraphEditor,
    TSLGraphLoader,
  };
}
import { CountingSort } from "three/addons/gpgpu/CountingSort.js";
import { computeHaltonOffsets } from "three/addons/tsl/utils/TAAUtils.js";
import { OculusHandModel } from "three/addons/webxr/OculusHandModel.js";
import { OculusHandPointerModel } from "three/addons/webxr/OculusHandPointerModel.js";
import { setupWebGLXRFallback } from "three/addons/webxr/WebGLXRFallback.js";
import { XRControllerModelFactory } from "three/addons/webxr/XRControllerModelFactory.js";
import { XREstimatedLight } from "three/addons/webxr/XREstimatedLight.js";
import { XRHandMeshModel } from "three/addons/webxr/XRHandMeshModel.js";
import { XRHandModelFactory } from "three/addons/webxr/XRHandModelFactory.js";
import { XRHandPrimitiveModel } from "three/addons/webxr/XRHandPrimitiveModel.js";
import { XRPlanes } from "three/addons/webxr/XRPlanes.js";
import { GLTFGaussianSplatLoaderExtension } from "three/addons/loaders/GLTFGaussianSplatLoaderExtension.js";

export function verifyExtraAddons(scene: Scene, camera: PerspectiveCamera) {
  const flakes = new FlakesTexture(32, 32);
  const frustum = new CSMFrustum({ webGL: true });
  const csm = new CSM({ parent: scene, camera, cascades: 2 });
  const helper = new CSMHelper(csm);
  const breaker = new ConvexObjectBreaker();
  return {
    flakes,
    frustum,
    csm,
    helper,
    breaker,
    LightProbeGenerator,
    compressNormals,
    compressPositions,
    compressUvs,
    MAX_LODS,
    MESHLET_SIZE,
    createMeshlets,
    ready,
    UVsDebug,
  };
}

export async function loadSound(listener: AudioListener, url: string) {
  const buffer: AudioBuffer = await new AudioLoader().loadAsync(url);
  return new Audio(listener).setBuffer(buffer);
}

export function drawPanel() {
  const curve = new LineCurve(new Vector2(), new Vector2(2, 2));
  const section = new CurvePath<Vector2>().add(curve);
  const outline = new Shape()
    .moveTo(0, 0)
    .lineTo(4, 0)
    .lineTo(4, 4)
    .lineTo(0, 4)
    .closePath();
  outline.holes.push(new Path().absarc(2, 2, 1, 0, Math.PI * 2));
  const geometry = new ShapeGeometry(outline);
  const bytes: Uint8ClampedArray = new Uint8ClampedBufferAttribute([1, 2], 2)
    .array;
  const words: Uint16Array = new Float16BufferAttribute(
    [DataUtils.toHalfFloat(0.5)],
    1,
  ).array;
  const offsets = new InstancedBufferAttribute(
    new Float32Array([1]),
    1,
    false,
    3,
  );
  return { geometry, bytes, words, offsets, midpoint: section.getPoint(0.5) };
}

export async function editModel(canvas: HTMLCanvasElement, url: string) {
  const manager = new LoadingManager();
  manager.setURLModifier(
    (resource) => new URL(resource, document.baseURI).href,
  );
  const bytes = await new FileLoader(manager)
    .setResponseType("arraybuffer")
    .loadAsync(url);
  if (!(bytes instanceof ArrayBuffer)) throw new TypeError("Expected GLB data");
  const model = await new GLTFLoader(manager).parseAsync(bytes, "");
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  const controls = new MapControls(camera, canvas);
  const transform = new TransformControls(camera, canvas);
  const scene = new Scene();
  scene.add(model.scene, transform.getHelper());
  transform.attach(model.scene);
  transform.setMode("translate");
  transform.setTranslationSnap(0.25);
  return {
    scene,
    save: () =>
      new GLTFExporter().parseAsync(model.scene, {
        binary: true,
        animations: model.animations,
      }),
    dispose() {
      transform.detach();
      transform.dispose();
      controls.dispose();
    },
  };
}

import { MeshBasicNodeMaterial } from "three/webgpu";

import {
  GLBufferAttribute,
  InstancedBufferGeometry,
  type BufferGeometry,
} from "three";
import { attribute, positionLocal } from "three/tsl";

import {
  computeMorphedAttributes,
  interleaveAttributes,
  mergeGeometries,
  remapAttribute,
  toCreasedNormals,
} from "three/addons/utils/BufferGeometryUtils.js";

import { TrackballControls } from "three/addons/controls/TrackballControls.js";
import { ArcballControls } from "three/addons/controls/ArcballControls.js";
import { DragControls } from "three/addons/controls/DragControls.js";

export function cameraTools(
  camera: PerspectiveCamera,
  scene: Scene,
  canvas: HTMLCanvasElement,
) {
  const trackball = new TrackballControls(camera, canvas);
  trackball.keys = ["KeyW", "KeyS", "KeyP"];
  trackball.handleResize();
  trackball.dispose();
  const ball = new ArcballControls(camera, canvas, scene);
  ball.setMouseAction("PAN", 0, "CTRL");
  ball.dispose();
  const drag = new DragControls(scene.children, camera, canvas);
  drag.addEventListener("dragend", (event) => event.object.updateMatrixWorld());
  return drag;
}

export function prepareGeometry(mesh: Mesh, second: BufferGeometry) {
  const snapshot = computeMorphedAttributes(mesh);
  const position = remapAttribute(snapshot.morphedPositionAttribute, [2, 1, 0]);
  const streams = interleaveAttributes([position]);
  const merged = mergeGeometries([mesh.geometry, second], true);
  return { streams, normals: merged && toCreasedNormals(merged) };
}

export function attachExternalPaint(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  buffer: WebGLBuffer,
) {
  const gl = renderer.getContext();
  if (!gl) throw Error("WebGL2 is unavailable.");
  const count = geometry.getAttribute("position").count;
  const paint = new GLBufferAttribute(
    buffer,
    gl.UNSIGNED_BYTE,
    3,
    1,
    count,
    true,
  );
  paint
    .setBuffer(buffer)
    .setType(gl.UNSIGNED_BYTE, 1)
    .setItemSize(3)
    .setCount(count);
  paint.needsUpdate = true;
  geometry.setAttribute("paint", paint);
  const field = geometry.getAttribute("paint");
  if (field instanceof GLBufferAttribute)
    gl.bindBuffer(gl.ARRAY_BUFFER, field.buffer);
  return new Mesh(
    geometry,
    new MeshBasicNodeMaterial({ colorNode: attribute("paint", "vec3") }),
  );
}

export function customInstances(base: BufferGeometry) {
  const geometry = new InstancedBufferGeometry().copy(base);
  geometry.setAttribute(
    "shift",
    new InstancedBufferAttribute(new Float32Array(12), 3),
  );
  geometry.instanceCount = 3;
  const material = new MeshBasicNodeMaterial({
    positionNode: positionLocal.add(attribute("shift", "vec3")),
  });
  return new Mesh(geometry.clone(), material);
}

import { BatchedMesh, Matrix3, Matrix4, Color, MeshBasicMaterial } from "three";

export function interpolateVertexColors(colors: BufferAttribute) {
  const color = new Color()
    .fromBufferAttribute(colors, 0)
    .applyMatrix3(new Matrix3());
  const mid = new Color(Color.NAMES.red)
    .lerpHSL(color, 0.5)
    .offsetHSL(0.2, 0, 0);
  const { h, s, l } = mid.getHSL({ h: 0, s: 0, l: 0 });
  const rgb: Float32Array = mid.setHSL(h, s, l).toArray(new Float32Array(3));
  // @ts-expect-error Native colors expose read-only channel storage.
  mid.toArray(color.native);
  const values: number[] = [...color.add(mid).multiplyScalar(0.5)];
  return { rgb, values };
}

export function batchTriangles(geometry: BufferGeometry) {
  const batch = new BatchedMesh(10, 128, 256, new MeshBasicMaterial());
  const shape = batch.addGeometry(geometry);
  const id = batch.addInstance(shape);
  batch.setMatrixAt(id, new Matrix4()).setColorAt(id, new Color(0xff1100));
  const count: number = batch.getGeometryRangeAt(shape).count;
  const color: Color = batch.getColorAt(id, new Color());
  return { batch, count, color };
}

export function readWavefront(obj: string, mtl: string) {
  const library = new MTLLoader().parse(mtl, "models/");
  try {
    const group = new OBJLoader().setMaterials(library).parse(obj);
    const scene = new Scene();
    scene.add(group);
    return { scene, libraries: group.materialLibraries };
  } finally {
    library.dispose();
  }
}

import {
  DepthTexture,
  CubeDepthTexture,
  WebGLRenderTarget,
  WebGLCubeRenderTarget,
} from "three";
export function depthSamplers(size: number) {
  const depth = new DepthTexture(size, size);
  const cubeDepth = new CubeDepthTexture(size);
  const cube = new WebGLCubeRenderTarget(size, { depthTexture: cubeDepth });
  const target = new WebGLRenderTarget(size, size);
  target.depthTexture = depth;
  const single: number = depth.image.width;
  const face: number = cubeDepth.image[0].height;
  return {
    target,
    cube,
    single,
    face,
    depth: depth.clone(),
    cubeDepth: cubeDepth.clone(),
  };
}

import {
  AnimationClip,
  BooleanKeyframeTrack,
  ColorKeyframeTrack,
  StringKeyframeTrack,
  type KeyframeTrack,
} from "three";

export function propertyClip() {
  const name = new StringKeyframeTrack(".name", [0, 1], ["start", "end"]);
  const visible = new BooleanKeyframeTrack(".visible", [0, 1], [true, false]);
  const tint = new ColorKeyframeTrack(
    ".material.color",
    [0, 1],
    [1, 0, 0, 0, 1, 0],
  );
  const flags: boolean[] = visible.createInterpolant().evaluate(0);
  const labels: string[] = name.createInterpolant().evaluate(1);
  const buffer: Float32Array = tint.values;
  const tracks: KeyframeTrack[] = [name, visible, tint];
  return {
    clip: new AnimationClip("message", 2, tracks),
    flags,
    labels,
    buffer,
  };
}
import {
  Fn,
  If,
  Switch,
  Stack,
  overloadingFn,
  oscSquare,
  uniform,
  vec3,
} from "three/tsl";

/** Exercise narrowing of complete return chains and statement callbacks. */
export function conditionalSurface() {
  const phase = uniform(0.25);
  const choose = Fn(([key]) => {
    const tint = vec3(0).toVar();
    If(key.lessThan(0.25), () => {
      tint.assign(vec3(1, 0, 0));
    })
      .ElseIf(key.lessThan(0.5), () => {
        tint.assign(vec3(0, 1, 0));
      })
      .Else(() => {
        tint.assign(vec3(0, 0, 1));
      });
    const saved = Stack(tint);
    const scale = Switch(key)
      .Case(0, phase, () => 1)
      .Case(0.75, () => phase)
      .Default(() => 0.5);
    return If(key.greaterThan(0), () => saved.mul(scale)).Else(() => vec3(1));
  });
  return new MeshBasicNodeMaterial({ colorNode: choose(phase) });
}

/** Compile scalar and vector Fn signatures using only the public TSL imports. */
export function functionSurface() {
  const phase = uniform(0.25);
  const offset = Fn(({ x, y = phase }) => x.add(y), {
    x: "float",
    y: "float",
    return: "float",
  });
  const intensity = Fn(([value]) => offset({ x: value }, 9)).setLayout({
    name: "intensity",
    type: "float",
    inputs: [{ name: "value", type: "float" }],
  });
  const tint = Fn(({ rgb }) => rgb.mul(phase), { rgb: "vec3", return: "vec3" });
  const shade = overloadingFn([intensity, tint]);
  return new MeshBasicNodeMaterial({
    colorNode: shade(vec3(0.2, 0.5, 1)).mul(shade(0.5)),
  });
}

export function animatedSurface() {
  const phase = uniform(0.25);
  const on = oscSquare(phase);
  const material = new MeshBasicNodeMaterial({
    colorNode: vec3(on.oneMinus(), on, 0),
  });
  return {
    material,
    update(next: number) {
      phase.value = next;
    },
  };
}

import {
  NodeMaterial,
  MeshNormalNodeMaterial,
  MeshMatcapNodeMaterial,
  MeshLambertNodeMaterial,
  MeshToonNodeMaterial,
  MeshPhongNodeMaterial,
  MeshStandardNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshSSSNodeMaterial,
} from "three/webgpu";

export function nodeSurfaces() {
  const factor = uniform(0.5);
  const normalNode = vec3(0, 0, 1);
  const standard = new MeshStandardNodeMaterial({
    positionNode: positionLocal,
    metalnessNode: factor,
    roughness: 0.4,
  });
  const coat = new MeshPhysicalNodeMaterial({
    clearcoatNode: factor,
    iorNode: uniform(1.5),
    specularColor: 0xffffff,
  });
  const copy: MeshPhysicalNodeMaterial = coat.clone();
  copy.clearcoatRoughnessNode = factor;
  const surfaces: NodeMaterial[] = [
    new NodeMaterial({ fragmentNode: vec3(1, 0, 0) }),
    new MeshNormalNodeMaterial({ normalNode }),
    new MeshMatcapNodeMaterial({ normalNode }),
    new MeshLambertNodeMaterial({ emissiveNode: vec3(0.05) }),
    new MeshPhongNodeMaterial({ shininessNode: factor }),
    new MeshToonNodeMaterial({ colorNode: vec3(1, 0, 1) }),
    new MeshSSSNodeMaterial({
      thicknessColorNode: vec3(0.2),
      thicknessScaleNode: factor,
    }),
    standard,
    coat,
    copy,
  ];
  return surfaces;
}

import {
  Line,
  LineSegments,
  Points,
  Sprite,
  LineBasicNodeMaterial,
  LineDashedNodeMaterial,
  PointsNodeMaterial,
  SpriteNodeMaterial,
  ShadowNodeMaterial,
} from "three/webgpu";

export function primitiveNodes(geometry: BufferGeometry) {
  const phase = uniform(0);
  const stroke = new LineBasicNodeMaterial({ colorNode: vec3(1, 0.2, 0) });
  const pattern = new LineDashedNodeMaterial({
    dashOffsetNode: phase,
    dashSize: 0.2,
  });
  const points = new Points(
    geometry,
    new PointsNodeMaterial({
      sizeNode: attribute("diameter", "float"),
      positionNode: positionLocal,
    }),
  );
  points.material.rotationNode = phase;
  const sprite = new Sprite(
    new SpriteNodeMaterial({ scaleNode: uniform(0.5) }),
  );
  sprite.material.rotationNode = phase;
  const shadow: NodeMaterial = new ShadowNodeMaterial({ opacityNode: phase });
  return [
    new Line(geometry, stroke),
    new LineSegments(geometry, pattern).computeLineDistances(),
    points,
    sprite,
    shadow,
  ];
}

import { Box3, Quaternion, Ray, Sphere, Triangle, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { Octree } from "three/addons/math/Octree.js";

import { VertexNormalsHelper } from "three/addons/helpers/VertexNormalsHelper.js";
import { VertexTangentsHelper } from "three/addons/helpers/VertexTangentsHelper.js";
import { OctreeHelper } from "three/addons/helpers/OctreeHelper.js";

export function inspectGeometry(mesh: Mesh, tree: Octree) {
  const guides = [
    new VertexNormalsHelper(mesh, 2, 0xff0000),
    new VertexTangentsHelper(mesh),
    new OctreeHelper(tree),
  ];
  for (const guide of guides) guide.update();
  return guides;
}

import { BoxLineGeometry } from "three/addons/geometries/BoxLineGeometry.js";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import {
  DecalGeometry,
  DecalVertex,
} from "three/addons/geometries/DecalGeometry.js";
import { LoftGeometry } from "three/addons/geometries/LoftGeometry.js";
import { ParametricFunctions } from "three/addons/geometries/ParametricFunctions.js";
import { ParametricGeometry } from "three/addons/geometries/ParametricGeometry.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { TeapotGeometry } from "three/addons/geometries/TeapotGeometry.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { FontLoader, type Font } from "three/addons/loaders/FontLoader.js";

import { AnimationClipCreator } from "three/addons/animation/AnimationClipCreator.js";
import {
  CCDIKSolver,
  type CCDIKHelper,
  type IK,
} from "three/addons/animation/CCDIKSolver.js";
import type { SkinnedMesh } from "three";

export function reach(mesh: SkinnedMesh, scene: Scene) {
  const controls: IK = {
    target: 3,
    effector: 2,
    iteration: 8,
    links: [
      { index: 1, limitation: new Vector3(0, 0, 1) },
      {
        index: 0,
        rotationMin: new Vector3(-1, -1, -1),
        rotationMax: new Vector3(1, 1, 1),
      },
    ],
  };
  const solver = new CCDIKSolver(mesh, [controls]);
  const helper: CCDIKHelper = solver.createHelper(0.1);
  scene.add(helper);
  const clips: AnimationClip[] = [
    AnimationClipCreator.CreateRotationAnimation(3, "y"),
    AnimationClipCreator.CreateScaleAxisAnimation(2, "z"),
    AnimationClipCreator.CreateVisibilityAnimation(1),
    AnimationClipCreator.CreateShakeAnimation(1, new Vector3(1, 0, 0)),
    AnimationClipCreator.CreatePulsationAnimation(1, 0.1),
    AnimationClipCreator.CreateMaterialColorAnimation(2, [
      new Color(0xffffff),
      new Color(0),
    ]),
  ];
  solver.updateOne(controls, 0.5).update();
  helper.updateMatrixWorld(true);
  scene.remove(helper);
  helper.dispose();
  return clips;
}

import { AnimationMixer, type BufferAttribute, type Skeleton } from "three";
import { BVHLoader, type BVH } from "three/addons/loaders/BVHLoader.js";
import { MD2Loader } from "three/addons/loaders/MD2Loader.js";
import {
  VOXLoader,
  VOXMesh,
  VOXData3DTexture,
  buildMesh,
  buildData3DTexture,
  type Chunk,
} from "three/addons/loaders/VOXLoader.js";

/** Compile both binary model formats and the standalone voxel helpers against exact aliases. */
export function readModelClips(md2: ArrayBuffer, vox: ArrayBuffer) {
  const actor = new MD2Loader().parse(md2);
  const result = new VOXLoader().parse(vox);
  const chunk: Chunk = result.chunks[0];
  const part: VOXMesh = buildMesh(chunk);
  const volume: VOXData3DTexture = buildData3DTexture(chunk);
  return { clips: actor.animations, result, part, volume };
}
import { MDDLoader, type MDD } from "three/addons/loaders/MDDLoader.js";
import { PDBLoader, type PDB } from "three/addons/loaders/PDBLoader.js";
import { VTKLoader } from "three/addons/loaders/VTKLoader.js";

export async function readCapture(
  manager: LoadingManager,
  text: string,
  bytes: ArrayBuffer,
) {
  const bvh = new BVHLoader(manager);
  bvh.animateBonePositions = false;
  const rig: BVH = bvh.parse(text);
  const skeleton: Skeleton = rig.skeleton;
  const mixer = new AnimationMixer(skeleton.bones[0]);
  mixer.clipAction(rig.clip).play();
  const cache: MDD = await new MDDLoader(manager).loadAsync("cache.mdd");
  const target: BufferAttribute = cache.morphTargets[0];
  const clip: AnimationClip = cache.clip;
  const model: PDB = await new PDBLoader(manager).loadAsync("sample.pdb");
  const [x, y, z, rgb, symbol] = model.json.atoms[0];
  const grid: BufferGeometry = new VTKLoader(manager).parse(bytes);
  return { mixer, target, clip, model, grid, x, y, z, rgb, symbol };
}

export function transformGeometry(
  geometry: BufferGeometry,
  direction: Vector3,
) {
  const transformed: BufferGeometry = geometry
    .applyMatrix4(new Matrix4())
    .applyQuaternion(new Quaternion())
    .translate(3, 2, 1)
    .scale(1, 2, 1)
    .rotateX(0.5)
    .rotateY(1)
    .rotateZ(-0.5)
    .lookAt(direction)
    .center();
  transformed.computeBoundingBox();
  transformed.computeBoundingSphere();
  transformed.computeTangents();
  const bounds = transformed.boundingBox?.getCenter(new Vector3());
  const vertex: DecalVertex = new DecalVertex(new Vector3(), direction).clone();
  return { bounds, vertex };
}

export async function geometryAddons(sections: Vector3[][], url: string) {
  const box = new RoundedBoxGeometry(1, 2, 3, 4, 0.125);
  const radius: number = box.parameters.radius;
  const source = new Mesh(box, new MeshStandardMaterial());
  const projection = new DecalGeometry(
    source,
    new Vector3(),
    new Euler(),
    new Vector3(1, 1, 1),
  );
  const font: Font = await new FontLoader().loadAsync(url);
  const shape: Shape[] = font.generateShapes("A", 1);
  const label = new TextGeometry("A", {
    font,
    depth: radius,
    size: 0.75,
    curveSegments: 12,
  });
  const parametric = new ParametricGeometry(
    (u, v, out) => {
      out.set(u, v, u * v).applyEuler(new Euler());
    },
    8,
    4,
  );
  const geometries: BufferGeometry[] = [
    projection,
    box.clone(),
    label,
    new BoxLineGeometry(1, 2, 3),
    parametric,
    new ParametricGeometry(ParametricFunctions.klein, 8, 10),
    new ConvexGeometry(sections.flat()),
    new LoftGeometry(sections, { closed: true, capEnd: true }),
    new TeapotGeometry(3, 4, true, true, false, false, false),
  ];
  return { shape, geometries };
}

export function queryScene(
  scene: Scene,
  ray: Ray,
  capsule: Parameters<Octree["capsuleIntersect"]>[0],
) {
  const hull = new ConvexHull().setFromObject(scene);
  const face = hull.faces[0].getEdge(-1).twin.face;
  const entry = hull.intersectRay(ray, new Vector3());
  const tree = new Octree().fromGraphNode(scene);
  const candidates: Triangle[] = [];
  tree.getRayTriangles(ray, candidates);
  const hit = tree.rayIntersect(ray);
  const point = hit && hit.position;
  if (point && entry) point.distanceTo(entry);
  return {
    face,
    entry,
    candidates,
    point,
    box: tree.boxIntersect(new Box3()),
    sphere: tree.sphereIntersect(new Sphere()),
    capsule: tree.capsuleIntersect(capsule),
  };
}

export function navigate(
  camera: PerspectiveCamera,
  viewport: HTMLCanvasElement,
  elapsed: number,
) {
  const free = new FlyControls(camera, viewport);
  free.dragToLook = true;
  free.update(elapsed);
  free.dispose();
  const walk = new FirstPersonControls(camera);
  walk.connect(viewport);
  walk.handleResize();
  walk.lookAt(0, 0, -1).lookAt(camera.position.clone().set(0, 1, -2));
  walk.update(elapsed);
  walk.dispose();
  const lock = new PointerLockControls(camera, viewport);
  lock.addEventListener("change", () =>
    lock.getDirection(camera.position.clone()),
  );
  return lock;
}

import {
  DirectionalLight,
  LightShadow,
  PointLight,
  SpotLight,
  type OrthographicCamera,
  Vector4,
} from "three";
import { LightShadow as WebGPUShadow } from "three/webgpu";

export function configureShadows(
  sun: DirectionalLight,
  point: PointLight,
  spot: SpotLight,
) {
  const shadow: LightShadow<OrthographicCamera> = sun.shadow;
  shadow.camera.left = -10;
  shadow.updateMatrices(sun);
  const cube = point.shadow;
  cube.mapSize.set(256, 256);
  cube.updateMatrices(point, 2);
  const tile: Vector4 = cube.getViewport(2);
  const camera: PerspectiveCamera = cube.getCamera(2);
  const copy: WebGPUShadow<PerspectiveCamera> = spot.shadow.clone();
  copy.needsUpdate = true;
  const lens = new LightShadow(new PerspectiveCamera());
  lens.copy(copy).updateMatrices(spot);
  return { tile, camera, fov: lens.camera.fov, bounds: shadow.getFrustum() };
}

import {
  Mesh,
  PlaneGeometry,
  ShadowMaterial,
  type ShadowMaterialParameters,
} from "three";
import type { ShadowMaterial as WebGPUShadowMaterial } from "three/webgpu";

export function createShadowReceiver(options: ShadowMaterialParameters) {
  const material = new ShadowMaterial({ opacity: 0.35, ...options });
  material.color.setHex(0x223344);
  const copy: WebGPUShadowMaterial = material.clone();
  const receiver = new Mesh(new PlaneGeometry(), copy);
  receiver.receiveShadow = true;
  material.dispose();
  return receiver;
}

import {
  PMREMGenerator,
  type CubeTexture,
  type PMREMTarget,
  type Texture,
  type WebGLRenderer,
} from "three";
import {
  PMREMGenerator as GPUGenerator,
  type WebGPURenderer,
} from "three/webgpu";
import { PMREMGenerator as TSLGenerator } from "three/tsl";

export function canvasRegion(
  gl: WebGLRenderer,
  gpu: WebGPURenderer,
  rect: Vector4,
) {
  const logical = [gl, gpu].map((renderer) => {
    renderer.setDrawingBufferSize(800, 600, 2);
    renderer.setViewport(rect);
    renderer.setScissor(20, 15, 500, 300);
    renderer.setScissorTest(true);
    const clipped: boolean = renderer.getScissorTest();
    const canvas: Vector4 = renderer.getViewport(new Vector4());
    return { clipped, canvas, clip: renderer.getScissor(new Vector4()) };
  });
  const physical: Vector4 = gl.getCurrentViewport(new Vector4());
  return { logical, physical };
}

export async function environmentLighting(
  gl: WebGLRenderer,
  gpu: WebGPURenderer,
  scene: Scene,
  source: Texture,
  cube: CubeTexture,
) {
  const prefilter = new PMREMGenerator(gl);
  const target: PMREMTarget = prefilter.fromEquirectangular(source);
  scene.environment = target.texture;
  prefilter.fromCubemap(cube, target);
  prefilter.dispose();
  const generator: TSLGenerator = new GPUGenerator(gpu);
  await generator.fromCubemapAsync(cube, target);
  generator.dispose();
  return target;
}

import { Euler, MeshStandardMaterial, MeshPhysicalMaterial } from "three";

export function surfaceEnvironments(target: PMREMTarget, cube: CubeTexture) {
  const metal = new MeshStandardMaterial({
    envMap: target.texture,
    envMapRotation: new Euler(0, 1, 0),
    envMapIntensity: 0.5,
  });
  const glass = new MeshPhysicalMaterial({ envMap: cube });
  glass.envMapRotation.copy(metal.envMapRotation);
  metal.envMap = null;
  glass.envMapIntensity = 0.25;
  return { metal, glass };
}

export async function survey(
  manager: LoadingManager,
  data: ArrayBuffer,
  url: string,
) {
  const pcd = new PCDLoader(manager);
  pcd.littleEndian = true;
  const points = pcd.parse(data);
  points.material.size = 0.2;
  points.geometry.computeBoundingSphere();
  const gcode = new GCodeLoader(manager);
  gcode.splitLayer = true;
  const group = await gcode.loadAsync(url);
  return { points, group };
}

const volume = new Data3DTexture(new Uint8Array(8), 1, 1, 2);
const slices = new DataArrayTexture(volume.image.data, 1, 1, volume.depth);
slices.addLayerUpdate(1);
slices.needsUpdate = true;
slices.clearLayerUpdates();
slices.dispose();
volume.dispose();

import {
  RenderTarget3D,
  WebGLArrayRenderTarget,
  WebGL3DRenderTarget,
} from "three";
import { texture, texture3D, texture3DLoad, textureSize, uv } from "three/tsl";

import {
  lightTargetDirection,
  rangeFogFactor,
  textureBicubicLevel,
  triplanarTexture,
  mx_smoothstep,
  mix,
} from "three/tsl";

export function surfaceHelpers(sun: DirectionalLight, image: Texture) {
  const light = lightTargetDirection(sun);
  const direct = triplanarTexture(image, 1).rgb.mul(mx_smoothstep(light.y));
  const haze = textureBicubicLevel(texture(image, uv()), 0).rgb;
  return new MeshBasicNodeMaterial({
    colorNode: mix(direct, haze, rangeFogFactor(2, 20)),
  });
}

export function layeredColorTargets(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
) {
  const target = new RenderTarget3D(8, 4, 4);
  const other = new WebGL3DRenderTarget();
  other.setSize(8, 4, 4);
  const array = new WebGLArrayRenderTarget(8, 4, 4, { generateMipmaps: true });
  for (const attachment of [target, other, array]) {
    renderer.setRenderTarget(attachment, 2);
    renderer.render(scene, camera);
  }
  renderer.setRenderTarget(null);
  const layer = texture(array.texture, uv()).depth(2).level(0);
  const colorNode = texture3D(target.texture, vec3(uv(), 0.625))
    .add(layer)
    .add(texture3DLoad(other.texture, vec3(0, 0, 2)));
  const material = new MeshBasicNodeMaterial({ colorNode });
  return { target, other, array, material, size: textureSize(layer) };
}

import { NURBSCurve } from "three/addons/curves/NURBSCurve.js";
import { NURBSSurface } from "three/addons/curves/NURBSSurface.js";
import { NURBSVolume } from "three/addons/curves/NURBSVolume.js";
import * as NURBSUtils from "three/addons/curves/NURBSUtils.js";
export function nurbsExample() {
  const knots = [0, 1],
    point = { x: 1, y: 2, z: 3 };
  const curve = new NURBSCurve(0, knots, [point]);
  const surface = new NURBSSurface(0, 0, knots, knots, [[point]]);
  const volume = new NURBSVolume(0, 0, 0, knots, knots, knots, [[[point]]]);
  const target = curve.getPoint(0);
  surface.getPoint(0.25, 0.75, target);
  volume.getPoint(0, 0, 0, target);
  return NURBSUtils.calcBSplinePoint(
    curve.degree,
    curve.knots,
    curve.controlPoints,
    1,
  );
}

import { Capsule } from "three/addons/math/Capsule.js";
import { OBB } from "three/addons/math/OBB.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { Lut } from "three/addons/math/Lut.js";
import { ColorConverter } from "three/addons/math/ColorConverter.js";
import {
  DisplayP3ColorSpace,
  DisplayP3ColorSpaceImpl,
} from "three/addons/math/ColorSpaces.js";
import * as AddonMath from "three";

export function sampleMeshColors(mesh: AddonMath.Mesh) {
  const capsule = new Capsule();
  const palette = new Lut("cooltowarm", 64);
  const canvas: HTMLCanvasElement = palette.createCanvas();
  const c = palette.getColor(0.5);
  AddonMath.ColorManagement.define({
    [DisplayP3ColorSpace]: DisplayP3ColorSpaceImpl,
  });
  const hsv = ColorConverter.getHSV(c, { h: 0, s: 0, v: 0 });
  new MeshSurfaceSampler(mesh).build().sample(capsule.start, null, c);
  return {
    canvas,
    capsule,
    hsv,
    inside: new OBB().containsPoint(capsule.start),
  };
}

import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { HDRCubeTextureLoader } from "three/addons/loaders/HDRCubeTextureLoader.js";
import { TIFFLoader } from "three/addons/loaders/TIFFLoader.js";
import { TGALoader } from "three/addons/loaders/TGALoader.js";
import {
  EXRExporter,
  ZIP_COMPRESSION,
} from "three/addons/exporters/EXRExporter.js";
import { KTX2Exporter } from "three/addons/exporters/KTX2Exporter.js";

export async function inspectImages(
  bytes: ArrayBuffer,
  url: string,
  faces: string[],
) {
  const opened = await new EXRLoader().setPart(0).loadAsync(url);
  return {
    cube: await new HDRCubeTextureLoader().loadAsync(faces),
    hdr: new HDRLoader().parse(bytes).data,
    rgbe: new RGBELoader().parse(bytes).data,
    tiff: (await new TIFFLoader().parse(bytes)).width,
    tga: (await new TGALoader().parse(bytes)).height,
    exr: await new EXRExporter().parse(opened, {
      compression: ZIP_COMPRESSION,
    }),
    ktx: await new KTX2Exporter().parse(opened),
  };
}

import { AfterimagePass } from "three/addons/postprocessing/AfterimagePass.js";
import { ClearPass } from "three/addons/postprocessing/ClearPass.js";
import { SavePass } from "three/addons/postprocessing/SavePass.js";
import { TexturePass } from "three/addons/postprocessing/TexturePass.js";
export function captureTrails(
  composer: EffectComposer,
  texture: import("three").Texture,
) {
  const clear = new ClearPass(0x001122, 1);
  const image = new TexturePass(texture);
  const trail = new AfterimagePass(0.88);
  const save = new SavePass();
  const overlay = new TexturePass(save.renderTarget.texture, 0.5);
  const passes: Pass[] = [clear, image, trail, save];
  for (const pass of passes) composer.addPass(pass);
  trail.uniforms.damp.value = 0.75;
  trail.damp = 0.9;
  return { clear, image, trail, save, overlay };
}

import { BloomPass } from "three/addons/postprocessing/BloomPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { FilmPass } from "three/addons/postprocessing/FilmPass.js";
import { DotScreenPass } from "three/addons/postprocessing/DotScreenPass.js";
export function screenEffects(composer: EffectComposer) {
  const bloom = new BloomPass(0.6, 13, 2);
  const glow = new UnrealBloomPass(new Vector2(640, 360), 1.25, 0.35, 0.8);
  glow.bloomTintColors[2].set(1, 0.9, 0.75);
  bloom.combineUniforms.strength.value = 0.5;
  const film = new FilmPass(0.1, true);
  film.uniforms.time.value = 0;
  const dots = new DotScreenPass(new Vector2(80, 40), 0.6, 0.7);
  dots.uniforms.scale.value = 1;
  for (const pass of [bloom, glow, film, dots]) composer.addPass(pass);
  return { bloom, glow, film, dots };
}

import { Line2 } from "three/addons/lines/Line2.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { Wireframe } from "three/addons/lines/Wireframe.js";
import { WireframeGeometry2 } from "three/addons/lines/WireframeGeometry2.js";
import { Line2NodeMaterial } from "three/webgpu";
import { Line2 as WidePath } from "three/addons/lines/webgpu/Line2.js";
import { LineSegments2 as WideSegments } from "three/addons/lines/webgpu/LineSegments2.js";
import { Wireframe as WideEdges } from "three/addons/lines/webgpu/Wireframe.js";

export function wideStrokes(mesh: import("three").Mesh) {
  const path = new LineGeometry().setFromPoints([
    new Vector2(0, 0),
    new Vector2(1, 1),
  ]);
  const surface = new LineMaterial({
    color: 0x4488ff,
    linewidth: 4,
    dashed: true,
  });
  const segments = new LineSegmentsGeometry().fromMesh(mesh);
  const wire = new WireframeGeometry2(mesh.geometry);
  const nodes = new Line2NodeMaterial({ worldUnits: true, linewidth: 0.1 });
  return [
    new Line2(path, surface).computeLineDistances(),
    new LineSegments2(segments, surface),
    new Wireframe(wire, surface),
    new WidePath(path, nodes),
    new WideSegments(segments, nodes),
    new WideEdges(wire, nodes),
  ];
}

import { IESLoader } from "three/addons/loaders/IESLoader.js";
import { LUT3dlLoader } from "three/addons/loaders/LUT3dlLoader.js";
import { LUTCubeLoader } from "three/addons/loaders/LUTCubeLoader.js";
import { LUTImageLoader } from "three/addons/loaders/LUTImageLoader.js";

export async function lightTables(text: string, url: string) {
  const cube = new LUTCubeLoader().setType(UnsignedByteType).parse(text);
  const image = await new LUTImageLoader().loadAsync(url);
  const dl = await new LUT3dlLoader().loadAsync(url);
  const ies = new IESLoader().setDataType(UnsignedByteType).parse(text);
  return [cube.domainMax.x, dl.texture3D.depth, image.size, ies.image?.width];
}

import { PMREMGenerator as WebGLPMREM } from "three";
import { PMREMGenerator as WebGPUPMREM } from "three/webgpu";
import WebGL from "three/addons/capabilities/WebGL.js";
import WebGPU from "three/addons/capabilities/WebGPU.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { DebugEnvironment } from "three/addons/environments/DebugEnvironment.js";
import { ColorEnvironment } from "three/addons/environments/ColorEnvironment.js";

export async function studioEnvironment(
  renderer: WebGLRenderer,
  gpu: WebGPURenderer,
) {
  const glOk: boolean =
    WebGL.isWebGL2Available() && WebGL.isColorSpaceAvailable("display-p3");
  const gpuOk: boolean = WebGPU.isAvailable();
  const room = new RoomEnvironment();
  const debug = new DebugEnvironment();
  const tinted = new ColorEnvironment(0x88aaff);
  const glPmrem = new WebGLPMREM(renderer);
  glPmrem.compileCubemapShader();
  glPmrem.compileEquirectangularShader();
  const glTarget = glPmrem.fromScene(room, 0.04, 0.1, 100, { size: 64 });
  const gpuPmrem = new WebGPUPMREM(gpu);
  const gpuTarget = await gpuPmrem.fromSceneAsync(debug, 0.04, 0.1, 100, {
    size: 64,
  });
  return {
    glOk,
    gpuOk,
    glError: WebGL.getWebGL2ErrorMessage(),
    gpuError: WebGPU.getErrorMessage(),
    room,
    debug,
    tinted,
    glTarget,
    gpuTarget,
  };
}

import {
  DRACOLoader,
  DRACO_GLTF_CONFIG,
} from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { PVRLoader } from "three/addons/loaders/PVRLoader.js";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";

export async function loadAssetCodecs(
  renderer: WebGLRenderer,
  url: string,
  svg: string,
) {
  const draco = new DRACOLoader().setDecoderPath("/draco/").preload();
  const ktx2 = new KTX2Loader()
    .setTranscoderPath("/basis/")
    .detectSupport(renderer);
  const gltf = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
  const pvr = new PVRLoader();
  const svgResult = new SVGLoader().parse(svg);
  const shapes = SVGLoader.createShapes(svgResult.paths[0]);
  const style = SVGLoader.getStrokeStyle(2, "#ffffff");
  const stroke = SVGLoader.pointsToStroke(
    [new Vector2(0, 0), new Vector2(1, 0)],
    style,
  );
  return {
    config: DRACO_GLTF_CONFIG,
    gltf: await gltf.loadAsync(url),
    pvr: await pvr.loadAsync(url),
    ktx2: await ktx2.loadAsync(url),
    shapes,
    stroke,
    fillMat: SVGLoader.createFillMaterial(style),
    strokeMat: SVGLoader.createStrokeMaterial(style),
  };
}

import {
  clone as cloneRig,
  retarget as retargetRig,
  retargetClip as retargetRigClip,
} from "three/addons/utils/SkeletonUtils.js";
import {
  createMeshesFromInstancedMesh,
  createMeshesFromMultiMaterialMesh,
  createMultiMaterialObject,
  reduceVertices,
  sortInstancedMesh,
  traverseAncestorsGenerator,
  traverseGenerator,
  traverseVisibleGenerator,
} from "three/addons/utils/SceneUtils.js";
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import { EdgeSplitModifier } from "three/addons/modifiers/EdgeSplitModifier.js";
import { RectAreaLightHelper } from "three/addons/helpers/RectAreaLightHelper.js";
import { InstancedMesh, RectAreaLight } from "three";

export function utilsAndModifiers(
  rig: SkinnedMesh,
  clip: AnimationClip,
  inst: InstancedMesh,
  mesh: Mesh,
  light: RectAreaLight,
) {
  const copy = cloneRig(rig);
  retargetRig(copy, rig, { hip: "hips", scale: 1 });
  const baked = retargetRigClip(copy, rig, clip, { fps: 30 });
  sortInstancedMesh(inst, (a, b) => a - b);
  const fromInst = createMeshesFromInstancedMesh(inst);
  const fromMulti = createMeshesFromMultiMaterialMesh(mesh);
  const layered = createMultiMaterialObject(mesh.geometry, [
    new MeshBasicMaterial(),
  ]);
  const maxY = reduceVertices(mesh, (acc, v) => Math.max(acc, v.y), -Infinity);
  const all = [...traverseGenerator(fromInst)];
  const vis = [...traverseVisibleGenerator(fromMulti)];
  const anc = [...traverseAncestorsGenerator(rig)];
  const simplified = new SimplifyModifier().modify(mesh.geometry, 2);
  const tessellated = new TessellateModifier(0.5, 2).modify(mesh.geometry);
  const split = new EdgeSplitModifier().modify(mesh.geometry, Math.PI / 4);
  const helper = new RectAreaLightHelper(light, 0xffffff);
  helper.updateMatrixWorld(true);
  return {
    copy,
    baked,
    fromInst,
    fromMulti,
    layered,
    maxY,
    all,
    vis,
    anc,
    simplified,
    tessellated,
    split,
    helper,
  };
}

import {
  BundleGroup,
  ClippingGroup,
  IndirectStorageBufferAttribute,
  NodeMaterialObserver,
  NodeUtils,
  PostProcessing,
  QuadMesh,
  Storage3DTexture,
  StorageArrayTexture,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
  StorageTexture,
  TSL,
} from "three/webgpu";
import {
  Break,
  Color4,
  Continue,
  Discard,
  Loop,
  billboarding,
  fog,
  materialColor,
  materialRoughness,
  range,
  reference,
  refractView,
  uniformGroup,
  vec4,
  viewportLinearDepth,
} from "three/tsl";

export function webgpuAndTslCore(renderer: WebGPURenderer) {
  const tint = new Color4(0.2, 0.4, 0.6, 0.8);
  const quad = new QuadMesh();
  const pp = new PostProcessing(
    renderer,
    Fn(() => {
      const acc = TSL.float(0).toVar();
      Loop(4, ({ i }) => {
        If(i.equal(2), () => {
          Continue();
        });
        If(i.equal(3), () => {
          Break();
        });
        acc.addAssign(i);
      });
      Discard(acc.lessThan(0));
      return vec4(materialColor, materialRoughness.add(acc));
    })(),
  );
  const clip = new ClippingGroup();
  const bundle = new BundleGroup();
  const storage = new StorageBufferAttribute(4, 3);
  const instStorage = new StorageInstancedBufferAttribute(4, 4);
  const indirect = new IndirectStorageBufferAttribute(4, 1);
  const tex2d = new StorageTexture(8, 8);
  const tex3d = new Storage3DTexture(4, 4, 4);
  const texArr = new StorageArrayTexture(4, 4, 2);
  const observer = new NodeMaterialObserver();
  const f = fog(tint, 0.5);
  const bill = billboarding();
  const grp = uniformGroup("custom");
  const ref = reference("opacity", "float", quad.material);
  const rng = range(0, 1);
  const hash = NodeUtils.hashString("fourjs");
  return {
    tint,
    quad,
    pp,
    clip,
    bundle,
    storage,
    instStorage,
    indirect,
    tex2d,
    tex3d,
    texArr,
    observer,
    f,
    bill,
    grp,
    ref,
    rng,
    refractView,
    viewportLinearDepth,
    hash,
  };
}

import {
  GrannyKnot,
  HeartCurve,
  HelixCurve,
  TorusKnot,
} from "three/addons/curves/CurveExtras.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { KMZLoader } from "three/addons/loaders/KMZLoader.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";
import { USDZLoader } from "three/addons/loaders/USDZLoader.js";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { AMFLoader } from "three/addons/loaders/AMFLoader.js";
import { TDSLoader } from "three/addons/loaders/TDSLoader.js";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";

export async function sceneLoadersAndCurveExtras(
  scene: Scene,
  bytes: ArrayBuffer,
  text: string,
) {
  const curves = [
    new GrannyKnot(),
    new HeartCurve(),
    new HelixCurve(),
    new TorusKnot(),
  ];
  const usdz = await new USDZExporter().parseAsync(scene);
  const fbx = await new FBXLoader().parseAsync(text);
  const dae = await new ColladaLoader().parseAsync(text);
  const kmz = await new KMZLoader().parseAsync(bytes);
  const usd = await new USDLoader().parseAsync(text);
  const usdzLoaded = await new USDZLoader().parseAsync(bytes);
  const threeMf = await new ThreeMFLoader().parseAsync(bytes);
  const amf = await new AMFLoader().parseAsync(text);
  const tds = new TDSLoader().parse(bytes);
  const vrml = new VRMLLoader().parse(text);
  return {
    curves,
    usdz,
    fbx,
    dae,
    kmz,
    usd,
    usdzLoaded,
    threeMf,
    amf,
    tds,
    vrml,
  };
}

import { DRACOExporter } from "three/addons/exporters/DRACOExporter.js";
import { Rhino3dmLoader } from "three/addons/loaders/3DMLoader.js";
import { LDrawLoader } from "three/addons/loaders/LDrawLoader.js";
import { LWOLoader } from "three/addons/loaders/LWOLoader.js";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";
import { NRRDLoader } from "three/addons/loaders/NRRDLoader.js";
import { UltraHDRLoader } from "three/addons/loaders/UltraHDRLoader.js";
import { JXLLoader } from "three/addons/loaders/JXLLoader.js";
import { SPLATLoader } from "three/addons/loaders/SPLATLoader.js";
import { KSPLATLoader } from "three/addons/loaders/KSPLATLoader.js";
import { SPZLoader } from "three/addons/loaders/SPZLoader.js";
import { GaussianSplatPLYLoader } from "three/addons/loaders/GaussianSplatPLYLoader.js";

export async function remainingLoadersAndDracoExporter(
  mesh: Mesh,
  bytes: ArrayBuffer,
  text: string,
) {
  const draco = new DRACOExporter().parse(mesh);
  const rhino = await new Rhino3dmLoader().parseAsync(bytes);
  const ldraw = await new LDrawLoader().parseAsync(text);
  const lwo = await new LWOLoader().parse(bytes);
  const mtlx = await new MaterialXLoader().parse(text);
  const nrrd = await new NRRDLoader().parse(bytes);
  const uhdr = new UltraHDRLoader();
  const jxl = await new JXLLoader().parseAsync(bytes);
  const splat = await new SPLATLoader().parse(bytes);
  const ksplat = await new KSPLATLoader().parse(bytes);
  const spz = await new SPZLoader().parse(bytes);
  const plySplat = await new GaussianSplatPLYLoader().parse(bytes);
  return {
    draco,
    rhino,
    ldraw,
    lwo,
    mtlx,
    nrrd,
    uhdr,
    jxl,
    splat,
    ksplat,
    spz,
    plySplat,
  };
}

import { Sky } from "three/addons/objects/Sky.js";
import { GroundedSkybox } from "three/addons/objects/GroundedSkybox.js";
import { ShadowMesh } from "three/addons/objects/ShadowMesh.js";
import { Lensflare, LensflareElement } from "three/addons/objects/Lensflare.js";
import {
  MarchingCubes,
  edgeTable,
  triTable,
} from "three/addons/objects/MarchingCubes.js";
import { PositionalAudioHelper } from "three/addons/helpers/PositionalAudioHelper.js";
import { AnimationPathHelper } from "three/addons/helpers/AnimationPathHelper.js";
import { ViewHelper } from "three/addons/helpers/ViewHelper.js";
import { setKelvin } from "three/addons/utils/ColorUtils.js";
import {
  gosper,
  hilbert2D,
  hilbert3D,
} from "three/addons/utils/GeometryUtils.js";
import { frameCorners } from "three/addons/utils/CameraUtils.js";
import { radixSort } from "three/addons/utils/SortUtils.js";
import { WorkerPool } from "three/addons/utils/WorkerPool.js";
import { unwrapUVs } from "three/addons/utils/unwrapUVs.js";

export function sceneObjectsHelpersAndUtils(
  scene: Scene,
  mesh: Mesh,
  tex: Texture,
  cam: PerspectiveCamera,
  clip: AnimationClip,
  dom: {
    getBoundingClientRect(): {
      left: number;
      top: number;
      width: number;
      height: number;
    };
  },
) {
  const sky = new Sky();
  const ground = new GroundedSkybox(tex, 15, 100);
  const shadow = new ShadowMesh(mesh);
  const flare = new Lensflare();
  flare.addElement(new LensflareElement(tex, 64, 0));
  const mc = new MarchingCubes(16, new MeshStandardMaterial());
  const pathHelper = new AnimationPathHelper(mesh, clip);
  const vh = new ViewHelper(cam, dom);
  const k = setKelvin(new Color(), 6500);
  const pts = [hilbert2D(), hilbert3D(), gosper()];
  frameCorners(
    cam,
    new Vector3(-1, -1, 0),
    new Vector3(1, -1, 0),
    new Vector3(-1, 1, 0),
  );
  const sorted = radixSort([3, 1, 2], { get: (v) => v });
  const pool = new WorkerPool(2);
  const atlas = unwrapUVs(scene);
  return {
    sky,
    ground,
    shadow,
    flare,
    mc,
    edgeTable,
    triTable,
    PositionalAudioHelper,
    pathHelper,
    vh,
    k,
    pts,
    sorted,
    pool,
    atlas,
  };
}

import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { GlitchPass } from "three/addons/postprocessing/GlitchPass.js";
import { LUTPass } from "three/addons/postprocessing/LUTPass.js";
import { HalftonePass } from "three/addons/postprocessing/HalftonePass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { OutlinePass } from "three/addons/postprocessing/OutlinePass.js";
import { RenderPixelatedPass } from "three/addons/postprocessing/RenderPixelatedPass.js";
import { SSAARenderPass } from "three/addons/postprocessing/SSAARenderPass.js";
import { TAARenderPass } from "three/addons/postprocessing/TAARenderPass.js";
import { SSAOPass } from "three/addons/postprocessing/SSAOPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { SAOPass } from "three/addons/postprocessing/SAOPass.js";
import { SSRPass } from "three/addons/postprocessing/SSRPass.js";
import { RenderTransitionPass } from "three/addons/postprocessing/RenderTransitionPass.js";
import { CubeTexturePass } from "three/addons/postprocessing/CubeTexturePass.js";
import {
  ClearMaskPass,
  MaskPass,
} from "three/addons/postprocessing/MaskPass.js";

export function nativePostprocessingPasses(
  scene: Scene,
  camera: PerspectiveCamera,
  mesh: Mesh,
  cube: CubeTexture,
) {
  const smaa = new SMAAPass(64, 64);
  const glitch = new GlitchPass(64);
  const lut = new LUTPass({ intensity: 0.5 });
  const halftone = new HalftonePass(64, 64, { radius: 4 });
  const bokeh = new BokehPass(scene, camera, { focus: 2 });
  const outline = new OutlinePass(new Vector2(64, 64), scene, camera, [mesh]);
  const pixel = new RenderPixelatedPass(6, scene, camera);
  const ssaa = new SSAARenderPass(scene, camera);
  const taa = new TAARenderPass(scene, camera);
  const ssao = new SSAOPass(scene, camera, 64, 64);
  const gtao = new GTAOPass(scene, camera, 64, 64);
  const sao = new SAOPass(scene, camera);
  const ssr = new SSRPass({ scene, camera, width: 64, height: 64 });
  const transition = new RenderTransitionPass(scene, camera, scene, camera);
  const cubePass = new CubeTexturePass(camera, cube, 1);
  const mask = new MaskPass(scene, camera);
  const clearMask = new ClearMaskPass();
  return {
    smaa,
    glitch,
    lut,
    halftone,
    bokeh,
    outline,
    pixel,
    ssaa,
    taa,
    ssao,
    gtao,
    sao,
    ssr,
    transition,
    cubePass,
    mask,
    clearMask,
  };
}

import { LightProbe } from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { Refractor } from "three/addons/objects/Refractor.js";
import { Water } from "three/addons/objects/Water.js";
import { Water as FlowWater } from "three/addons/objects/Water2.js";
import { ReflectorForSSRPass } from "three/addons/objects/ReflectorForSSRPass.js";
import {
  CSS2DObject,
  CSS2DRenderer,
} from "three/addons/renderers/CSS2DRenderer.js";
import {
  CSS3DObject,
  CSS3DRenderer,
  CSS3DSprite,
} from "three/addons/renderers/CSS3DRenderer.js";
import { AsciiEffect } from "three/addons/effects/AsciiEffect.js";
import { TextureHelper } from "three/addons/helpers/TextureHelper.js";
import { LightProbeHelper } from "three/addons/helpers/LightProbeHelper.js";
import { ShadowMapViewer } from "three/addons/utils/ShadowMapViewer.js";
import { SceneOptimizer } from "three/addons/utils/SceneOptimizer.js";

export function surfacesRenderersAndUtils(
  scene: Scene,
  mesh: Mesh,
  tex: Texture,
  probe: LightProbe,
  light: DirectionalLight,
  renderer: WebGLRenderer,
) {
  const plane = new PlaneGeometry(4, 4);
  const reflector = new Reflector(plane);
  const refractor = new Refractor(plane);
  const water = new Water(plane, { waterNormals: tex });
  const flowWater = new FlowWater(plane, { normalMap0: tex, normalMap1: tex });
  const ssrRef = new ReflectorForSSRPass(plane);
  const css2d = new CSS2DRenderer();
  const css2dObj = new CSS2DObject();
  const css3d = new CSS3DRenderer();
  const css3dObj = new CSS3DObject();
  const css3dSpr = new CSS3DSprite();
  const ascii = new AsciiEffect(renderer);
  const texHelper = new TextureHelper(tex);
  const probeHelper = new LightProbeHelper(probe);
  const smv = new ShadowMapViewer(light);
  const opt = new SceneOptimizer(scene);
  const flow = new MeshFlow(mesh);
  const instFlow = new InstancedFlow(2, 1, plane, new MeshStandardMaterial());
  return {
    reflector,
    refractor,
    water,
    flowWater,
    ssrRef,
    css2d,
    css2dObj,
    css3d,
    css3dObj,
    css3dSpr,
    ascii,
    texHelper,
    probeHelper,
    smv,
    opt,
    flow,
    instFlow,
  };
}

export function checkMaterialXSubmodules(
  bytes: Uint8Array,
  xml: string,
): unknown {
  const doc = new MaterialXDocument();
  const log = new MaterialXLog();
  const validator = createStrictInterfaceValidator(
    MaterialXNodeInterfaceRegistry,
    log,
  );
  const registry = createMaterialXCompileRegistry();
  const hex = mxHextileCoord([0.5, 0.5]);
  return {
    zip: isZipBuffer(bytes),
    readMtlxArchive,
    createArchiveResolver,
    doc,
    weights: mxHextileComputeBlendWeights([0.5, 0.3, 0.2]),
    hex,
    validator,
    code: MaterialXLogCodes.UNKNOWN_NODE,
    defs: getNodeDefNames(),
    addDef: resolveNodeDef("add", "float"),
    lib: MtlXLibrary,
    mappings: MaterialXSurfaceMappings,
    cats: getSupportedSurfaceCategories(),
    wrap: resolveTextureAddressMode("periodic"),
    v3: toVec3Channels(1),
    compiled: compileNodeFromRegistry(registry, {
      category: "constant",
      type: "float",
      inputs: [{ name: "value", type: "float", value: "1" }],
    }),
    tree: parseMaterialXNodeTree(parseMaterialXText(xml)),
  };
}

export function createCompatInspectorSession() {
  Style.init();
  setItem("compat-inspector", true);
  const inspector = new Inspector();
  const ri = new RendererInspector();
  const ext = new Extension("sample");
  ext.init(inspector);
  return {
    inspector,
    ri,
    ext,
    stored: getItem("compat-inspector"),
    tabs: [
      new Console(),
      new Memory(),
      new InspectorParameters(),
      new Performance(),
      new Settings(),
      new Timeline(),
      new Viewer(),
      new Tab({ id: "extra" }),
    ],
    ui: {
      graph: new Graph(),
      item: new Item("label", "val"),
      list: new List("group"),
      profiler: new Profiler(),
      slider: new ValueSlider(0.5, 0, 1, 0.1),
      bytes: formatBytes(2048),
    },
  };
}

export function checkTranspilerAddons(source: string): {
  tsl: string;
  wgsl: string;
  builtin: boolean;
  program: Program;
} {
  const decoder = new GLSLDecoder();
  const program = new Linker().process(decoder.parse(source));
  return {
    tsl: new Transpiler(new ShaderToyDecoder(), new TSLEncoder()).parse(source),
    wgsl: new Transpiler(decoder, new WGSLEncoder()).parse(source),
    builtin: isBuiltinType("vec3"),
    program,
  };
}

export async function volumeMorphWoodAndTiles() {
  const volume = new Volume(2, 2, 2, "float32", new Float32Array(8));
  const slice: VolumeSlice = volume.extractSlice("z", 0);
  const anim = new MorphAnimMesh();
  const blend = new MorphBlendMesh();
  const plugin = new TileCreasedNormalsPlugin();
  const wood = WoodNodeMaterial.fromPreset(WoodGenuses[0], Finishes[0]);
  const preset = GetWoodPreset("walnut", "gloss");
  const ldraw = new LDrawConditionalLineMaterial();
  const ldrawNode = new LDrawNodeMaterial();
  const glTex = decompressGl(slice.texture, 64);
  const gpuTex = await decompressGpu(slice.texture, 64);
  return {
    slice,
    anim,
    blend,
    plugin,
    wood,
    preset,
    ldraw,
    ldrawNode,
    glTex,
    gpuTex,
  };
}

export async function lightingAndPhysics(canvas: HTMLCanvasElement) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  const interaction = new InteractionManager().connect(canvas, camera);
  const grid = new LightProbeGrid(4, 2, 4, 2, 2, 2);
  const gridWebGL = new LightProbeGridWebGL(2, 2, 2, 1, 1, 1);
  const gridHelper = new LightProbeGridHelper(grid, 0.1);
  const gridHelperWebGL = new LightProbeGridHelperWebGL(gridWebGL, 0.1);
  const sun = new SunLight(0xffffff, 2);
  const sunShadow: SunLightShadow = sun.shadow;
  sunShadow.updateMatrices(sun);
  scene.add(grid, gridHelper, sun, sun.target);
  const swapped = replaceSunLights(scene);
  restoreSunLights(swapped);
  RectAreaLightUniformsLib.init();
  const ltcTextures = RectAreaLightTexturesLib.init();
  const physics = await RapierPhysics();
  physics.addScene(scene);
  const physicsHelper = new RapierHelper(physics);
  physicsHelper.update();
  return {
    interaction,
    gridHelperWebGL,
    ltcTextures,
    physics,
    physicsHelper,
  };
}

export function buildProceduralWorld() {
  const terrain = new TerrainGenerator({
    seed: 1,
    size: 40,
    segments: 8,
    talusPasses: 1,
  });
  const terrainMesh = terrain.build();
  const forest = new ForestGenerator(terrain, { seed: 2, count: 4 });
  const forestGroup = forest.build(terrain, createForestMaterial());
  const tree = new TreeGenerator({ seed: 3, levels: 1 }).build(
    createTreeMaterial(),
  );
  const city = new CityGenerator({ blocksX: 1, blocksZ: 1, seed: 4 });
  const cityGroup = city.buildProxy();
  const tower = new SkyscraperGenerator({ seed: 5, totalHeight: 16 }).build(
    createSkyscraperMaterial({ color: pickBuildingColor(buildingPalette[0]) }),
  );
  const bench = new BenchGenerator().build();
  const car = new CarGenerator().build();
  const hydrant = new HydrantGenerator().build();
  const person = new PersonGenerator().build();
  const sidewalk = new SidewalkGenerator().build();
  const streetTree = new StreetTreeGenerator().build();
  const streetlight = new StreetlightGenerator().build();
  const trafficlight = new TrafficlightGenerator().build();
  const trashcan = new TrashcanGenerator().build();
  const baseInstanced = new InstancedMeshGenerator(() =>
    part(terrainMesh.geometry, 1),
  );
  const batch = createInstances(
    terrainMesh.geometry,
    createBuildingMaterial(),
    [],
  );
  updateInstances(batch, []);
  const roadMat = createRoadMaterial();
  const normal = bumpNormal(float(0.25), 0.5);
  return {
    terrainMesh,
    forestGroup,
    tree,
    cityGroup,
    tower,
    bench,
    car,
    hydrant,
    person,
    sidewalk,
    streetTree,
    streetlight,
    trafficlight,
    trashcan,
    baseInstanced,
    batch,
    roadMat,
    normal,
  };
}

export function exerciseMiscAddons(camera: PerspectiveCamera) {
  const gpu = new GPUComputationRenderer(4, 4, null);
  const md2 = new MD2Character();
  const md2Complex = new MD2CharacterComplex();
  const lm = new ProgressiveLightMap(null, 16);
  const lmGpu = new ProgressiveLightMapGPU(null, 16);
  const sky = new SkyGeometry(4);
  const sMesh = new SculptorMesh();
  const center = areaCenter(sMesh, []);
  toolBrush(sMesh, [], center, [0, 1, 0], 1, 0.1);
  return {
    gpu,
    md2,
    md2Complex,
    lm,
    lmGpu,
    sky,
    sMesh,
    falloff: falloff(0.5, 1),
    types: [
      RollerCoasterGeometry,
      RollerCoasterLiftersGeometry,
      RollerCoasterShadowGeometry,
      TreesGeometry,
      Sculptor,
      camera,
    ],
  };
}

export function verifyWebxrSvgSplats() {
  const ttf = new TTFLoader();
  const splat = new GaussianSplat(
    createGaussianSplatGeometry({ positions: new Float32Array([0, 0, 0]) }),
  );
  const projector = new Projector();
  const svg = new SVGRenderer();
  const svgObj = new SVGObject({ tagName: "g" });
  const label = createText("XR", 0.2);
  return {
    ttf,
    splat,
    SH_C0,
    projector,
    svg,
    svgObj,
    VRButton,
    ARButton,
    XRButton,
    label,
  };
}

export function verifyCsmMaterialMultipassShaders() {
  const weights = BlurShaderUtils.createSampleWeights(2, 1.5);
  const noise = generateMagicSquareNoise(5);
  const samples = generatePdSamplePointInitializer(8, 2);
  return {
    CSMShader,
    ToonShader1,
    ToonShader2,
    ToonShaderDotted,
    ToonShaderHatching,
    SubsurfaceScatteringShader,
    VolumeRenderShader1,
    WaterRefractionShader,
    BokehShader2,
    BokehDepthShader,
    DepthLimitedBlurShader,
    weights,
    GTAOShader,
    GTAODepthShader,
    GTAOBlendShader,
    noise,
    PoissonDenoiseShader,
    samples,
    SMAAEdgesShader,
    SMAAWeightsShader,
    SMAABlendShader,
    SSAOShader,
    SSAODepthShader,
    SSAOBlurShader,
    SSRShader,
    SSRDepthShader,
    SSRBlurShader,
  };
}

export function verifyScreenShaders() {
  return {
    pass: new ShaderPass(VignetteShader),
    ACESFilmicToneMappingShader,
    BasicShader,
    BleachBypassShader,
    BlendShader,
    BrightnessContrastShader,
    ColorCorrectionShader,
    ColorifyShader,
    ConvolutionShader,
    CopyShader,
    DOFMipMapShader,
    ExposureShader,
    FXAAShader,
    FocusShader,
    FreiChenShader,
    GammaCorrectionShader,
    HorizontalBlurShader,
    HorizontalTiltShiftShader,
    HueSaturationShader,
    KaleidoShader,
    LuminosityHighPassShader,
    LuminosityShader,
    MirrorShader,
    NormalMapShader,
    OutputShader,
    RGBShiftShader,
    SepiaShader,
    SobelOperatorShader,
    TechnicolorShader,
    TriangleBlurShader,
    UnpackDepthRGBAShader,
    VerticalBlurShader,
    VerticalTiltShiftShader,
    VignetteShader,
  };
}

export function verifyPostprocessAndVelocityShaders() {
  // Callers write the uniform values of a descriptor.
  FilmShader.uniforms.time.value = 1.5;
  AfterimageShader.uniforms.damp.value = 0.8;
  // The r187 uniform names of the velocity shader.
  const previousModel = VelocityShader.uniforms.modelMatrixPrev.value;
  return {
    previousModel,
    AfterimageShader,
    BokehShader,
    DigitalGlitch,
    DotScreenShader,
    FilmShader,
    HalftoneShader,
    SAOShader,
    VelocityShader,
  };
}

export function checkPhysicsModifiersOffscreenAndSunNodes() {
  return {
    AmmoPhysics,
    JoltPhysics,
    Flow,
    initJank,
    offscreen: initOffscreenScene({ canvas: new OffscreenCanvas(1, 1) }),
  };
}

export function checkCountingSort(): ArrayLike<number> {
  const sort = new CountingSort(2, { binCount: 4, workgroupSize: 64 });
  sort.computeCPU((index) => 1 - index);
  return sort.orderAttribute.array;
}

export function checkTslMathUtilsAndShadows() {
  return { computeHaltonOffsets };
}

export function checkWebxrAndSplatExtension() {
  const controller = new Scene();
  return {
    hand: new OculusHandModel(controller),
    pointer: new OculusHandPointerModel(controller, controller),
    fallback: setupWebGLXRFallback({}),
    controllerFactory: new XRControllerModelFactory(),
    estimatedLight: new XREstimatedLight({}),
    handMesh: new XRHandMeshModel(controller, controller),
    handFactory: new XRHandModelFactory(),
    handPrimitive: new XRHandPrimitiveModel(
      controller,
      controller,
      null,
      "left",
    ),
    planes: new XRPlanes({}),
    splatExt: GLTFGaussianSplatLoaderExtension,
  };
}

export function checkBrowserElements() {
  // The widgets and the parser accept and return the element types of the browser.
  document.body.append(new Graph().domElement);
  const color = new ColorWheel({ document });
  const curve = new CurveEditor({ document });
  for (const { domElement } of [color, curve])
    if (domElement) document.body.append(domElement);
  document.body.append(exportLUTCanvas(new Float32Array(24), 2, document));
  const node: Element = getElementsByTagName(
    document.documentElement,
    "node",
  )[0];
  return node;
}

import { SelectionBox } from "three/addons/interactive/SelectionBox.js";
import { SelectionHelper } from "three/addons/interactive/SelectionHelper.js";
import { InteractiveGroup } from "three/addons/interactive/InteractiveGroup.js";
import { HTMLMesh } from "three/addons/interactive/HTMLMesh.js";
import { StereoEffect } from "three/addons/effects/StereoEffect.js";
import { AnaglyphEffect } from "three/addons/effects/AnaglyphEffect.js";
import { ParallaxBarrierEffect } from "three/addons/effects/ParallaxBarrierEffect.js";
import { OutlineEffect } from "three/addons/effects/OutlineEffect.js";
import { SkyMesh } from "three/addons/objects/SkyMesh.js";
import { WaterMesh } from "three/addons/objects/WaterMesh.js";
import { WaterMesh as Water2Mesh } from "three/addons/objects/Water2Mesh.js";
import {
  LensflareElement as LensflareMeshElement,
  LensflareMesh,
} from "three/addons/objects/LensflareMesh.js";
import { LightProbeHelper as LightProbeHelperGPU } from "three/addons/helpers/LightProbeHelperGPU.js";
import { TextureHelper as TextureHelperGPU } from "three/addons/helpers/TextureHelperGPU.js";
import { ShadowMapViewer as ShadowMapViewerGPU } from "three/addons/utils/ShadowMapViewerGPU.js";
import { LDrawUtils } from "three/addons/utils/LDrawUtils.js";
import { Gyroscope } from "three/addons/misc/Gyroscope.js";
import { TubePainter } from "three/addons/misc/TubePainter.js";

export function interactiveEffectsAndMisc(
  scene: Scene,
  camera: PerspectiveCamera,
  renderer: WebGLRenderer,
  tex: Texture,
  probe: LightProbe,
  light: DirectionalLight,
  dom: HTMLElement,
) {
  const box = new SelectionBox(camera, scene);
  const batches: Record<string, number[]> = box.batches;
  const helper = new SelectionHelper(renderer, "selectBox");
  const group = new InteractiveGroup();
  group.onXRControllerEvent({
    type: "select",
    target: renderer.xr.getController(0),
  });
  const htmlMesh = new HTMLMesh(dom);
  const stereo = new StereoEffect(renderer);
  const anaglyph = new AnaglyphEffect(renderer, 64, 64);
  const barrier = new ParallaxBarrierEffect(renderer, 64, 64);
  const outline = new OutlineEffect(renderer, { defaultKeepAlive: true });
  outline.renderOutline(scene, camera);
  const sky = new SkyMesh();
  const plane = new PlaneGeometry(4, 4);
  const w1 = new WaterMesh(plane);
  const w2 = new Water2Mesh(plane);
  const flare = new LensflareMesh();
  flare.addElement(new LensflareMeshElement(tex, 64, 0));
  const probeGpu = new LightProbeHelperGPU(probe);
  const texGpu = new TextureHelperGPU(tex);
  const smvGpu = new ShadowMapViewerGPU(light);
  const merged = LDrawUtils.mergeObject(scene);
  const gyro = new Gyroscope();
  const painter = new TubePainter();
  painter.setColor(new Color(0xff0000));
  return {
    box,
    batches,
    helper,
    group,
    htmlMesh,
    stereo,
    anaglyph,
    barrier,
    outline,
    sky,
    w1,
    w2,
    flare,
    probeGpu,
    texGpu,
    smvGpu,
    merged,
    gyro,
    painter,
  };
}

import { vec2 } from "three/tsl";
import AmbientLightDataNode from "three/addons/tsl/lighting/data/AmbientLightDataNode.js";
import { bleach } from "three/addons/tsl/display/BleachBypass.js";
import { sepia } from "three/addons/tsl/display/Sepia.js";
import { circle } from "three/addons/tsl/display/Shape.js";

export function verifyTslLightingAndDisplay() {
  const color = vec4(0.5, 0.4, 0.3, 1);
  return {
    irradiance: new AmbientLightDataNode().setup(),
    effects: [bleach(color), sepia(color), circle(0.5, 0.25, vec2(0.5, 0.5))],
  };
}
