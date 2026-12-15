// Standalone DOM consumer. Only the compiler's exact module paths select fourJS.
import * as THREE from "three";
import { MeshBasicNodeMaterial, WebGPURenderer } from "three/webgpu";
import { float, vec3 } from "three/tsl";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { SimplexNoise } from "three/addons/math/SimplexNoise.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { XYZLoader } from "three/addons/loaders/XYZLoader.js";

export function mount(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const element: HTMLCanvasElement = renderer.domElement;
  document.body.appendChild(element);
  const camera = new THREE.PerspectiveCamera(
    55,
    element.width / element.height,
    0.1,
    100,
  );
  camera.position.set(1, 2, 5);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#123456");
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 0);
  controls.enableDamping = true;
  const box: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial> =
    new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial({ color: 0xaa3322 }),
    );
  const target = new THREE.WebGLRenderTarget(8, 8);
  const panel = new THREE.MeshBasicMaterial({ map: target.texture });
  panel.map = target.texture;
  panel.dispose();
  target.dispose();
  scene.add(box);
  const position = box.geometry.getAttribute("position");
  position.setXYZ(0, 0.5, 0.75, 0.5);
  position.needsUpdate = true;
  box.geometry.computeVertexNormals();
  box.material.color.setRGB(0.1, 0.2, 0.3);
  const pivot: THREE.Vector3 = box.getWorldPosition(new THREE.Vector3());
  camera.lookAt(pivot);
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  function pick(event: PointerEvent) {
    const rect = element.getBoundingClientRect();
    mouse.set(
      (2 * (event.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (event.clientY - rect.top)) / rect.height,
    );
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObject(box)[0];
    if (hit) {
      const world: THREE.Vector3 = hit.point;
      box.material.color.setHex(world.y > 0 ? 0xff9800 : 0x0088ff);
    }
  }
  element.addEventListener("pointermove", pick);
  renderer.setAnimationLoop((time) => {
    box.rotation.y = time * 0.001;
    controls.update();
    renderer.render(scene, camera);
  });
  return () => {
    renderer.setAnimationLoop(null);
    element.removeEventListener("pointermove", pick);
    controls.dispose();
    box.geometry.dispose();
    box.material.dispose();
    renderer.dispose();
  };
}

export async function gpu(canvas: HTMLCanvasElement) {
  const renderer = new WebGPURenderer({ canvas });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 4;
  const material = new MeshBasicNodeMaterial();
  material.colorNode = vec3(0.2, 0.6, 0.8).mul(float(0.9));
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.material.opacityNode = float(1);
  scene.add(mesh);
  await renderer.init();
  await renderer.renderAsync(scene, camera);
  mesh.geometry.dispose();
  material.dispose();
  await renderer.dispose();
}

export async function assets(
  url: string,
  data: ArrayBuffer,
): Promise<THREE.BufferGeometry[]> {
  const height =
    new ImprovedNoise().noise(1, 2, 3) + new SimplexNoise().noise(1, 2);
  const points = await new XYZLoader().loadAsync(url);
  points.getAttribute("position").setY(0, height);
  return [points, new PLYLoader().parse(data), new STLLoader().parse(data)];
}
