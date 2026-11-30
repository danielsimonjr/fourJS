import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  queryBoundsVisibility as glQuery,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  queryBoundsVisibility as gpuQuery,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

export async function probeBoundsVisibility(
  backend: "webgpu" | "webgl",
  reversedDepthBuffer = false,
) {
  const canvas = document.createElement("canvas");
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 });
  const geometry = planeGeometry({ width: 1, height: 1 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const scene = new Scene(),
    wall = new Mesh(geometry, material);
  scene.add(wall);
  const box = (left: number, right: number, near: number, far: number) =>
    new Box3(new Vector3(left, -0.05, -far), new Vector3(right, 0.05, -near));
  try {
    const results = [];
    for (const camera of [
      new OrthographicCamera({
        left: -2,
        right: 2,
        bottom: -2,
        top: 2,
        near: 0.5,
        far: 12,
      }),
      new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: 0.5,
        far: 12,
      }),
    ]) {
      scene.add(camera);
      camera.updateProjectionMatrix();
      wall.position.set(0, 0, -2);
      resolveWorldTransforms(scene);
      const render = () =>
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
      render();
      const projection = new Matrix4()
        .copy(camera.projectionMatrix)
        .multiply(camera.viewMatrix);
      const query = (boxes: Box3[]) =>
        renderer instanceof WebglRenderer
          ? glQuery(renderer, target, projection, boxes)
          : gpuQuery(renderer, target, projection, boxes);
      const boxes = [
        box(-0.05, 0.05, 1, 1.25),
        box(-0.05, 0.05, 3, 3.25),
        box(1.1, 1.4, 3, 3.25),
        box(0.2, 1.4, 3, 3.25),
        box(10, 11, 3, 3.25),
        box(-0.1, 0.1, 0.25, 1),
      ];
      const before = new Uint8Array(await renderer.readPixels(target));
      const [first, second] = await Promise.all([query(boxes), query(boxes)]);
      const after = new Uint8Array(await renderer.readPixels(target));
      wall.position.set(10, 0, -2);
      resolveWorldTransforms(scene);
      render();
      results.push({
        first,
        second,
        preserved: before.every((b, i) => b === after[i]),
        uncovered: await query([boxes[1]]),
      });
      scene.remove(camera);
    }
    return results;
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
}
