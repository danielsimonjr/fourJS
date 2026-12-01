import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import * as THREE from "three";
import { createVrmlLoader } from "@fourjs/assets";
import { instantiateVrml } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
const size = 96;
function reference(source: string, far: number) {
  const scene = new VRMLLoader().parse(source, ""),
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, far);
  camera.position.z = 2;
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setSize(size, size);
  const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const rgba = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, rgba);
    return rgba;
  } finally {
    target.dispose();
    renderer.dispose();
  }
}
async function native(source: string, far: number) {
  const asset = await createVrmlLoader().load(
      new Response(source),
      "reference.wrl",
    ),
    inst = instantiateVrml(asset);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far,
    });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  scene.add(camera);
  scene.add(inst.scene);
  const view = createFullscreenViewport(camera);
  view.clearColor = [0, 0, 0, 1];
  registerStandardPipeline();
  const renderer = new WebglRenderer(),
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  await renderer.initialize({ canvas });
  renderer.resize(size, size);
  const target = new RenderTarget({ width: size, height: size });
  try {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    return new Uint8Array(await renderer.readPixels(target));
  } finally {
    target.dispose();
    renderer.dispose();
    inst.dispose();
  }
}
/** Compare independently loaded r187 and native scenes in the same browser. */
async function compare(source: string, far = 10) {
  const a = reference(source, far),
    b = await native(source, far);
  let red = 0,
    green = 0,
    blue = 0,
    disagree = 0;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i] > 127,
      g = a[i + 1] > 127;
    if (r) red++;
    if (g) green++;
    if (a[i + 2] > 127) blue++;
    if (
      r !== b[i] > 127 ||
      g !== b[i + 1] > 127 ||
      a[i + 2] > 127 !== b[i + 2] > 127
    )
      disagree++;
  }
  return { red, green, blue, disagree };
}
declare global {
  interface Window {
    fourVrmlComparison?: typeof compare;
  }
}
window.fourVrmlComparison = compare;
