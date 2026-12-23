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
  PerspectiveCamera,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/depth-material-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Draws r187's exported depth materials into linear byte targets, beside the pixels recorded from r187. */
window.depthMaterialProbe = async (gpu, masked = false) => {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${masked}`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 24, height: 24 });
  const pos = Float32Array.of(-2, -2, 0, 2, -2, 0, -2, 2, 0, 2, 2, 0),
    indices = Uint16Array.of(0, 1, 2, 1, 3, 2),
    normals = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1),
    uv = Float32Array.of(-0.5, 0, 1.5, 0, -0.5, 1, 1.5, 1),
    uv1 = Float32Array.of(1.5, 0, -0.5, 0, 1.5, 1, -0.5, 1);
  const g = new BufferGeometry({
    positions: pos,
    indices,
    normals,
    uvs: uv,
    uvs1: uv1,
  });
  const bytes = Uint8Array.of(127, 0, 0, 255),
    tex = new Texture({ width: 1, height: 1, data: bytes });
  const mapData = [
    Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 150, 0, 0, 0, 255),
    Uint8Array.of(0, 255, 0, 0, 0, 180, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0),
  ];
  const maps = mapData.map(
    (data) => new Texture({ width: 4, height: 1, data, filter: "nearest" }),
  );
  const uuids = r187("map uuids");
  const scene = new Scene(),
    rows = [];
  try {
    for (const packing of ["Basic", "RGBA", "RGB", "RG"]) {
      for (const variant of masked
        ? ["cutoff", "hash", "both", "inactive"]
        : ["near", "middle", "far", "displacement", "perspective"]) {
        const json = r187(`${packing} ${variant} material`);
        const { material } = parseThreeMaterial(json, {
          resolveTexture: (uuid) => maps[uuids.indexOf(uuid)] ?? tex,
        });
        const mesh = new Mesh(g, material);
        const z = variant === "near" ? 1 : variant === "far" ? 5 : 3.12345;
        mesh.position.z = -z;
        scene.add(mesh);
        const c =
          variant === "perspective"
            ? new PerspectiveCamera({
                fieldOfView: Math.PI / 3,
                aspect: 1,
                near: 1,
                far: 5,
              })
            : new OrthographicCamera({
                left: -1,
                right: 1,
                top: 1,
                bottom: -1,
                near: 1,
                far: 5,
              });
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [1, 0, 1, 1] }],
          undefined,
          target,
        );
        const rgba = new Uint8Array(await renderer.readPixels(target));
        const reference = r187(`${packing} ${variant} pixels`);
        rows.push(
          [rgba, reference].map((image) => {
            const index = 4 * (24 * 12 + (masked ? 21 : 12));
            const color = Array.from(image.slice(index, index + 4));
            if (masked) {
              const counts = [0, 0, 0, 0];
              for (let i = 0; i < 24 * 24; i++)
                if (image[4 * i] !== 255 || image[4 * i + 2] !== 255)
                  counts[Math.floor((i % 24) / 6)]++;
              color.push(...counts);
            }
            return color;
          }),
        );
        scene.remove(mesh);
        material.dispose();
      }
    }
    return rows;
  } finally {
    for (const map of maps) map.dispose();
    tex.dispose();
    g.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.depthMaterial = "ready";
