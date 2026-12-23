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
import recording from "./recorded/matcap-default-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Render the same producer material and compare center RGB across capture and gradient variants. */
window.matcapDefaultProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 32, height: 32 });
  const p = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
    idx = new Uint16Array([0, 1, 2, 1, 3, 2]),
    n = new Float32Array(12),
    uv = new Float32Array(8);
  for (let j = 0; j < n.length; j += 3) n.set([0, 0.8, 0.6], j);
  const g = new BufferGeometry({
    positions: p,
    normals: n,
    indices: idx,
    uvs: uv,
  });
  const folded = p.slice();
  folded[2] = 1.3;
  folded[11] = 1.3;
  const flatGeometry = new BufferGeometry({ positions: folded, indices: idx });
  const scene = new Scene(),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  c.position.z = 3;
  const captureBytes = Uint8Array.of(24, 190, 32, 255),
    mapBytes = Uint8Array.of(255, 64, 32, 255);
  const nativeTextures = [captureBytes, mapBytes].map(
    (data) => new Texture({ width: 1, height: 1, data }),
  );
  const textureIds = ["capture", "map"];
  const rows = [];
  try {
    for (const variant of [
      "gradient",
      "paint",
      "tinted-map",
      "displaced",
      "biased",
      "flat",
      "flat-mirrored",
      "flat-back",
    ]) {
      const flat = variant.startsWith("flat");
      const { material } = parseThreeMaterial(r187("material"), {
        resolveTexture: (uuid) => nativeTextures[textureIds.indexOf(uuid)],
      });
      const mesh = new Mesh(flat ? flatGeometry : g, material);
      if (variant === "flat-mirrored") mesh.scale.x = -1;
      if (variant === "flat-back") {
        mesh.rotation.set(0, 1, 0, 0);
      }
      scene.add(mesh);
      for (const roll of [0, Math.PI]) {
        c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        const bytes = new Uint8Array(await renderer.readPixels(target)),
          expected = r187("pixels");
        const offset = 4 * (16 * 32 + 16);
        rows.push([
          ...[bytes, expected].map((image) => [
            ...image.slice(offset, offset + 3),
            image.filter((value, i) => i % 4 === 0 && value > 0).length,
            image[4 * (5 * 32 + 10)],
            image[4 * (27 * 32 + 18)],
          ]),
        ]);
      }
      scene.remove(mesh);
      material.dispose();
    }
    return rows;
  } finally {
    renderer.dispose();
    target.dispose();
    g.dispose();
    flatGeometry.dispose();
    for (const texture of nativeTextures) texture.dispose();
  }
};
document.body.dataset.matcapDefault = "ready";
