// Compiled with the exact fourJS aliases only, without ambient Node declarations.
import { FileLoader, LoadingManager, PerspectiveCamera, Scene } from "three";
import {
  Audio,
  type AudioListener,
  AudioLoader,
  DataUtils,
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
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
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
import { Parameters } from "three/addons/inspector/tabs/Parameters.js";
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
      new Parameters(),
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
