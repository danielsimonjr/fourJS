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

/** Compare to MeshDistanceMaterial with the point-light uniform source selected by WebGLShadowMap. */
window.distanceMaterialProbe = async (gpu, displaced = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(32, 32),
    target = new RenderTarget({ width: 32, height: 32 });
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
    }),
    rg = new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(p, 3))
      .setAttribute("normal", new T.BufferAttribute(normals, 3))
      .setAttribute("uv1", new T.BufferAttribute(uv1, 2))
      .setAttribute("uv", new T.BufferAttribute(uv, 2))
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
  c.position.z = rc.position.z = 4;
  const bytes = Uint8Array.of(255, 0, 255, 255, 0, 255, 0, 0),
    alpha = new T.DataTexture(bytes, 2, 1),
    native = new Texture({
      width: 2,
      height: 1,
      data: bytes,
      filter: "nearest",
    });
  const heights = Uint8Array.of(12, 128, 222, 0, 240, 0, 11, 255),
    displacement = new T.DataTexture(heights, 2, 1),
    nativeHeight = new Texture({
      width: 2,
      height: 1,
      data: heights,
      filter: "nearest",
    });
  displacement.channel = 1;
  displacement.repeat.x = 0.5;
  displacement.offset.x = 0.125;
  displacement.needsUpdate = true;
  alpha.needsUpdate = true;
  ref.setClearColor(0x0000ff, 1);
  const rm = new T.MeshDistanceMaterial(
      displaced
        ? {
            displacementMap: displacement,
            displacementScale: 1,
            displacementBias: -0.15,
          }
        : { alphaMap: alpha, alphaTest: 0.5 },
    ),
    point = new T.PointLight();
  // r187's shadow map sets the per-material light here before drawing actual distance materials.
  ref.properties.get(rm).light = point;
  const { material } = parseThreeMaterial(rm.toJSON(), {
    resolveTexture: (uuid) =>
      uuid === displacement.uuid ? nativeHeight : native,
  });
  const mesh = new Mesh(g, material),
    rMesh = new T.Mesh(rg, rm);
  scene.add(mesh);
  rs.add(rMesh);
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
      point.position.set(...xyz);
      point.updateMatrixWorld();
      [point.shadow.camera.near, point.shadow.camera.far] = range;
      material.setUniform("referencePosition", xyz);
      material.setUniform("distanceRange", range);
      if (displaced) {
        const factors = [
          [0, 0],
          [1, -0.15],
          [-0.75, 0.4],
        ][height];
        material.setUniform("displacement", factors);
        [rm.displacementScale, rm.displacementBias] = factors;
      }
      mesh.position.set(0, 0, displaced ? 0 : height);
      rMesh.position.z = displaced ? 0 : height;
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 1, 1] }],
        undefined,
        target,
      );
      ref.setRenderTarget(rt);
      ref.render(rs, rc);
      const a = new Uint8Array(await renderer.readPixels(target)),
        b = new Uint8Array(32 * 32 * 4);
      ref.readRenderTargetPixels(rt, 0, 0, 32, 32, b);
      const sample = (v) =>
        (displaced
          ? Array.from({ length: 32 }, (_, i) => i)
          : [5, 17, 27]
        ).flatMap((x) =>
          Array.from(v.slice(4 * (32 * 16 + x), 4 * (32 * 16 + x) + 4)),
        );
      rows.push([sample(a), sample(b)]);
    }
    return rows;
  } finally {
    renderer.dispose();
    ref.dispose();
    target.dispose();
    rt.dispose();
    nativeHeight.dispose();
    displacement.dispose();
    native.dispose();
    alpha.dispose();
    material.dispose();
    rm.dispose();
    g.dispose();
    rg.dispose();
  }
};
document.body.dataset.distanceMaterial = "ready";
