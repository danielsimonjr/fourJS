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
import recording from "./recorded/normal-material-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare with recorded r187 view normals across projection types, faces, transforms and displacement. */
window.normalMaterialProbe = async (gpu, matcap = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${matcap ? "matcap" : "normal"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 32, height: 32 });
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 1]),
    normals = new Float32Array([
      0, 0.8, 0.6, 0.8, 0, 0.6, 0, 0, 1, 0.6, 0, 0.8,
    ]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]),
    uv = new Float32Array(8),
    uv1 = Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1);
  const g = new BufferGeometry({
    positions,
    normals,
    indices,
    uvs: uv,
    uvs1: uv1,
  });
  const tangentNormals = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
  const tangents = Float32Array.of(
    0,
    1,
    0,
    -1,
    0,
    1,
    0,
    -1,
    0,
    1,
    0,
    -1,
    0,
    1,
    0,
    -1,
  );
  const authored = new BufferGeometry({
    positions,
    indices,
    normals: tangentNormals,
    tangents,
    uvs1: uv1,
  });
  const bytes = Uint8Array.of(140, 0, 0, 255),
    tex = new Texture({ width: 1, height: 1, data: bytes });
  const mapBytes = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      mapBytes.set([48 + 9 * x, 56 + 8 * y, 232, 255], 4 * (16 * y + x));
  const map = new Texture({
    width: 16,
    height: 16,
    data: mapBytes,
    filter: "linear",
  });
  const captureBytes = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      captureBytes.set([x * 17, y * 17, 128, 255], 4 * (16 * y + x));
  const capture = new Texture({
    width: 16,
    height: 16,
    data: captureBytes,
    filter: "linear",
  });
  const scene = new Scene(),
    rows = [];
  try {
    for (const variant of [
      "smooth",
      "flat",
      "back",
      "mirror",
      "displacement",
      "transparent",
      "tangent",
      "object",
      "bump",
      "flat-bump",
      "both",
      "authored",
      "back-bump",
      "back-normal",
    ]) {
      const source = r187("source");
      const { material } = parseThreeMaterial(source.material, {
        resolveTexture: (uuid) =>
          uuid === source.capture ? capture : uuid === source.map ? map : tex,
      });
      const mesh = new Mesh(variant === "authored" ? authored : g, material);
      mesh.scale.set(variant === "mirror" ? -0.85 : 0.85, 1.1, 0.7);
      if (variant.startsWith("back")) {
        mesh.rotation.set(0, 1, 0, 0);
      }
      scene.add(mesh);
      for (const perspective of [false, true]) {
        const c = perspective
          ? new PerspectiveCamera({
              fieldOfView: Math.PI / 3,
              aspect: 1,
              near: 0.1,
              far: 10,
            })
          : new OrthographicCamera({
              left: -1,
              right: 1,
              top: 1,
              bottom: -1,
              near: 0.1,
              far: 10,
            });
        c.position.z = 2.5;
        if (perspective) {
          c.setViewOffset(36, 36, 1, 3, 32, 32);
        }
        c.rotation.set(0, 0, Math.sin(0.19), Math.cos(0.19));
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        const native = new Uint8Array(await renderer.readPixels(target));
        for (const [x, y] of [
          [12, 14],
          [17, 18],
          [14, 20],
        ]) {
          const i = 4 * (y * 32 + x);
          const expected = r187("pixel");
          rows.push([Array.from(native.slice(i, i + 4)), expected]);
        }
      }
      scene.remove(mesh);
      material.dispose();
    }
    return rows;
  } finally {
    renderer.dispose();
    target.dispose();
    g.dispose();
    authored.dispose();
    capture.dispose();
    map.dispose();
    tex.dispose();
  }
};
document.body.dataset.normalMaterial = "ready";
