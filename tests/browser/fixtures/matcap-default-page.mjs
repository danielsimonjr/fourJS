import * as T from "three";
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

/** Render the same producer material and compare center RGB across capture and gradient variants. */
window.matcapDefaultProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(32, 32),
    target = new RenderTarget({ width: 32, height: 32 });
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
    }),
    rg = new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(p, 3))
      .setAttribute("normal", new T.BufferAttribute(n, 3))
      .setAttribute("uv", new T.BufferAttribute(uv, 2))
      .setIndex(new T.BufferAttribute(idx, 1));
  const folded = p.slice();
  folded[2] = 1.3;
  folded[11] = 1.3;
  const flatGeometry = new BufferGeometry({ positions: folded, indices: idx });
  const flatReference = new T.BufferGeometry()
    .setAttribute("position", new T.BufferAttribute(folded, 3))
    .setIndex(new T.BufferAttribute(idx, 1));
  const scene = new Scene(),
    rs = new T.Scene(),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  c.position.z = rc.position.z = 3;
  const captureBytes = Uint8Array.of(24, 190, 32, 255),
    mapBytes = Uint8Array.of(255, 64, 32, 255);
  const nativeTextures = [captureBytes, mapBytes].map(
    (data) => new Texture({ width: 1, height: 1, data }),
  );
  const threeTextures = [captureBytes, mapBytes].map((data) => {
    const t = new T.DataTexture(data, 1, 1);
    t.needsUpdate = true;
    return t;
  });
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
      const rm = new T.MeshMatcapMaterial({
        flatShading: flat,
        side: flat ? T.DoubleSide : T.FrontSide,
        matcap: variant === "paint" ? threeTextures[0] : null,
        map: variant === "tinted-map" ? threeTextures[1] : null,
        displacementMap: ["displaced", "biased"].includes(variant)
          ? threeTextures[1]
          : null,
        displacementScale: 1.8,
        displacementBias: variant === "biased" ? -1.8 : 0,
        color: variant === "tinted-map" ? 0x88ccff : 0xffffff,
      });
      const { material } = parseThreeMaterial(rm.toJSON(), {
        resolveTexture: (uuid) =>
          nativeTextures[threeTextures.findIndex((t) => t.uuid === uuid)],
      });
      const mesh = new Mesh(flat ? flatGeometry : g, material),
        rmesh = new T.Mesh(flat ? flatReference : rg, rm);
      if (variant === "flat-mirrored") mesh.scale.x = rmesh.scale.x = -1;
      if (variant === "flat-back") {
        mesh.rotation.set(0, 1, 0, 0);
        rmesh.rotation.y = Math.PI;
      }
      scene.add(mesh);
      rs.add(rmesh);
      for (const roll of [0, Math.PI]) {
        c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
        rc.rotation.z = roll;
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const bytes = new Uint8Array(await renderer.readPixels(target)),
          expected = new Uint8Array(32 * 32 * 4);
        ref.readRenderTargetPixels(rt, 0, 0, 32, 32, expected);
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
      rs.remove(rmesh);
      material.dispose();
      rm.dispose();
    }
    return rows;
  } finally {
    renderer.dispose();
    ref.dispose();
    target.dispose();
    rt.dispose();
    g.dispose();
    rg.dispose();
    flatGeometry.dispose();
    flatReference.dispose();
    for (const texture of [...nativeTextures, ...threeTextures])
      texture.dispose();
  }
};
document.body.dataset.matcapDefault = "ready";
