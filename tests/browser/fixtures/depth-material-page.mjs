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

/** Render upstream and native authored depth materials into matching linear byte targets. */
window.depthMaterialProbe = async (gpu, masked = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer(),
    target = new RenderTarget({ width: 24, height: 24 }),
    rt = new T.WebGLRenderTarget(24, 24);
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
    }),
    rg = new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(pos, 3))
      .setAttribute("normal", new T.BufferAttribute(normals, 3))
      .setAttribute("uv", new T.BufferAttribute(uv, 2))
      .setAttribute("uv1", new T.BufferAttribute(uv1, 2))
      .setIndex(new T.BufferAttribute(indices, 1));
  const bytes = Uint8Array.of(127, 0, 0, 255),
    tex = new Texture({ width: 1, height: 1, data: bytes }),
    rtex = new T.DataTexture(bytes, 1, 1);
  rtex.needsUpdate = true;
  const maps = [
    Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 150, 0, 0, 0, 255),
    Uint8Array.of(0, 255, 0, 0, 0, 180, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0),
  ].map((data) => {
    const source = new T.DataTexture(data, 4, 1);
    source.needsUpdate = true;
    return {
      source,
      native: new Texture({ width: 4, height: 1, data, filter: "nearest" }),
    };
  });
  maps[1].source.channel = 1;
  maps[1].source.repeat.x = -1;
  maps[1].source.offset.x = 1;
  const scene = new Scene(),
    rs = new T.Scene(),
    rows = [];
  try {
    for (const packing of [
      T.BasicDepthPacking,
      T.RGBADepthPacking,
      T.RGBDepthPacking,
      T.RGDepthPacking,
    ]) {
      for (const variant of masked
        ? ["cutoff", "hash", "both", "inactive"]
        : ["near", "middle", "far", "displacement", "perspective"]) {
        const rm = new T.MeshDepthMaterial({
          depthPacking: packing,
          opacity: 0.75,
          map: masked ? maps[0].source : null,
          alphaMap: masked ? maps[1].source : null,
          alphaTest: variant === "cutoff" || variant === "both" ? 0.5 : 0,
          alphaHash: variant === "hash" || variant === "both",
          displacementMap: variant === "displacement" ? rtex : null,
          displacementScale: 0.93,
          displacementBias: 0.21,
        });
        const { material } = parseThreeMaterial(rm.toJSON(), {
          resolveTexture: (uuid) =>
            maps.find((m) => m.source.uuid === uuid)?.native ?? tex,
        });
        const mesh = new Mesh(g, material),
          rmesh = new T.Mesh(rg, rm);
        const z = variant === "near" ? 1 : variant === "far" ? 5 : 3.12345;
        mesh.position.z = rmesh.position.z = -z;
        scene.add(mesh);
        rs.add(rmesh);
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
        const rc =
          variant === "perspective"
            ? new T.PerspectiveCamera(60, 1, 1, 5)
            : new T.OrthographicCamera(-1, 1, 1, -1, 1, 5);
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [1, 0, 1, 1] }],
          undefined,
          target,
        );
        ref.setClearColor(0xff00ff, 1);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const rgba = new Uint8Array(await renderer.readPixels(target)),
          reference = new Uint8Array(24 * 24 * 4);
        ref.readRenderTargetPixels(rt, 0, 0, 24, 24, reference);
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
        rs.remove(rmesh);
        material.dispose();
        rm.dispose();
      }
    }
    return rows;
  } finally {
    for (const m of maps) {
      m.source.dispose();
      m.native.dispose();
    }
    tex.dispose();
    rtex.dispose();
    g.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.depthMaterial = "ready";
