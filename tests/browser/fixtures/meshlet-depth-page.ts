import {
  BufferGeometry,
  buildMeshletLODs,
  planeGeometry,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebgpuMeshletDraw, WebgpuDepthPyramid } from "fourJS";

/** Renders occluders and candidates into separate targets so the color samples witness GPU rejection. */
export async function probeMeshletDepth(reversedDepthBuffer = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 65;
  canvas.height = 33;
  const r = new WebgpuRenderer();
  await r.initialize({ canvas, reversedDepthBuffer });
  r.resize(65, 33);
  const depth = new RenderTarget({ width: 65, height: 33, depthTexture: true }),
    out = new RenderTarget({ width: 65, height: 33 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 5,
  });
  camera.position.set(0, 0, 2);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    g = planeGeometry({ width: 1, height: 2 });
  const wall = new Mesh(g, red),
    blockers = new Scene();
  blockers.add(wall);
  const triangles = new BufferGeometry({
    positions: Float32Array.from(
      [-0.5, 0.5].flatMap((x) => [
        x - 0.11,
        -0.1,
        0,
        x + 0.11,
        -0.1,
        0,
        x,
        0.12,
        0,
      ]),
    ),
  });
  const data = buildMeshletLODs(triangles, { maxTriangles: 1, ratios: [1] }),
    draw = new WebgpuMeshletDraw(r, data, red),
    pyramid = new WebgpuDepthPyramid(r, depth);
  const visible = new Scene();
  visible.add(draw.mesh);
  const render = async () => {
    draw.update(camera, 33, { occlusion: pyramid });
    resolveWorldTransforms(visible);
    r.render(visible, [view], undefined, out);
    const pixels = new Uint8Array(await r.readPixels(out));
    return [16, 48].map((x) => pixels[4 * (16 * 65 + x)]);
  };
  const capture = (x: number, z: number) => {
    wall.position.set(x, 0, z);
    resolveWorldTransforms(blockers);
    r.render(blockers, [view], undefined, depth);
    pyramid.capture(camera);
  };
  try {
    const before = await render();
    capture(-0.5, 0.6);
    const left = await render();
    const depths = new Float32Array(await r.readComputeBuffer(pyramid.storage));
    let width = 65,
      height = 33,
      stride = pyramid.stride,
      offset = 0,
      levels = 0;
    while (width > 1 || height > 1) {
      const next = offset + stride * height,
        w = Math.ceil(width / 2),
        h = Math.ceil(height / 2);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const x0 = x * 2,
            x1 = Math.min(x0 + 1, width - 1),
            top = offset + y * 2 * stride,
            bottom = offset + Math.min(y * 2 + 1, height - 1) * stride;
          if (
            depths[next + y * w + x] !==
            (reversedDepthBuffer ? Math.min : Math.max)(
              depths[top + x0],
              depths[top + x1],
              depths[bottom + x0],
              depths[bottom + x1],
            )
          )
            throw new Error("Invalid depth reduction at mip " + (levels + 1));
        }
      offset = next;
      width = w;
      height = h;
      stride = w;
      levels++;
    }
    if (
      levels !== 7 ||
      (reversedDepthBuffer
        ? depths[16 * 128 + 16] <= depths[16 * 128 + 48]
        : depths[16 * 128 + 16] >= depths[16 * 128 + 48])
    )
      throw new Error(
        "Depth probe did not cover the left occluder and right background.",
      );
    capture(0.5, 0.6);
    const right = await render();
    capture(-0.5, -0.8);
    const behind = await render();
    capture(-0.5, 0.6);
    camera.position.set(0.01, 0, 2);
    return [before, left, right, behind, await render()];
  } finally {
    draw.dispose();
    pyramid.dispose();
    triangles.dispose();
    data.geometry.dispose();
    g.dispose();
    red.dispose();
    depth.dispose();
    out.dispose();
    r.dispose();
  }
}
