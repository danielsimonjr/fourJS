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
