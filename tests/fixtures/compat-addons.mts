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
import { vec4 } from "three/tsl";
import AfterImageNode, {
  afterImage,
} from "three/addons/tsl/display/AfterImageNode.js";
import BilateralBlurNode, {
  bilateralBlur,
} from "three/addons/tsl/display/BilateralBlurNode.js";
import BloomNode, { bloom } from "three/addons/tsl/display/BloomNode.js";
import ChromaticAberrationNode, {
  chromaticAberration,
} from "three/addons/tsl/display/ChromaticAberrationNode.js";
import DenoiseNode, { denoise } from "three/addons/tsl/display/DenoiseNode.js";
import DepthOfFieldNode, {
  dof,
} from "three/addons/tsl/display/DepthOfFieldNode.js";
import DotScreenNode, {
  dotScreen,
} from "three/addons/tsl/display/DotScreenNode.js";
import FilmNode, { film } from "three/addons/tsl/display/FilmNode.js";
import FXAANode, { fxaa } from "three/addons/tsl/display/FXAANode.js";
import GaussianBlurNode, {
  gaussianBlur,
  premultipliedGaussianBlur,
} from "three/addons/tsl/display/GaussianBlurNode.js";
import Lut3DNode, { lut3D } from "three/addons/tsl/display/Lut3DNode.js";
import OutlineNode, { outline } from "three/addons/tsl/display/OutlineNode.js";
import PixelationPassNode, {
  pixelationPass,
} from "three/addons/tsl/display/PixelationPassNode.js";
import RGBShiftNode, {
  rgbShift,
} from "three/addons/tsl/display/RGBShiftNode.js";
import SharpenNode, { sharpen } from "three/addons/tsl/display/SharpenNode.js";
import SobelOperatorNode, {
  sobel,
} from "three/addons/tsl/display/SobelOperatorNode.js";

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

export function useTslDisplayPostNodes(
  scene: Scene,
  camera: PerspectiveCamera,
) {
  const c = vec4(0.5, 0.5, 0.5, 1);
  return {
    types: [
      AfterImageNode.type,
      BilateralBlurNode.type,
      BloomNode.type,
      ChromaticAberrationNode.type,
      DenoiseNode.type,
      DepthOfFieldNode.type,
      DotScreenNode.type,
      FilmNode.type,
      FXAANode.type,
      GaussianBlurNode.type,
      Lut3DNode.type,
      OutlineNode.type,
      PixelationPassNode.type,
      RGBShiftNode.type,
      SharpenNode.type,
      SobelOperatorNode.type,
    ],
    outputs: [
      afterImage(c).setup(),
      bilateralBlur(c).setup(),
      bloom(c).setup(),
      chromaticAberration(c).setup(),
      denoise(c).setup(),
      dof(c).setup(),
      dotScreen(c).setup(),
      film(c).setup(),
      fxaa(c).setup(),
      gaussianBlur(c).setup(),
      premultipliedGaussianBlur(c).setup(),
      lut3D(c).setup(),
      outline(scene, camera).setup(),
      pixelationPass(scene, camera).setup(),
      rgbShift(c).setup(),
      sharpen(c).setup(),
      sobel(c).setup(),
    ],
  };
}
