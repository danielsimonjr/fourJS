import * as T from "three";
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

/** Compare both sides of a folded indexed quad, with a shared +Z normal stream. */
window.flatShadingProbe = async (gpu) => {
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 32, height: 32 }),
    ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(32, 32);
  const positions = new Float32Array([
    -1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 1.5,
  ]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const geometry = new BufferGeometry({ positions, normals, indices }),
    original = geometry.positions.slice();
  const rg = new T.BufferGeometry()
    .setAttribute("position", new T.BufferAttribute(positions, 3))
    .setAttribute("normal", new T.BufferAttribute(normals, 3))
    .setIndex(new T.BufferAttribute(indices, 1));
  const material = new StandardMaterial({
    side: "double",
    roughness: 1,
    ior: 1,
  });
  const rm = new T.MeshPhysicalMaterial({
    side: T.DoubleSide,
    roughness: 1,
    ior: 1,
  });
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 20,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  camera.position.set(0, 0, 5);
  rc.position.z = 5;
  const angle = 0.9,
    light = new DirectionalLight({ intensity: 0.7 }),
    rl = new T.DirectionalLight(0xffffff, 0.7 * Math.PI);
  light.transform.rotation.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
  rl.position.set(Math.sin(angle), 0, Math.cos(angle));
  scene.ambientLight.fill(0);
  scene.add(camera, light, new Mesh(geometry, material));
  rs.add(rl, new T.Mesh(rg, rm));
  const rows = [];
  try {
    for (const phase of [
      "smooth",
      "flat",
      "reversed",
      "no-normals",
      "restored",
    ]) {
      material.flatShading = rm.flatShading =
        phase !== "smooth" && phase !== "restored";
      rm.needsUpdate = true;
      if (phase === "reversed") {
        for (let i = 0; i < indices.length; i += 3)
          [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
        geometry.markDirty();
        rg.index.needsUpdate = true;
      }
      if (phase === "no-normals") {
        geometry.normals = undefined;
        rg.deleteAttribute("normal");
      }
      if (phase === "restored") {
        geometry.normals = normals;
        rg.setAttribute("normal", new T.BufferAttribute(normals, 3));
        for (let i = 0; i < indices.length; i += 3)
          [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
        geometry.markDirty();
        rg.index.needsUpdate = true;
      }
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      ref.setRenderTarget(rt);
      ref.render(rs, rc);
      const native = new Uint8Array(await renderer.readPixels(target)),
        expected = new Uint8Array(32 * 32 * 4);
      ref.readRenderTargetPixels(rt, 0, 0, 32, 32, expected);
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
    ref.dispose();
    rt.dispose();
    rg.dispose();
    rm.dispose();
  }
};
document.body.dataset.flatShading = "ready";
