import { BufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderPointMaterial } from "@fourjs/materials";
import { Mesh, PointCloud, RenderTarget } from "@fourjs/render";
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
import recording from "./recorded/shader-point-uv-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const width = 32,
  height = 16;

function compare(actual, expected) {
  let marked = 0,
    maxError = 0,
    worst = null;
  for (let i = 0; i < actual.length; i += 4) {
    if (expected[i + 2]) marked++;
    for (let c = 0; c < 4; c++) {
      const error = Math.abs(actual[i + c] - expected[i + c]);
      if (error > maxError) {
        maxError = error;
        worst = {
          x: (i / 4) % width,
          y: Math.floor(i / 4 / width),
          actual: [...actual.slice(i, i + 4)],
          expected: [...expected.slice(i, i + 4)],
        };
      }
    }
  }
  return { marked, maxError, worst };
}

window.pointUVProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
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
  camera.position.z = 2;
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  const vertices = Float32Array.of(
    -0.46875,
    0.0625,
    0,
    0.40625,
    -0.1875,
    0,
    -0.03125,
    0.5625,
    0,
  );
  const g = new BufferGeometry({ positions: vertices, mode: "points" });
  const scene = new Scene();
  const rows = [];
  try {
    for (const spelling of ["constant", "constructor"]) {
      for (const primitive of [true, false]) {
        const b = new NodeMaterialBuilder(),
          uv = b.pointUV(primitive ? "primitive" : "sprite");
        b.output.color = b.vec4(uv, 1, 1);
        const mat = primitive
          ? b.build()
          : new ShaderPointMaterial(b.graph(), {
              size: 1,
              sizeAttenuation: false,
            });
        const mesh = primitive ? new Mesh(g, mat) : new PointCloud(g, mat);
        scene.add(mesh);
        try {
          for (const [size, shift] of primitive
            ? [
                [1, 0],
                [1, 2],
              ]
            : [
                [3, 0],
                [5, 1],
                [7, -1],
              ]) {
            if (!primitive) {
              mat.size = size;
            }
            mesh.position.set((shift * 2) / width, 0, 0);
            resolveWorldTransforms(scene);
            renderer.render(scene, [view], undefined, target);
            const actual = new Uint8Array(await renderer.readPixels(target));
            let expected;
            if (primitive) {
              expected = r187("primitive points");
            } else {
              expected = r187("sized points");
            }
            rows.push({
              spelling,
              primitive,
              size,
              shift,
              ...compare(actual, expected),
            });
          }
        } finally {
          scene.remove(mesh);
          if (!primitive) mesh.dispose();
          mat.dispose();
        }
      }
    }
  } finally {
    target.dispose();
    g.dispose();
    renderer.dispose();
  }
  return rows;
};
document.body.dataset.pointUv = "ready";
