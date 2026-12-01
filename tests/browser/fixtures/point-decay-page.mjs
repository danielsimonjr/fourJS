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
import * as T from "three/webgpu";
import {
  directPointLight,
  getDistanceAttenuation,
  uniform,
  vec3,
  vec4,
} from "three/tsl";

function encode(v) {
  return [v / (v + 1), v * 0.0067, v * 0.31]
    .map((x) => Math.round(255 * Math.min(1, x)))
    .concat(255);
}
function referenceColor(v) {
  return vec3(v.div(v.add(1)), v.mul(0.0067), v.mul(0.31));
}
class IncidentModel extends T.LightingModel {
  direct({ lightColor, reflectedLight }) {
    reflectedLight.directDiffuse.addAssign(lightColor.div(Math.PI));
  }
  finish({ context }) {
    context.outgoingLight.assign(referenceColor(context.outgoingLight.r));
  }
}
window.pointDecayProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const n = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    r = new T.WebGPURenderer({ forceWebGL: !gpu });
  const scene = new Scene(),
    rs = new T.Scene(),
    g = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.000001,
      far: 8,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.000001, 8);
  c.position.z = rc.position.z = 0.00001;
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
          return b.vec3(
            v.divide(v.add(1)),
            v.multiply(0.0067),
            v.multiply(0.31),
          );
        },
      },
    })),
    rm = new T.MeshLambertNodeMaterial(),
    helper = new T.MeshBasicNodeMaterial();
  rm.setupLightingModel = () => new IncidentModel();
  const distance = uniform(1),
    range = uniform(0),
    decay = uniform(2);
  const cutoffDistance = range,
    decayExponent = decay;
  const scalar = getDistanceAttenuation({
    lightDistance: distance,
    cutoffDistance,
    decayExponent,
  });
  const direct = directPointLight({
    lightVector: vec3(0, 0, distance),
    color: vec3(1),
    cutoffDistance,
    decayExponent,
  });
  helper.fragmentNode = vec4(
    referenceColor(scalar).r,
    referenceColor(direct.lightColor.r).gb,
    1,
  );
  const mesh = new Mesh(g, mat),
    refMesh = new T.Mesh(rg, rm);
  scene.add(mesh);
  rs.add(refMesh);
  const target = new RenderTarget({ width: 1, height: 1 }),
    rt = new T.RenderTarget(1, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const rows = [];
  try {
    await n.initialize({ canvas: document.createElement("canvas") });
    await r.init();
    r.setRenderTarget(rt);
    resolveWorldTransforms(c);
    for (const kind of ["point", "spot"]) {
      const light =
          kind === "point"
            ? new PointLight()
            : new SpotLight({ innerConeAngle: 0.5, outerConeAngle: 0.7 }),
        refLight =
          kind === "point"
            ? new T.PointLight()
            : new T.SpotLight(0xffffff, 1, 0, 0.7, 1 - 0.5 / 0.7);
      light.intensity = 1;
      refLight.intensity = Math.PI;
      scene.add(light);
      rs.add(refLight);
      if (refLight.isSpotLight) rs.add(refLight.target);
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
          refLight.position.set(0, 0, d);
          distance.value = d;
          if (exponent === undefined) delete light.decay;
          else light.decay = exponent;
          refLight.decay = decay.value = exponent ?? 2;
          light.range = refLight.distance = range.value = cutoff;
          resolveWorldTransforms(scene);
          n.render(scene, [createFullscreenViewport(c)], undefined, target);
          refMesh.material = rm;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          r.render(rs, rc);
          const actual = [...new Uint8Array(await n.readPixels(target))],
            reference = [
              ...(await r.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1)),
            ];
          refMesh.material = helper;
          r.render(rs, rc);
          const explicit = [
            ...(await r.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1)),
          ];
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
        rs.remove(refLight);
        if (refLight.isSpotLight) rs.remove(refLight.target);
        refLight.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [g, rg, mat, rm, helper, target, rt, n]) item.dispose();
    await r.dispose();
  }
};
document.body.dataset.pointDecay = "ready";
