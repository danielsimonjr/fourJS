import { planeGeometry } from "@fourjs/geometry";
import { createClassicLightingMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  PointLight,
  resolveWorldTransforms,
  Scene,
  SpotLight,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/point-decay-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function encode(v) {
  return [v / (v + 1), v * 0.0067, v * 0.31]
    .map((x) => Math.round(255 * Math.min(1, x)))
    .concat(255);
}
window.pointDecayProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const n = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const scene = new Scene(),
    g = planeGeometry({ width: 2, height: 2 });
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.000001,
    far: 8,
  });
  c.position.z = 0.00001;
  const mat = createClassicLightingMaterial({ model: "lambert" }, (b) => ({
    lightingModel: {
      direct(_surface, _direction, incident) {
        return incident.divide(Math.PI);
      },
      indirect() {
        return b.constant([0, 0, 0]);
      },
      finish(_surface, outgoing) {
        const v = outgoing.swizzle("x");
        return b.vec3(v.divide(v.add(1)), v.multiply(0.0067), v.multiply(0.31));
      },
    },
  }));
  const mesh = new Mesh(g, mat);
  scene.add(mesh);
  const target = new RenderTarget({ width: 1, height: 1 });
  const rows = [];
  try {
    await n.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(c);
    for (const kind of ["point", "spot"]) {
      const light =
        kind === "point"
          ? new PointLight()
          : new SpotLight({ innerConeAngle: 0.5, outerConeAngle: 0.7 });
      light.intensity = 1;
      scene.add(light);
      try {
        for (const [d, exponent, cutoff] of [
          [2, undefined, 0],
          [2, 0, 0],
          [2, 1, 0],
          [2, 2, 0],
          [2, 3, 0],
          [2, 1.5, 3],
          [2, 0, 2],
          [2, 2, 1],
          [0.05, 1, 0],
          [0.05, 2, 0],
          [0.0001, 3, 0],
          [1e-10, 0.25, 0],
          [1e-9, 0, 1e-9],
          [2, undefined, 3],
        ]) {
          light.position.set(0, 0, d);
          if (exponent === undefined) delete light.decay;
          else light.decay = exponent;
          light.range = cutoff;
          resolveWorldTransforms(scene);
          n.render(scene, [createFullscreenViewport(c)], undefined, target);
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const actual = [...new Uint8Array(await n.readPixels(target))],
            reference = r187("reference");
          const explicit = r187("explicit");
          const window =
            cutoff > 0 ? Math.max(0, 1 - (d / cutoff) ** 4) ** 2 : 1;
          rows.push({
            kind,
            d,
            exponent: exponent ?? "default",
            cutoff,
            actual,
            reference,
            explicit,
            expected: encode(window / Math.max(d ** (exponent ?? 2), 0.01)),
          });
        }
      } finally {
        scene.remove(light);
      }
    }
    return rows;
  } finally {
    for (const item of [g, mat, target, n]) item.dispose();
  }
};
document.body.dataset.pointDecay = "ready";
