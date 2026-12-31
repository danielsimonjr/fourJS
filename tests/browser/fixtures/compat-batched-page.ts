import { createRenderStatistics } from "@fourjs/render";
import * as F from "fourJS/compat/webgpu";

/** Two different geometries, three poses and one native draw. */
async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const stats = createRenderStatistics();
  renderer.native.statistics = stats;
  const camera = new F.OrthographicCamera(-2, 2, 0.5, -0.5, 0.1, 10);
  camera.position.z = 2;
  const target = new F.RenderTarget(32, 8);
  const scene = new F.Scene();
  const material = new F.MeshBasicMaterial();
  const plane = new F.PlaneGeometry(0.75, 0.9);
  const triangle = plane.clone().setIndex([0, 2, 1]);
  const sample = async () => {
    stats.drawCalls = stats.triangles = 0;
    renderer.render(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      4,
      32,
      1,
    );
    return {
      draws: stats.drawCalls,
      triangles: stats.triangles,
      pixels: [4, 12, 20, 28].map((x) =>
        Array.from(pixels.slice(4 * x, 4 * x + 3)),
      ),
    };
  };
  const run = async (indexed: boolean) => {
    const mesh = new F.BatchedMesh(3, 12, 12, material);
    const left = indexed ? plane : plane.toNonIndexed(),
      middle = indexed ? triangle : triangle.toNonIndexed();
    try {
      const square = mesh.addGeometry(left),
        half = mesh.addGeometry(middle);
      const a = mesh.addInstance(square),
        b = mesh.addInstance(half),
        c = mesh.addInstance(square);
      mesh.position.x = 0.5;
      mesh
        .setMatrixAt(a, new F.Matrix4().makeTranslation(-2, 0, 0))
        .setColorAt(a, new F.Color(0xff0000));
      mesh
        .setMatrixAt(b, new F.Matrix4().makeTranslation(-0.85, -0.15, 0))
        .setColorAt(b, new F.Color(0x00ff00));
      mesh.setMatrixAt(c, new F.Matrix4()).setColorAt(c, new F.Color(0x0000ff));
      scene.add(mesh);
      const all = await sample();
      mesh
        .setVisibleAt(a, false)
        .setGeometryIdAt(b, square)
        .setMatrixAt(c, new F.Matrix4().makeTranslation(1, 0, 0));
      const edited = await sample();
      mesh.deleteInstance(b).deleteInstance(c);
      const fresh = mesh.addInstance(square);
      mesh.setMatrixAt(fresh, new F.Matrix4());
      const reused = await sample();
      mesh.setMatrixAt(fresh, new F.Matrix4().makeTranslation(6, 0, 0));
      const culled = await sample();
      return { all, edited, reused, culled };
    } finally {
      scene.remove(mesh);
      mesh.dispose();
      if (!indexed) {
        left.dispose();
        middle.dispose();
      }
    }
  };
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    return [await run(true), await run(false)];
  } finally {
    triangle.dispose();
    plane.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    probeBatchedMesh: typeof draw;
  }
}
window.probeBatchedMesh = draw;
document.body.dataset.compatBatched = "ready";
