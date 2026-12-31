import * as F from "fourJS/compat/webgpu";
import { VertexNormalsHelper } from "fourJS/compat/addons/helpers/VertexNormalsHelper.js";
import { VertexTangentsHelper } from "fourJS/compat/addons/helpers/VertexTangentsHelper.js";
import { OctreeHelper } from "fourJS/compat/addons/helpers/OctreeHelper.js";
import { Octree } from "fourJS/compat/addons/math/Octree.js";

async function inspectLines(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.WebGLRenderTarget(64, 64);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 3;
  const geometry = new F.BufferGeometry();
  geometry.setAttribute(
    "position",
    new F.Float32BufferAttribute(new Float32Array([-0.8, -0.8, 0]), 3),
  );
  geometry.setAttribute(
    "normal",
    new F.Float32BufferAttribute(new Float32Array([1, 0, 0]), 3),
  );
  geometry.setAttribute(
    "tangent",
    new F.Float32BufferAttribute(new Float32Array([0, 1, 0, -1]), 4),
  );
  const source = new F.Points(geometry);
  const normal = new VertexNormalsHelper(source, 0.6);
  const tangent = new VertexTangentsHelper(source, 0.6);
  const tree = new OctreeHelper(
    new Octree(
      new F.Box3(new F.Vector3(0.2, 0.2, -0.1), new F.Vector3(0.8, 0.8, 0.1)),
    ),
  );
  const scene = new F.Scene().add(normal, tangent, tree);
  async function draw() {
    renderer.render(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      0,
      64,
      64,
    );
    let red = 0,
      cyan = 0,
      yellow = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i] > 200,
        g = pixels[i + 1] > 200,
        b = pixels[i + 2] > 200;
      if (r && !g && !b) red++;
      if (!r && g && b) cyan++;
      if (r && g && !b) yellow++;
    }
    return { red, cyan, yellow };
  }
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const before = await draw();
    source.position.x = 4;
    normal.update();
    tangent.update();
    tree.octree.clear();
    tree.update();
    return { before, after: await draw() };
  } finally {
    normal.dispose();
    tangent.dispose();
    tree.dispose();
    source.dispose();
    source.material.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    inspectLines: typeof inspectLines;
  }
}
window.inspectLines = inspectLines;
document.body.dataset.inspection = "ready";
