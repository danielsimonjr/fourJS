import { planeGeometry } from "@fourjs/geometry";
import { createClassicLightingMaterial } from "@fourjs/materials";
import { Quaternion, Vector3 } from "@fourjs/math";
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
  RectAreaLight,
  PointLight,
  SpotLight,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/surface-area-lighting-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const color = [0.82, 0.54, 0.65],
  ink = [0.23, 0.62, 0.74],
  ambient = [0.12, 0.08, 0.05];
const emit = [0.9, 0.55, 0.2],
  pointColor = [0.25, 0.1, 0.45],
  spotColor = [0.2, 0.35, 0.05];
const xPixels = [2, 8, 13];
const variants = [
  { name: "centered" },
  { name: "moved", x: 0.68, z: 1.35 },
  { name: "resized", w: 2, h: 1.7 },
  { name: "rotated", tilt: 0.58, spin: 0.35 },
  { name: "edge-on", tilt: Math.PI },
  { name: "zero-width", w: 0 },
  { name: "disabled", enabled: false },
  { name: "point", enabled: false, point: 1.6 },
  { name: "spot", enabled: false, spot: 1.9 },
  { name: "mixed", point: 1.6, spot: 1.9 },
];
function nativeMaterial() {
  return createClassicLightingMaterial({ model: "lambert", color }, () => ({
    lightingModel: {
      direct(surface, direction, incident) {
        return incident
          .multiply(surface.color)
          .multiply(surface.normal.dot(direction).saturate())
          .multiply(1 / Math.PI);
      },
      directRectArea(surface, light) {
        const delta = light.position.subtract(surface.position),
          d2 = delta.lengthSq().max(1e-6),
          incoming = delta.multiply(d2.inverseSqrt());
        const cross = light.halfWidth.cross(light.halfHeight),
          quarter = cross.length(),
          area = quarter.multiply(4);
        const front = cross
          .divide(quarter.max(1e-6))
          .dot(incoming)
          .saturate()
          .multiply(surface.normal.dot(incoming).saturate());
        const along = light.halfWidth
          .dot(incoming)
          .divide(light.halfWidth.length().max(1e-6));
        const lobe = along.square().multiply(-0.5).add(1);
        return light.radiance
          .multiply(surface.color)
          .multiply(front)
          .multiply(lobe)
          .multiply(area.divide(d2.add(area)));
      },
      indirect(surface, irradiance) {
        return irradiance.multiply(surface.color).multiply(1 / Math.PI);
      },
    },
  }));
}
function predicted(px, { x, z, w, h, tilt, spin, enabled, point, spot }) {
  const inner = px === 8,
    sx = (px + 0.5) / 8 - 1,
    sy = 0,
    sz = inner ? 0.04 : 0;
  const dx = x - sx,
    dy = -sy,
    dz = z - sz,
    d = Math.hypot(dx, dy, dz);
  const ca = Math.cos(tilt),
    sa = Math.sin(tilt),
    cs = Math.cos(spin),
    ss = Math.sin(spin);
  const facing = Math.max(0, (sa * dx + ca * dz) / d),
    tangent = (ca * cs * dx + ss * dy - sa * cs * dz) / d;
  const factor =
    !inner && enabled
      ? ((w * h) / (d * d + w * h)) *
        facing *
        (dz / d) *
        (1 - 0.5 * tangent * tangent)
      : 0;
  const pz = 2 - sz,
    distance = Math.hypot(sx, sy, pz),
    lamp = pz / distance ** 3;
  return (inner ? ink : color)
    .map((base, i) =>
      Math.round(
        255 *
          base *
          (ambient[i] +
            factor * emit[i] +
            lamp * (point * pointColor[i] + spot * spotColor[i])),
      ),
    )
    .concat(255);
}

window.surfaceAreaLightingProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 0.5,
    bottom: -0.5,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  const material = nativeMaterial(),
    baseline = createClassicLightingMaterial({ model: "lambert", color: ink });
  const outer = planeGeometry({ width: 2, height: 1 }),
    inset = planeGeometry({ width: 0.6, height: 1 });
  const a = new RectAreaLight({ color: emit });
  const p = new PointLight({ color: pointColor });
  const s = new SpotLight({
    color: spotColor,
    innerConeAngle: 0.65,
    outerConeAngle: 0.75,
  });
  for (const lamp of [s, p]) lamp.position.set(0, 0, 2);
  const inner = new Mesh(inset, baseline);
  inner.position.z = 0.04;
  for (let i = 0; i < 3; i++) scene.ambientLight[i] = ambient[i];
  scene.add(new Mesh(outer, material), inner, a, p, s);
  const target = new RenderTarget({ width: 16, height: 5 }),
    rows = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(camera);
    for (const variant of variants) {
      const v = {
        x: 0,
        z: 2,
        w: 1.75,
        h: 1,
        tilt: 0,
        spin: 0,
        enabled: true,
        point: 0,
        spot: 0,
        ...variant,
      };
      a.enabled = v.enabled;
      a.position.set(v.x, 0, v.z);
      a.width = v.w;
      a.height = v.h;
      a.rotation
        .setFromAxisAngle(new Vector3(0, 1, 0), v.tilt)
        .multiply(
          new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), v.spin),
        );
      p.intensity = v.point;
      s.intensity = v.spot;
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const pixels = new Uint8Array(await renderer.readPixels(target)),
        refPixels = r187("refPixels");
      const swatches = (array, offset) =>
        xPixels.flatMap((x) =>
          Array.from(array.slice(offset + 4 * x, offset + 4 * x + 4)),
        );
      rows.push({
        name: v.name,
        actual: swatches(pixels, 128),
        reference: swatches(refPixels, 0),
        expected: xPixels.flatMap((x) => predicted(x, v)),
      });
    }
    return rows;
  } finally {
    for (const obj of [material, baseline, outer, inset, target, renderer])
      obj.dispose();
  }
};
document.body.dataset.surfaceAreaLighting = "ready";
