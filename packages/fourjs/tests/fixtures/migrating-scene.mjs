import {
  BoxGeometry,
  MeshBasicMaterial,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { vec3 } from "three/tsl";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { SimplexNoise } from "three/addons/math/SimplexNoise.js";
import { XYZLoader } from "three/addons/loaders/XYZLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";

const scene = new Scene();
const camera = new PerspectiveCamera(50, 1, 0.1, 100);
camera.position.z = 3;
const controls = new OrbitControls(camera);
controls.update();
const material = new MeshBasicMaterial({ color: 0x26ddab });
const cube = new Mesh(new BoxGeometry(), material);
cube.name = "parcel";
scene.add(cube);
const ray = new Raycaster();
const frames = [];
for (const x of [0, 2, -0.25]) {
  cube.position.x = x;
  cube.rotation.y = 0.23;
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  ray.setFromCamera(new Vector2(0, 0), camera);
  const hit = ray.intersectObject(scene)[0];
  frames.push([
    cube.getWorldPosition(new Vector3()).x,
    hit?.object.name,
    hit?.distance.toFixed(4),
  ]);
}
const node = new MeshBasicNodeMaterial({ colorNode: vec3(0.1, 0.2, 0.3) });
const points = new XYZLoader().parse("0 0 0\n2 3 4\n");
process.stdout.write(
  JSON.stringify({
    frames,
    color: material.color.getHex(),
    vertices: cube.geometry.getAttribute("position").count,
    node: node.isMeshBasicNodeMaterial,
    noise: new ImprovedNoise().noise(0.1, 0.2, 0.3).toFixed(5),
    points: points.getAttribute("position").count,
    modules: [SimplexNoise, STLLoader, PLYLoader].map((x) => typeof x),
  }),
);
