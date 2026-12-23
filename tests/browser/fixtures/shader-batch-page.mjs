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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-batch-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const width = 48,
  height = 16;
window.shaderBatchProbe = async (gpu, omitMultiDraw) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"}${omitMultiDraw ? " without multi-draw" : ""}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width, height });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 2);
  const scene = new Scene();
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  const b = new NodeMaterialBuilder(),
    values = shaderBatchInputs(b),
    mode = b.uniform("which", "float");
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
  b.output.color = nativeValues.reduce((e, x, i) =>
    i ? mode.compare("==", i).choose(x, e) : x,
  );
  const material = b.build({ side: "double" });
  const batch = new BatchedMesh(material);
  scene.add(batch);
  const shapes = [];
  for (const [w, h] of [
    [0.5, 1.1],
    [0.4, 0.6],
  ]) {
    const g = planeGeometry({ width: w, height: h });
    const t = Float32Array.from({ length: 16 }, (_, i) => [1, 0, 0, 1][i % 4]);
    const colors = Float32Array.from(
      { length: 16 },
      (_, i) => [0.84 - 0.13 * shapes.length, 0.29, 0.77, 0.92][i % 4],
    );
    g.colors = colors;
    g.tangents = t;
    shapes.push(g);
    batch.addGeometry(g);
  }
  const ids = [0, 1, 0].map((i) => batch.addInstance(i));
  const rows = [];
  try {
    for (const phase of [0, 1, 2, 3, 4]) {
      batch.sortMode = phase === 0 ? "none" : "front-to-back";
      batch.perObjectFrustumCulled = phase >= 3;
      for (const [i, id] of ids.entries()) {
        const elements = r187("matrix");
        batch.setMatrixAt(id, new Matrix4().fromArray(elements));
        const visible = !(phase === 2 && i === 1);
        batch.setVisibleAt(id, visible);
        const c = [
          (i + 1) * 0.21,
          phase === 3 ? 0.81 : 0.22,
          0.88 - i * 0.23,
          0.35 + i * 0.27,
        ];
        if (i !== 2 || phase > 0) {
          batch.setColorAt(id, c);
        }
      }
      for (let channel = 0; channel < nativeValues.length; channel++) {
        material.setUniform("which", channel);
        resolveWorldTransforms(scene);
        renderer.render(scene, [view], undefined, target);
        const actual = new Uint8Array(await renderer.readPixels(target)),
          expected = r187("frame");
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
    for (const g of shapes) g.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
  return rows;
};
document.body.dataset.shaderBatch = "ready";
