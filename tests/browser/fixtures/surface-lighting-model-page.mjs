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
import * as T from "three/webgpu";
import { diffuseColor, normalView, uniform, vec3 } from "three/tsl";

const base = [0.6, 0.4, 0.8];
const emission = [0.03, 0.01, 0.02];
const key = [0.55, 0.18, 0.24];
const fill = [0.08, 0.36, 0.13];
const ambient = [0.15, 0.03, 0.21];
const bias = [0.01, 0.02, 0.04];

class ReferenceLightingModel extends T.LightingModel {
  constructor(finishScale) {
    super();
    this.finishScale = finishScale;
  }
  direct({ lightDirection, lightColor, reflectedLight }) {
    const angle = normalView.dot(lightDirection).saturate().mul(0.75).add(0.25);
    reflectedLight.directDiffuse.addAssign(
      lightColor.gbr
        .mul(diffuseColor.rgb)
        .mul(angle)
        .mul(1 / Math.PI),
    );
  }
  indirect({ context }) {
    context.reflectedLight.indirectDiffuse.addAssign(
      context.irradiance.brg.mul(diffuseColor.rgb).mul(0.5 / Math.PI),
    );
  }
  finish({ context }) {
    context.outgoingLight.assign(
      context.outgoingLight.bgr.mul(this.finishScale).add(vec3(...bias)),
    );
  }
}
window.surfaceLightingModelProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const scene = new Scene(),
    other = new T.Scene();
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 3;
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
  const finishScale = uniform(1);
  const ref = new T.MeshLambertNodeMaterial({
    color: new T.Color(...base),
    emissive: new T.Color(...emission),
  });
  ref.colorNode = uniform(ref.color);
  ref.setupLightingModel = () => new ReferenceLightingModel(finishScale);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const sun = new DirectionalLight({ color: key }),
    rim = new DirectionalLight({ color: fill });
  const rs = new T.DirectionalLight(new T.Color(...key)),
    rr = new T.DirectionalLight(new T.Color(...fill));
  const ra = new T.AmbientLight(new T.Color(...ambient));
  scene.add(new Mesh(geometry, native), sun, rim);
  other.add(new T.Mesh(rg, ref), rs, rr, rs.target, rr.target, ra);
  const target = new RenderTarget({ width: 4, height: 4 }),
    rt = new T.RenderTarget(4, 4);
  const rows = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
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
      rs.intensity = Math.PI * k;
      rim.intensity = f;
      rr.intensity = Math.PI * f;
      ra.intensity = Math.PI * a;
      for (let i = 0; i < 3; i++) scene.ambientLight[i] = ambient[i] * a;
      sun.rotation.setFromAxisAngle(new Vector3(0, 1, 0), angle);
      rs.position.set(Math.sin(angle), 0, Math.cos(angle));
      rr.position.set(0, 0, 1);
      finishScale.value = scale;
      native.setUniform("finishScale", scale);
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      // r187 updates light colors and its object uniforms on the animation frame.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      reference.render(other, rc);
      const actual = new Uint8Array(await renderer.readPixels(target));
      const otherPixel = await reference.readRenderTargetPixelsAsync(
        rt,
        2,
        2,
        1,
        1,
      );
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
        reference: Array.from(otherPixel),
        expected,
      });
    }
    return rows;
  } finally {
    for (const item of [
      target,
      rt,
      native,
      ref,
      geometry,
      rg,
      rs,
      rr,
      ra,
      renderer,
    ])
      item.dispose();
    await reference.dispose();
  }
};
document.body.dataset.surfaceLightingModel = "ready";
