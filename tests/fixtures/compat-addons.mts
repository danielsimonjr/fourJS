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
