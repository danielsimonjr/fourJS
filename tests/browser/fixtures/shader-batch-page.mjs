import * as T from "three/webgpu";
import {
  batchColor,
  batchIndirectIndex,
  drawIndex,
  instanceIndex,
  float,
  normalLocal,
  positionLocal,
  tangentLocal,
  uniform,
  varying,
  vertexColor,
  vec4,
} from "three/tsl";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { BatchedMesh, RenderTarget, shaderBatchInputs } from "@fourjs/render";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";

const width = 48,
  height = 16;
window.shaderBatchProbe = async (gpu, omitMultiDraw) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const canvas = document.createElement("canvas");
  if (omitMultiDraw) {
    const gl = canvas.getContext("webgl2");
    const extensions = gl.getSupportedExtensions.bind(gl),
      get = gl.getExtension.bind(gl);
    gl.getSupportedExtensions = () =>
      extensions().filter((name) => name !== "WEBGL_multi_draw");
    gl.getExtension = (name) =>
      name === "WEBGL_multi_draw" ? null : get(name);
  }
  const ref = new T.WebGPURenderer({ canvas, forceWebGL: !gpu });
  await ref.init();
  if (omitMultiDraw && ref.backend.extensions.has("WEBGL_multi_draw"))
    throw Error("Reference still exposes multi-draw");
  const target = new RenderTarget({ width, height }),
    other = new T.RenderTarget(width, height);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.set(0, 0, 2);
  rc.position.copy(camera.position);
  const scene = new Scene(),
    refScene = new T.Scene();
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  ref.setClearColor(0, 1);
  const b = new NodeMaterialBuilder(),
    values = shaderBatchInputs(b),
    mode = b.uniform("which", "float"),
    refMode = uniform(0);
  const nativeValues = [
    values.color,
    b.vec4(
      b.packed("uintToFloat", values.index).add(1).divide(8),
      values.color.swizzle("w"),
      0.4,
      1,
    ),
    b.vec4(b.attribute("position").multiply(0.4).add(0.5), 1),
    b.vec4(b.attribute("normal").normalize().multiply(0.4).add(0.5), 1),
    b.vec4(values.tangent.normalize().multiply(0.4).add(0.5), 1),
    b.vertexColor(),
    b.vertexColor().multiply(values.color),
    b.vec4(
      b.packed("uintToFloat", values.drawIndex).add(1).divide(4),
      0.25,
      0.5,
      1,
    ),
  ];
  const referenceValues = [
    batchColor,
    vec4(float(batchIndirectIndex).add(1).div(8), batchColor.a, 0.4, 1),
    vec4(varying(positionLocal).mul(0.4).add(0.5), 1),
    vec4(varying(normalLocal).normalize().mul(0.4).add(0.5), 1),
    vec4(varying(tangentLocal).normalize().mul(0.4).add(0.5), 1),
    vertexColor(),
    vertexColor().mul(batchColor),
    vec4(
      float(gpu ? instanceIndex : drawIndex)
        .add(1)
        .div(4),
      0.25,
      0.5,
      1,
    ),
  ];
  b.output.color = nativeValues.reduce((e, x, i) =>
    i ? mode.compare("==", i).choose(x, e) : x,
  );
  const material = b.build({ side: "double" }),
    rm = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
  rm.fragmentNode = referenceValues.reduce((e, x, i) =>
    i ? refMode.equal(i).select(x, e) : x,
  );
  const batch = new BatchedMesh(material),
    rb = new T.BatchedMesh(9, 96, 128, rm);
  scene.add(batch);
  refScene.add(rb);
  const shapes = [],
    rshapes = [];
  for (const [w, h] of [
    [0.5, 1.1],
    [0.4, 0.6],
  ]) {
    const g = planeGeometry({ width: w, height: h }),
      rg = new T.PlaneGeometry(w, h);
    const t = Float32Array.from({ length: 16 }, (_, i) => [1, 0, 0, 1][i % 4]);
    const colors = Float32Array.from(
      { length: 16 },
      (_, i) => [0.84 - 0.13 * shapes.length, 0.29, 0.77, 0.92][i % 4],
    );
    g.colors = colors;
    rg.setAttribute("color", new T.BufferAttribute(colors, 4));
    g.tangents = t;
    rg.setAttribute("tangent", new T.BufferAttribute(t, 4));
    shapes.push(g);
    rshapes.push(rg);
    batch.addGeometry(g);
    rb.addGeometry(rg);
  }
  const ids = [0, 1, 0].map((i) => batch.addInstance(i));
  for (const i of [0, 1, 0]) rb.addInstance(i);
  const rows = [];
  try {
    for (const phase of [0, 1, 2, 3, 4]) {
      batch.sortMode = phase === 0 ? "none" : "front-to-back";
      rb.sortObjects = phase !== 0;
      batch.perObjectFrustumCulled = rb.perObjectFrustumCulled = phase >= 3;
      for (const [i, id] of ids.entries()) {
        const tx = [-0.62, 0.01, 0.64][i] + (phase === 4 && i === 0 ? 3 : 0);
        const ry = phase === 1 ? (i + 1) * 0.14 : 0,
          z = (phase % 2 === 0 ? i : 2 - i) * 0.12;
        const matrix = new T.Matrix4().compose(
          new T.Vector3(tx, (i - 1) * 0.05, z),
          new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), ry),
          new T.Vector3(1.02 + i * 0.05, 0.9 + i * 0.05, 1.1),
        );
        batch.setMatrixAt(id, new Matrix4().fromArray(matrix.elements));
        rb.setMatrixAt(id, matrix);
        const visible = !(phase === 2 && i === 1);
        batch.setVisibleAt(id, visible);
        rb.setVisibleAt(id, visible);
        const c = [
          (i + 1) * 0.21,
          phase === 3 ? 0.81 : 0.22,
          0.88 - i * 0.23,
          0.35 + i * 0.27,
        ];
        if (i !== 2 || phase > 0) {
          batch.setColorAt(id, c);
          rb.setColorAt(id, new T.Vector4(...c));
        }
      }
      for (let channel = 0; channel < nativeValues.length; channel++) {
        material.setUniform("which", channel);
        refMode.value = channel;
        resolveWorldTransforms(scene);
        renderer.render(scene, [view], undefined, target);
        ref.setRenderTarget(other);
        ref.render(refScene, rc);
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = await ref.readRenderTargetPixelsAsync(
            other,
            0,
            0,
            width,
            height,
          );
        let maxError = 0,
          marked = 0,
          worst = null;
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const at = (y * width + x) * 4,
              rt = ((gpu ? height - 1 - y : y) * width + x) * 4;
            if (expected[rt + 2] > 0) marked++;
            for (let c = 0; c < 4; c++) {
              const err = Math.abs(actual[at + c] - expected[rt + c]);
              if (err > maxError) {
                maxError = err;
                worst = {
                  x,
                  y,
                  actual: [...actual.slice(at, at + 4)],
                  expected: [...expected.slice(rt, rt + 4)],
                };
              }
            }
          }
        rows.push({ phase, channel, maxError, marked, worst });
      }
    }
  } finally {
    batch.dispose();
    rb.dispose();
    for (const g of [...shapes, ...rshapes]) g.dispose();
    material.dispose();
    rm.dispose();
    target.dispose();
    other.dispose();
    renderer.dispose();
    ref.dispose();
  }
  return rows;
};
document.body.dataset.shaderBatch = "ready";
