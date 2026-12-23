import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/flat-shading-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare both sides of a folded indexed quad, with a shared +Z normal stream. */
window.flatShadingProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 32, height: 32 });
  const positions = new Float32Array([
    -1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 1.5,
  ]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const geometry = new BufferGeometry({ positions, normals, indices }),
    original = geometry.positions.slice();
  const material = new StandardMaterial({
    side: "double",
    roughness: 1,
    ior: 1,
  });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 20,
    });
  camera.position.set(0, 0, 5);
  const angle = 0.9,
    light = new DirectionalLight({ intensity: 0.7 });
  light.transform.rotation.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
  scene.ambientLight.fill(0);
  scene.add(camera, light, new Mesh(geometry, material));
  const rows = [];
  try {
    for (const phase of [
      "smooth",
      "flat",
      "reversed",
      "no-normals",
      "restored",
    ]) {
      material.flatShading = phase !== "smooth" && phase !== "restored";
      if (phase === "reversed") {
        for (let i = 0; i < indices.length; i += 3)
          [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
        geometry.markDirty();
      }
      if (phase === "no-normals") {
        geometry.normals = undefined;
      }
      if (phase === "restored") {
        geometry.normals = normals;
        for (let i = 0; i < indices.length; i += 3)
          [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
        geometry.markDirty();
      }
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const native = new Uint8Array(await renderer.readPixels(target)),
        expected = new Uint8Array(32 * 32 * 4);
      expected.set(r187("expected"));
      const samples = (bytes) =>
        [
          [5, 5],
          [25, 25],
        ].map(([x, y]) => bytes[(y * 32 + x) * 4]);
      rows.push({
        phase,
        native: samples(native),
        reference: samples(expected),
      });
    }
    if (!geometry.positions.every((v, i) => v === original[i]))
      throw Error("Geometry was mutated");
    return rows;
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
};
document.body.dataset.flatShading = "ready";
