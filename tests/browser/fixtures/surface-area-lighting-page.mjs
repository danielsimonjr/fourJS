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
import * as T from "three/webgpu";
import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js";
import { diffuseColor, normalView, positionView } from "three/tsl";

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
class ReferenceAreaModel extends T.LightingModel {
  direct({ lightColor, lightDirection, reflectedLight }) {
    reflectedLight.directDiffuse.addAssign(
      lightColor
        .mul(diffuseColor.rgb)
        .mul(normalView.dot(lightDirection).saturate())
        .mul(1 / Math.PI),
    );
  }
  directRectArea({
    lightPosition,
    lightColor,
    halfWidth,
    halfHeight,
    reflectedLight,
  }) {
    const delta = lightPosition.sub(positionView);
    const d2 = delta.dot(delta).max(1e-6);
    const incoming = delta.div(d2.sqrt());
    const cross = halfWidth.cross(halfHeight),
      quarter = cross.length();
    const area = quarter.mul(4),
      normal = cross.div(quarter.max(1e-6));
    const front = normal
      .dot(incoming)
      .saturate()
      .mul(normalView.dot(incoming).saturate());
    const along = halfWidth.dot(incoming).div(halfWidth.length().max(1e-6));
    const lobe = along.mul(along).mul(-0.5).add(1);
    reflectedLight.directDiffuse.addAssign(
      lightColor
        .mul(diffuseColor.rgb)
        .mul(front)
        .mul(lobe)
        .mul(area.div(d2.add(area))),
    );
  }
  indirect({ context }) {
    context.reflectedLight.indirectDiffuse.addAssign(
      context.irradiance.mul(diffuseColor.rgb).mul(1 / Math.PI),
    );
  }
}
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
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  T.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const scene = new Scene(),
    other = new T.Scene();
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 0.5,
      bottom: -0.5,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 0.5, -0.5, 0.1, 10);
  camera.position.z = rc.position.z = 3;
  const material = nativeMaterial(),
    baseline = createClassicLightingMaterial({ model: "lambert", color: ink });
  const ref = new T.MeshLambertNodeMaterial({ color: new T.Color(...color) }),
    control = new T.MeshLambertNodeMaterial({ color: new T.Color(...ink) });
  ref.setupLightingModel = () => new ReferenceAreaModel();
  const outer = planeGeometry({ width: 2, height: 1 }),
    inset = planeGeometry({ width: 0.6, height: 1 }),
    rg = new T.PlaneGeometry(2, 1),
    ri = new T.PlaneGeometry(0.6, 1);
  const a = new RectAreaLight({ color: emit }),
    b = new T.RectAreaLight(new T.Color(...emit), 1);
  const p = new PointLight({ color: pointColor }),
    rp = new T.PointLight(new T.Color(...pointColor));
  const s = new SpotLight({
      color: spotColor,
      innerConeAngle: 0.65,
      outerConeAngle: 0.75,
    }),
    rs = new T.SpotLight(
      new T.Color(...spotColor),
      1,
      0,
      0.75,
      1 - 0.65 / 0.75,
    );
  for (const lamp of [s, p, rs, rp]) lamp.position.set(0, 0, 2);
  const inner = new Mesh(inset, baseline),
    otherInner = new T.Mesh(ri, control);
  inner.position.z = otherInner.position.z = 0.04;
  for (let i = 0; i < 3; i++) scene.ambientLight[i] = ambient[i];
  const ra = new T.AmbientLight(new T.Color(...ambient), Math.PI);
  scene.add(new Mesh(outer, material), inner, a, p, s);
  other.add(new T.Mesh(rg, ref), otherInner, b, rp, rs, rs.target, ra);
  const target = new RenderTarget({ width: 16, height: 5 }),
    rt = new T.RenderTarget(16, 5),
    rows = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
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
      a.enabled = b.visible = v.enabled;
      a.position.set(v.x, 0, v.z);
      b.position.set(v.x, 0, v.z);
      a.width = b.width = v.w;
      a.height = b.height = v.h;
      a.rotation
        .setFromAxisAngle(new Vector3(0, 1, 0), v.tilt)
        .multiply(
          new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), v.spin),
        );
      b.rotation.set(0, v.tilt, v.spin, "YXZ");
      p.intensity = v.point;
      rp.intensity = Math.PI * v.point;
      s.intensity = v.spot;
      rs.intensity = Math.PI * v.spot;
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      reference.render(other, rc);
      const pixels = new Uint8Array(await renderer.readPixels(target)),
        refPixels = await reference.readRenderTargetPixelsAsync(
          rt,
          0,
          2,
          16,
          1,
        );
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
    for (const obj of [
      material,
      baseline,
      ref,
      control,
      outer,
      inset,
      rg,
      ri,
      target,
      rt,
      b,
      rp,
      rs,
      ra,
      renderer,
    ])
      obj.dispose();
    await reference.dispose();
  }
};
document.body.dataset.surfaceAreaLighting = "ready";
