import { planeGeometry } from "@fourjs/geometry";
import { createClassicLightingMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget } from "@fourjs/render";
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
  DirectionalLight,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/surface-lighting-model-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const base = [0.6, 0.4, 0.8];
const emission = [0.03, 0.01, 0.02];
const key = [0.55, 0.18, 0.24];
const fill = [0.08, 0.36, 0.13];
const ambient = [0.15, 0.03, 0.21];
const bias = [0.01, 0.02, 0.04];

window.surfaceLightingModelProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  const native = createClassicLightingMaterial(
    { model: "lambert", color: base, emissive: emission },
    (g) => ({
      lightingModel: {
        direct(surface, direction, incident) {
          const angle = surface.normal
            .dot(direction)
            .saturate()
            .multiply(0.75)
            .add(0.25);
          return incident
            .swizzle("yzx")
            .multiply(surface.color)
            .multiply(angle)
            .multiply(1 / Math.PI);
        },
        indirect(surface, irradiance) {
          return irradiance
            .swizzle("zxy")
            .multiply(surface.color)
            .multiply(0.5 / Math.PI);
        },
        finish(_surface, outgoing) {
          return outgoing
            .swizzle("zyx")
            .multiply(g.uniform("finishScale", "float"))
            .add(g.constant(bias));
        },
      },
      uniforms: { finishScale: 1 },
    }),
  );
  const geometry = planeGeometry({ width: 2, height: 2 });
  const sun = new DirectionalLight({ color: key }),
    rim = new DirectionalLight({ color: fill });
  scene.add(new Mesh(geometry, native), sun, rim);
  const target = new RenderTarget({ width: 4, height: 4 });
  const rows = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(camera);
    for (const [label, k, f, a, angle, scale] of [
      ["key", 1, 0, 0, 0, 1],
      ["fill", 0, 1, 0, 0, 1],
      ["ambient", 0, 0, 1, 0, 1],
      ["all", 1, 1, 1, 0, 1],
      ["tilted", 1, 1, 1, Math.PI / 3, 1],
      ["finish", 1, 1, 1, Math.PI / 3, 0.35],
      ["dark", 0, 0, 0, 0, 1],
    ]) {
      sun.intensity = k;
      rim.intensity = f;
      for (let i = 0; i < 3; i++) scene.ambientLight[i] = ambient[i] * a;
      sun.rotation.setFromAxisAngle(new Vector3(0, 1, 0), angle);
      native.setUniform("finishScale", scale);
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const actual = new Uint8Array(await renderer.readPixels(target));
      const diffuse = base.map(
        (v, i) =>
          v *
          (key[(i + 1) % 3] * k * (0.25 + 0.75 * Math.cos(angle)) +
            fill[(i + 1) % 3] * f +
            0.5 * ambient[(i + 2) % 3] * a),
      );
      const expected = base
        .map((_, i) =>
          Math.round(255 * (diffuse[2 - i] * scale + bias[i] + emission[i])),
        )
        .concat(255);
      rows.push({
        label,
        actual: Array.from(actual.slice(40, 44)),
        reference: r187("reference"),
        expected,
      });
    }
    return rows;
  } finally {
    for (const item of [target, native, geometry, renderer]) item.dispose();
  }
};
document.body.dataset.surfaceLightingModel = "ready";
