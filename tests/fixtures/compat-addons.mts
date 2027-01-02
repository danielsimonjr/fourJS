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
import { Program } from "three/addons/transpiler/AST.js";
import GLSLDecoder from "three/addons/transpiler/GLSLDecoder.js";
import Linker from "three/addons/transpiler/Linker.js";
import ShaderToyDecoder from "three/addons/transpiler/ShaderToyDecoder.js";
import TSLEncoder from "three/addons/transpiler/TSLEncoder.js";
import Transpiler from "three/addons/transpiler/Transpiler.js";
import { isBuiltinType } from "three/addons/transpiler/TranspilerUtils.js";
import WGSLEncoder from "three/addons/transpiler/WGSLEncoder.js";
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
  BokehShader,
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
    BokehShader,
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
