import { parseThreeMaterial } from "fourJS";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/distance-material-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare to recorded MeshDistanceMaterial pixels with the point-light uniform source selected by WebGLShadowMap. */
window.distanceMaterialProbe = async (gpu, displaced = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${displaced ? "displaced" : "masked"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 32, height: 32 });
  const p = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
    idx = new Uint16Array([0, 1, 2, 1, 3, 2]),
    uv = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  const normals = Float32Array.from(
    { length: 12 },
    (_, i) => [1.2, 0, 1.6][i % 3],
  );
  const uv1 = Float32Array.from([1, 0, 0, 0, 1, 1, 0, 1]);
  const g = new BufferGeometry({
    positions: p,
    indices: idx,
    uvs: uv,
    uvs1: uv1,
    normals,
  });
  const scene = new Scene(),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  c.position.z = 4;
  const bytes = Uint8Array.of(255, 0, 255, 255, 0, 255, 0, 0),
    native = new Texture({
      width: 2,
      height: 1,
      data: bytes,
      filter: "nearest",
    });
  const heights = Uint8Array.of(12, 128, 222, 0, 240, 0, 11, 255),
    nativeHeight = new Texture({
      width: 2,
      height: 1,
      data: heights,
      filter: "nearest",
    });
  const source = r187("source");
  const { material } = parseThreeMaterial(source.material, {
    resolveTexture: (uuid) =>
      uuid === source.displacement ? nativeHeight : native,
  });
  const mesh = new Mesh(g, material);
  scene.add(mesh);
  const rows = [];
  try {
    for (const [xyz, range, height] of displaced
      ? [
          [[0, 0, 1], [0, 2], 0],
          [[0, 0, 1], [0, 2], 1],
          [[0, 0, 1], [0, 2], 2],
        ]
      : [
          [[0, 0, 0], [0.5, 2], 0],
          [[1, 0, 1], [0, 2], 0],
          [[1, 0, 1], [0, 2], 1],
          [[0, 0, 4], [0, 1], 0],
        ]) {
      material.setUniform("referencePosition", xyz);
      material.setUniform("distanceRange", range);
      if (displaced) {
        const factors = [
          [0, 0],
          [1, -0.15],
          [-0.75, 0.4],
        ][height];
        material.setUniform("displacement", factors);
      }
      mesh.position.set(0, 0, displaced ? 0 : height);
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 1, 1] }],
        undefined,
        target,
      );
      const a = new Uint8Array(await renderer.readPixels(target));
      const sample = (v) =>
        (displaced
          ? Array.from({ length: 32 }, (_, i) => i)
          : [5, 17, 27]
        ).flatMap((x) =>
          Array.from(v.slice(4 * (32 * 16 + x), 4 * (32 * 16 + x) + 4)),
        );
      const expected = r187("samples");
      rows.push([sample(a), expected]);
    }
    return rows;
  } finally {
    renderer.dispose();
    target.dispose();
    nativeHeight.dispose();
    native.dispose();
    material.dispose();
    g.dispose();
  }
};
document.body.dataset.distanceMaterial = "ready";
