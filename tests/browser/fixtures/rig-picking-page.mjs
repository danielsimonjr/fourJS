import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import * as gl from "@fourjs/render-webgl";
import * as gpu from "@fourjs/render-webgpu";
import {
  Bone,
  Skeleton,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

// All three planes share their bind pose. Only the final joint translates
// each to a separate column. Joint 512 starts on texture row two.
window.rigPicking = async (isGpu) => {
  const backend = isGpu ? gpu : gl;
  backend.registerPickingPipeline();
  const renderer = isGpu ? new gpu.WebgpuRenderer() : new gl.WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(128, 32);
  const picker = renderer.createPickingService();
  const camera = new OrthographicCamera({
    left: -4,
    right: 4,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  camera.updateProjectionMatrix();
  const scene = new Scene();
  scene.add(camera);
  const view = createFullscreenViewport(camera);
  const material = new UnlitMaterial();
  const rigs = [513, 1, 49].map((size, index) => {
    const g = planeGeometry({ width: 1, height: 1 });
    g.joints = new Uint16Array(4 * g.vertexCount).fill(size - 1);
    const weights = new Float32Array(4 * g.vertexCount);
    for (let i = 0; i < g.vertexCount; i++) weights[4 * i] = 1;
    g.weights = weights;
    const mesh = new Mesh(g, material);
    if (size > 1) mesh.skinningMode = "texture";
    const bones = Array.from({ length: size }, () => new Bone());
    for (const bone of bones) mesh.add(bone);
    mesh.skeleton = new Skeleton(bones);
    mesh.renderOrder = index;
    scene.add(mesh);
    return { mesh, tip: bones.at(-1) };
  });
  const hits = [];
  try {
    for (const sign of [1, -1]) {
      rigs.forEach(({ tip }, i) => {
        tip.position.set(sign * [-3, 1, 3][i], 0, 0);
      });
      resolveWorldTransforms(scene);
      picker.update(scene, view);
      for (const x of [-3, -1, 0, 1, 3]) {
        const { nodeId } = await picker.pick({
          viewport: view,
          ndcX: x / 4,
          ndcY: 0,
        });
        hits.push(rigs.findIndex(({ mesh }) => mesh.id === nodeId));
      }
    }
    return hits;
  } finally {
    picker.dispose();
    for (const { mesh } of rigs) mesh.geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
};
document.body.dataset.rigPicking = "ready";
