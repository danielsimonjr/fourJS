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
