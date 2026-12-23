import * as F from "../src/compat/lights.js";
import { Object3D } from "../src/compat/object3d.js";
import { Vector3 } from "../src/compat/math.js";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function checkLight(light, ref) {
  expect(light.type).toBe(ref.type);
  expect(light.color.getHex()).toBe(ref.color);
  expect(light.intensity).toBeCloseTo(ref.intensity, 12);
  expect(light.position.toArray()).toEqual(ref.position);
  expect(light.castShadow).toBe(ref.castShadow);
}

it("serializes Light and sends live ambient edits to the native lighting packet", () => {
  const r187 = recording.inOrder("ambient light");
  const light = new F.Light(0x5555aa, 2);
  const expected = r187("json");
  expected.object.uuid = light.uuid;
  expect(light.toJSON()).toEqual(expected);
  const ambient = new F.AmbientLight(0xff0000, 2);
  ambient.color.g = 0.25;
  ambient.intensity = 3;
  checkLight(ambient, r187("light"));
  const sum = [0, 0, 0];
  ambient.native.addDiffuseCoefficients(new Float32Array(27), sum);
  sum.forEach((v, i) => expect(v).toBeCloseTo(r187("value"), 12));
});

it("copies directional targets independently and follows replacement targets in world space", () => {
  const r187 = recording.inOrder("directional light");
  const source = new F.DirectionalLight(0x112233, 3);
  source.target.position.x = 4;
  source.castShadow = true;
  const copy = new F.DirectionalLight();
  copy.copy(source);
  checkLight(copy, r187("light"));
  expect(copy.native.castShadow).toBe(true);
  source.target.position.x = 6;
  expect(copy.target.position.toArray()).toEqual([4, 0, 0]);
  const parent = new Object3D();
  parent.position.y = 1;
  copy.target = new Object3D();
  parent.add(copy.target);
  copy.target.position.x = 3;
  expect(copy.native.getWorldDirection(new Vector3()).toArray()).toEqual([
    1, 0, 0,
  ]);
  expect(copy.getWorldDirection(new Vector3()).toArray()).toEqual([0, 0, 1]);
});

function power(light, reference) {
  expect(light.power).toBeCloseTo(reference.power, 11);
  light.power = 153;
  expect(light.intensity).toBeCloseTo(reference.intensity, 12);
}
function disposeCount(light) {
  const events = [];
  light.addEventListener("dispose", (e) => events.push(e.target === light));
  return events;
}
it("copies point attenuation and converts luminous flux in both directions", () => {
  const r187 = recording.inOrder("point light");
  const copy = new F.PointLight();
  copy.copy(new F.PointLight(0xff0088, 2, 4, 1));
  checkLight(copy, r187("light"));
  expect(copy.native.range).toBe(4);
  expect(copy.native.decay).toBe(1);
  power(copy, r187("flux"));
  const a = disposeCount(copy);
  copy.dispose();
  expect(a).toEqual([true]);
});
it("updates spot cone angles, power, target and attenuation on the native spot light", () => {
  const r187 = recording.inOrder("spot light");
  const copy = new F.SpotLight();
  copy.copy(new F.SpotLight(0x337766, 4, 12, 0.5, 0.2, 1));
  checkLight(copy, r187("light"));
  expect(copy.native.range).toBe(12);
  expect(copy.native.decay).toBe(1);
  expect(copy.native.innerConeAngle).toBe(0.4);
  copy.angle = 0.6;
  copy.penumbra = 0.3;
  expect(copy.native.outerConeAngle).toBe(0.6);
  expect(copy.native.innerConeAngle).toBe(0.42);
  copy.target.position.y = 3;
  expect(copy.native.getWorldDirection(new Vector3()).toArray()).toEqual([
    0, 1, 0,
  ]);
  power(copy, r187("flux"));
  const a = disposeCount(copy);
  copy.dispose();
  expect(a).toEqual([true]);
});
it("keeps a separate hemisphere ground color and positional sky axis", () => {
  const r187 = recording.inOrder("hemisphere light");
  const copy = new F.HemisphereLight();
  copy.copy(new F.HemisphereLight(0xaaaaaa, 0x335566, 2));
  checkLight(copy, r187("light"));
  expect(copy.groundColor.getHex()).toBe(r187("getHex"));
  copy.groundColor.b = 0.4;
  expect(copy.native.groundColor[2]).toBe(0.4);
  copy.position.set(0, 0, 3);
  expect(copy.native.getWorldUp(new Vector3()).toArray()).toEqual([0, 0, 1]);
});
it("recomputes area light flux for dimension edits", () => {
  const r187 = recording.inOrder("area light");
  const copy = new F.RectAreaLight();
  copy.copy(new F.RectAreaLight(0xaaaaaa, 2, 3, 4));
  checkLight(copy, r187("light"));
  expect(copy.native.width).toBe(3);
  expect(copy.native.height).toBe(4);
  copy.width = 7;
  power(copy, r187("flux"));
});
it("deep copies spherical harmonics into a native probe", () => {
  const r187 = recording.inOrder("deep copies spherical harmonics into");

  const sample = new F.LightProbe();
  sample.sh.coefficients[2].set(1, 2, 3);
  const copy = new F.LightProbe();
  copy.copy(sample);
  sample.sh.coefficients[2].x = 0;
  expect(copy.native.sh.coefficients[2].x).toBe(1);
  expect(copy.toJSON().object.sh).toEqual(r187("sh"));
});
it("forwards linear and exponential fog edits and clones the color independently", () => {
  const r187 = recording.inOrder("forwards linear and exponential fog edits");

  const linear = new F.Fog(0x404040, 2, 15);
  linear.near = 4;
  linear.far = 55;
  const haze = new F.FogExp2(0x808080);
  haze.density = 0.02;
  for (const fog of [linear, haze]) {
    fog.name = "clouds";
    fog.color.g = 0.3;
    expect(fog.native.toJSON()).toEqual(r187("toJSON"));
    const clone = fog.clone();
    fog.color.setHex(0xff0000);
    expect(clone.toJSON()).toEqual(r187("expected.toJSON"));
  }
});

it("serializes and copies live shadow settings with independent cameras", () => {
  const r187 = recording.inOrder("shadow settings");
  for (const light of [
    new F.PointLight(),
    new F.SpotLight(),
    new F.DirectionalLight(),
  ]) {
    const s = light.shadow;
    s.mapSize.set(1024, 512);
    s.camera.near = 0.25;
    s.bias = -0.001;
    s.normalBias = 0.02;
    s.radius = 3;
    if (s.isSpotLightShadow) {
      s.focus = 0.8;
      s.aspect = 1.25;
    }
    if (s.isDirectionalLightShadow) {
      s.camera.left = -9;
      s.camera.zoom = 2;
    }
    const clone = light.clone();
    light.shadow.mapSize.x = 256;
    expect(clone.native.shadow.mapSize).toBe(1024);
    expect(clone.native.shadow.bias).toBe(0.001);
    expect(clone.native.shadow.near).toBe(0.25);
    if (light.isSpotLight)
      expect(clone.native.shadowProjection).toEqual({
        focus: 0.8,
        aspect: 2.5,
      });
    if (light.isDirectionalLight) expect(clone.native.lens.left).toBe(-9);
    const expected = r187("shadow");
    expected.camera.uuid = clone.shadow.camera.uuid;
    expect(clone.toJSON().object.shadow).toEqual(expected);
  }
});
it("releases user-assigned shadow maps after dispatching emitter disposal", () => {
  function release(light) {
    const log = [];
    light.addEventListener("dispose", () => log.push("event"));
    light.shadow.map = { dispose: () => log.push("map") };
    light.shadow.mapPass = { dispose: () => log.push("pass") };
    light.dispose();
    return log;
  }
  expect(release(new F.SpotLight())).toEqual(["event", "map", "pass"]);
  expect(release(new F.PointLight())).toEqual(["event", "map", "pass"]);
});
it("releases explicitly assigned light shadow resources independently of emitter disposal", () => {
  const light = new F.PointLight();
  const released = [];
  light.shadow.map = { dispose: () => released.push("map") };
  light.shadow.dispose();
  expect(released).toEqual(["map"]);
});
