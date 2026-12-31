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
import { float, vec2, vec3, vec4 } from "three/tsl";
import StereoCompositePassNode from "three/addons/tsl/display/StereoCompositePassNode.js";
import { stereoPass } from "three/addons/tsl/display/StereoPassNode.js";
import {
  AnaglyphAlgorithm,
  AnaglyphColorMode,
  anaglyphPass,
} from "three/addons/tsl/display/AnaglyphPassNode.js";
import { parallaxBarrierPass } from "three/addons/tsl/display/ParallaxBarrierPassNode.js";
import { fsr1 } from "three/addons/tsl/display/FSR1Node.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { godrays } from "three/addons/tsl/display/GodraysNode.js";
import { lensflare } from "three/addons/tsl/display/LensflareNode.js";
import { oitPass } from "three/addons/tsl/display/OITPassNode.js";
import { recurrentDenoise } from "three/addons/tsl/display/RecurrentDenoiseNode.js";
import { retroPass } from "three/addons/tsl/display/RetroPassNode.js";
import { smaa } from "three/addons/tsl/display/SMAANode.js";
import { ssaaPass } from "three/addons/tsl/display/SSAAPassNode.js";
import { ssao } from "three/addons/tsl/display/SSAONode.js";
import { ssgi } from "three/addons/tsl/display/SSGINode.js";
import { ssr } from "three/addons/tsl/display/SSRNode.js";
import { sss } from "three/addons/tsl/display/SSSNode.js";
import { taau } from "three/addons/tsl/display/TAAUNode.js";
import { traa } from "three/addons/tsl/display/TRAANode.js";
import { temporalReproject } from "three/addons/tsl/display/TemporalReprojectNode.js";
import { transition } from "three/addons/tsl/display/TransitionNode.js";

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

export function buildRemainingTslDisplayPasses() {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100);
  const colorA = vec4(0.8, 0.5, 0.3, 1);
  const colorB = vec4(0.2, 0.6, 0.9, 1);
  const depth = float(0.5);
  const normal = vec3(0, 1, 0);
  const velocity = vec2(0.01, 0.01);
  const base = new StereoCompositePassNode(scene, camera);
  const stereo = stereoPass(scene, camera);
  const anaglyph = anaglyphPass(scene, camera);
  anaglyph.algorithm = AnaglyphAlgorithm.DUBOIS;
  anaglyph.colorMode = AnaglyphColorMode.RED_CYAN;
  return {
    base,
    stereo,
    anaglyph,
    parallax: parallaxBarrierPass(scene, camera),
    fsr: fsr1(colorA, 0.25),
    gtao: ao(depth, normal, camera),
    rays: godrays(depth, camera, vec3(1, 2, 3)),
    flare: lensflare(colorA),
    oit: oitPass(scene, camera),
    denoise: recurrentDenoise(colorA, depth, normal, velocity, camera),
    retro: retroPass(scene, camera),
    smaa: smaa(colorA),
    ssaa: ssaaPass(scene, camera),
    ssao: ssao(depth, normal, camera),
    ssgi: ssgi(colorA, depth, normal, camera),
    ssr: ssr(colorA, depth, normal, float(0.5), float(0.3), camera),
    sss: sss(depth, normal, camera),
    taau: taau(colorA, depth, velocity, camera),
    traa: traa(colorA, depth, velocity, camera),
    reproject: temporalReproject(colorA, depth, velocity, camera),
    transition: transition(colorA, colorB, 0.5),
  };
}
