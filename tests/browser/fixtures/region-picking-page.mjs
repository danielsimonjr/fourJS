import { planeGeometry } from "@fourjs/geometry";
import { Rectangle2 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import * as gl from "@fourjs/render-webgl";
import * as gpu from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  resolveWorldTransforms,
} from "@fourjs/scene";

window.regionPicking = async (isGpu) => {
  const backend = isGpu ? gpu : gl;
  backend.registerPickingPipeline();
  const renderer = isGpu ? new gpu.WebgpuRenderer() : new gl.WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(96, 80);
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  camera.updateProjectionMatrix();
  const viewport = { id: "offset", camera, x: 17, y: 9, width: 64, height: 64 };
  const scene = new Scene();
  scene.add(camera);
  const material = new UnlitMaterial();
  const geometry = planeGeometry({ width: 1, height: 1 });
  // Traversal order differs from bottom-up scan order. The rightmost plane
  // completely covers the fourth one, so its occluded ID must never appear.
  const meshes = [
    [-1, 1, 0],
    [1, -1, 1],
    [-1, -1, 0],
    [1, -1, 0],
  ].map(([x, y, z]) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  });
  const picker = renderer.createPickingService();
  try {
    resolveWorldTransforms(scene);
    picker.update(scene, viewport);
    const read = async (x, y, w, h) => {
      const { frame, nodeIds } = await picker.pickRegion({
        viewport,
        region: new Rectangle2(x, y, w, h),
      });
      return [
        frame,
        ...nodeIds.map((id) => meshes.findIndex((m) => m.id === id)),
      ];
    };
    const reads = [
      read(0, 0, 64, 64),
      read(8, 8, 41, 9),
      read(16, 48, 1, 1),
      read(32, 32, 2, 2),
    ];
    picker.update(new Scene(), viewport);
    return await Promise.all([...reads, read(0, 0, 64, 64)]);
  } finally {
    picker.dispose();
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
};
document.body.dataset.regionPicking = "ready";
