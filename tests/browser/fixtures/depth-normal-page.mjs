import * as T from "three/webgpu";
import {
  float,
  vec4,
  texture,
  uv,
  mat4,
  isBackgroundDepth,
  getNormalFromDepth,
} from "three/tsl";
import { planeGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import {
  UnlitMaterial,
  ShaderGraphBuilder,
  shaderNormalFromDepth,
  shaderIsBackgroundDepth,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
  copyCameraProjection,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";

window.depthNormalProbe = async function (gpu, reversed) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const size = 24,
    native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
    reversedDepthBuffer: reversed,
  });
  await ref.init();
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      autoAspect: false,
      near: 0.5,
      far: 8,
    }),
    rc = new T.PerspectiveCamera(60, 1, 0.5, 8);
  camera.position.z = rc.position.z = 3;
  const scene = new Scene(),
    rs = new T.Scene();
  const mat = new UnlitMaterial(),
    rm = new T.MeshBasicMaterial();
  const geometries = [];
  const planeNormal = new T.Vector3(0, 0, 1)
    .applyEuler(new T.Euler(0.14, -0.28, 0))
    .toArray()
    .map((k) => Math.round(255 * (0.5 + 0.5 * k)));
  for (const [w, h, x, y, z, tilt, yaw] of [
    [4.1, 3.3, -0.85, -0.6, -0.4, 0.14, -0.28],
    [1.25, 1.15, 0.35, -0.13, 0.4, -0.36, 0.42],
  ]) {
    const g = planeGeometry({ width: w, height: h }),
      rg = new T.PlaneGeometry(w, h);
    geometries.push(g, rg);
    const m = new Mesh(g, mat),
      r = new T.Mesh(rg, rm);
    m.position.set(x, y, z);
    r.position.set(x, y, z);
    r.rotation.set(tilt, yaw, 0);
    m.rotation.set(
      r.quaternion.x,
      r.quaternion.y,
      r.quaternion.z,
      r.quaternion.w,
    );
    scene.add(m);
    rs.add(r);
  }
  const depth = new RenderTarget({
      width: size,
      height: size,
      depthTexture: true,
    }),
    out = new RenderTarget({ width: size, height: size });
  const rd = new T.RenderTarget(size, size, {
      depthTexture: new T.DepthTexture(size, size),
    }),
    ro = new T.RenderTarget(size, size);
  const qm = new T.NodeMaterial(),
    quad = new T.QuadMesh(qm);
  try {
    resolveWorldTransforms(scene);
    native.render(scene, [createFullscreenViewport(camera)], undefined, depth);
    ref.setRenderTarget(rd);
    ref.render(rs, rc);
    const b = new ShaderGraphBuilder("screen");
    const range = native.reversedDepthBuffer
      ? "reversed-zero-to-one"
      : "zero-to-one";
    const inverse = copyCameraProjection(camera, new Matrix4(), range).invert();
    const topLeft = b.uv().multiply([1, -1]).add([0, 1]);
    const n = shaderNormalFromDepth(
      b,
      topLeft,
      "sourceDepth",
      b.constant(inverse.elements),
      range,
    );
    const background = shaderIsBackgroundDepth(
      b,
      b.sampler("sourceDepth").swizzle("x"),
      range,
    );
    b.output.color = b.vec4(n.multiply(0.5).add(0.5), background);
    native.renderEffect({
      kind: "effect",
      source: depth.colorTexture,
      target: out,
      effect: { kind: "graph", graph: b.graph(), sourceDepth: true },
    });
    const sample = texture(rd.depthTexture);
    qm.fragmentNode = vec4(
      getNormalFromDepth(
        uv(),
        rd.depthTexture,
        mat4(rc.projectionMatrixInverse),
      )
        .mul(0.5)
        .add(0.5),
      float(isBackgroundDepth(sample.r)),
    );
    ref.setRenderTarget(ro);
    quad.render(ref);
    const a = new Uint8Array(await native.readPixels(out)),
      e = await ref.readRenderTargetPixelsAsync(ro, 0, 0, size, size);
    let max = 0,
      edgeMax = 0,
      classificationErrors = 0,
      backgroundPixels = 0,
      foregroundPixels = 0,
      edgePixels = 0,
      borderError = 0,
      borderPixels = 0;
    const colors = new Set();
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const j = 4 * (y * size + x),
          k = 4 * ((gpu ? size - 1 - y : y) * size + x);
        if (a[j + 3] !== e[k + 3]) classificationErrors++;
        if (e[k + 3]) {
          backgroundPixels++;
          continue;
        }
        if (y === 0 && x >= 4 && x <= 17) {
          borderPixels++;
          for (let i = 0; i < 3; i++)
            borderError = Math.max(
              borderError,
              Math.abs(a[j + i] - planeNormal[i]),
            );
        }
        if (x < 2 || y < 2 || x >= size - 2 || y >= size - 2) continue;
        foregroundPixels++;
        colors.add((a[j] >> 4) * 16 + (a[j + 1] >> 4));
        const spread = Math.max(
          ...[0, 1, 2].map((i) => Math.abs(a[j + i] - e[k + i])),
        );
        max = Math.max(max, spread);
        if (
          [k - 4, k + 4, k - 4 * size, k + 4 * size].some(
            (i) => e[i + 3] !== 0 || Math.abs(e[i] - e[k]) > 30,
          )
        ) {
          edgePixels++;
          edgeMax = Math.max(edgeMax, spread);
        }
      }
    return {
      max,
      edgeMax,
      classificationErrors,
      backgroundPixels,
      foregroundPixels,
      edgePixels,
      borderError,
      borderPixels,
      colors: colors.size,
      reversed: native.reversedDepthBuffer,
      referenceReversed: ref.reversedDepthBuffer,
    };
  } finally {
    depth.dispose();
    out.dispose();
    rd.dispose();
    ro.dispose();
    qm.dispose();
    mat.dispose();
    rm.dispose();
    geometries.forEach((g) => g.dispose());
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.depthNormal = "ready";
