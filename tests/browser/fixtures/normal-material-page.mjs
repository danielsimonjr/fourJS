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
  PerspectiveCamera,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compare authored r187 view normals across projection types, faces, transforms and displacement. */
window.normalMaterialProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(32, 32),
    target = new RenderTarget({ width: 32, height: 32 });
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 1]),
    normals = new Float32Array([
      0, 0.8, 0.6, 0.8, 0, 0.6, 0, 0, 1, 0.6, 0, 0.8,
    ]),
    indices = new Uint16Array([0, 1, 2, 1, 3, 2]),
    uv = new Float32Array(8);
  const g = new BufferGeometry({ positions, normals, indices, uvs: uv });
  const rg = new T.BufferGeometry()
    .setAttribute("position", new T.BufferAttribute(positions, 3))
    .setAttribute("normal", new T.BufferAttribute(normals, 3))
    .setAttribute("uv", new T.BufferAttribute(uv, 2))
    .setIndex(new T.BufferAttribute(indices, 1));
  const bytes = Uint8Array.of(140, 0, 0, 255),
    tex = new Texture({ width: 1, height: 1, data: bytes }),
    rtex = new T.DataTexture(bytes, 1, 1);
  rtex.needsUpdate = true;
  const scene = new Scene(),
    rs = new T.Scene(),
    rows = [];
  try {
    for (const variant of [
      "smooth",
      "flat",
      "back",
      "mirror",
      "displacement",
      "transparent",
    ]) {
      const rm = new T.MeshNormalMaterial({
        flatShading: variant === "flat",
        side: T.DoubleSide,
        opacity: 0.65,
        transparent: variant === "transparent",
        displacementMap: variant === "displacement" ? rtex : null,
        displacementScale: 0.7,
        displacementBias: 0.1,
      });
      const { material } = parseThreeMaterial(rm.toJSON(), {
        resolveTexture: () => tex,
      });
      const mesh = new Mesh(g, material),
        rmesh = new T.Mesh(rg, rm);
      mesh.scale.set(variant === "mirror" ? -0.85 : 0.85, 1.1, 0.7);
      rmesh.scale.set(mesh.scale.x, mesh.scale.y, mesh.scale.z);
      if (variant === "back") {
        mesh.rotation.set(0, 1, 0, 0);
        rmesh.rotation.y = Math.PI;
      }
      scene.add(mesh);
      rs.add(rmesh);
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
        const rc = perspective
          ? new T.PerspectiveCamera(60, 1, 0.1, 10)
          : new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        c.position.z = rc.position.z = 2.5;
        if (perspective) {
          c.setViewOffset(36, 36, 1, 3, 32, 32);
          rc.setViewOffset(36, 36, 1, 3, 32, 32);
        }
        c.rotation.set(0, 0, Math.sin(0.19), Math.cos(0.19));
        rc.rotation.z = 0.38;
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        ref.setClearColor(0, 1);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const native = new Uint8Array(await renderer.readPixels(target)),
          reference = new Uint8Array(32 * 32 * 4);
        ref.readRenderTargetPixels(rt, 0, 0, 32, 32, reference);
        for (const [x, y] of [
          [12, 14],
          [17, 18],
          [14, 20],
        ]) {
          const i = 4 * (y * 32 + x);
          rows.push([
            Array.from(native.slice(i, i + 4)),
            Array.from(reference.slice(i, i + 4)),
          ]);
        }
      }
      scene.remove(mesh);
      rs.remove(rmesh);
      rm.dispose();
      material.dispose();
    }
    return rows;
  } finally {
    renderer.dispose();
    ref.dispose();
    rt.dispose();
    target.dispose();
    g.dispose();
    rg.dispose();
    rtex.dispose();
    tex.dispose();
  }
};
document.body.dataset.normalMaterial = "ready";
