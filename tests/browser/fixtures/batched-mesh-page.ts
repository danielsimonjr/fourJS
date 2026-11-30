import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  BatchedMesh,
  RenderTarget,
  createRenderStatistics,
  resetRenderStatistics,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads overlapping colored shapes in two opposing viewports from one batch draw per camera. */
export async function probeBatchedMesh(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(32, 16);
  const target = new RenderTarget({ width: 32, height: 16 }),
    material = new UnlitMaterial({
      side: "double",
      forceSinglePass: true,
      transparent: true,
      vertexColors: true,
      depthWrite: false,
    }),
    batch = new BatchedMesh(material);
  const square = planeGeometry({ width: 1.5, height: 1.5 }),
    triangle = new BufferGeometry({
      positions: Float32Array.of(-0.75, -0.75, 0, 0.75, -0.75, 0, 0, 0.75, 0),
    });
  square.normals = undefined;
  square.uvs = undefined;
  square.colors = Float32Array.from(
    { length: square.vertexCount * 4 },
    (_, i) => [1, 0, 0, 0.5][i % 4],
  );
  triangle.colors = Float32Array.from(
    { length: triangle.vertexCount * 4 },
    (_, i) => [0, 0, 1, 0.5][i % 4],
  );
  const a = batch.addInstance(batch.addGeometry(square)),
    b = batch.addInstance(batch.addGeometry(triangle));
  batch.setMatrixAt(a, new Matrix4().makeTranslation(0, 0, -0.3));
  batch.setMatrixAt(b, new Matrix4().makeTranslation(0, 0, 0.3));
  const scene = new Scene(),
    camera = () =>
      new OrthographicCamera({
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.01,
        far: 10,
      }),
    front = camera(),
    back = camera();
  front.position.z = 2;
  back.position.z = -2;
  back.lookAt(new Vector3());
  scene.add(front, back, batch);
  resolveWorldTransforms(scene);
  const views = [front, back].map((c, i) => ({
    ...createFullscreenViewport(c),
    x: i * 0.5,
    width: 0.5,
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  }));
  const statistics = createRenderStatistics();
  renderer.statistics = statistics;
  async function draw() {
    resetRenderStatistics(statistics);
    renderer.render(scene, views, undefined, target);
    const data = new Uint8Array(await renderer.readPixels(target));
    return {
      samples: [8, 24].map((x) =>
        Array.from(data.slice(4 * (8 * 32 + x), 4 * (8 * 32 + x) + 3)),
      ),
      draws: statistics.drawCalls,
      triangles: statistics.triangles,
    };
  }
  try {
    const sorted = await draw();
    batch.setVisibleAt(b, false);
    const hidden = await draw();
    batch.setVisibleAt(b, true);
    batch.setDrawRangeAt(a, 0, 0);
    const ranged = await draw();
    batch.setDrawRangeAt(a, 0, 6);
    batch.setMatrixAt(b, new Matrix4().makeTranslation(4, 0, 0.3));
    const moved = await draw();
    material.vertexColors = false;
    batch.setColorAt(a, [0, 1, 0, 1]);
    batch.perObjectFrustumCulled = true;
    const tinted = await draw();
    return { sorted, hidden, ranged, moved, tinted };
  } finally {
    batch.dispose();
    material.dispose();
    square.dispose();
    triangle.dispose();
    target.dispose();
    renderer.dispose();
  }
}
