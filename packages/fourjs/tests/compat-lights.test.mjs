import * as THREE from "three";
import * as F from "../src/compat/lights.js";
import { Object3D } from "../src/compat/object3d.js";
import { Vector3 } from "../src/compat/math.js";
import { expect, it } from "vitest";

function checkLight(light, ref) {
  expect(light.type).toBe(ref.type);
  expect(light.color.getHex()).toBe(ref.color.getHex());
  expect(light.intensity).toBeCloseTo(ref.intensity, 12);
  expect(light.position.toArray()).toEqual(ref.position.toArray());
  expect(light.castShadow).toBe(ref.castShadow);
}

it("serializes Light and sends live ambient edits to the native lighting packet", () => {
  const ref = new THREE.Light(0x5555aa, 2),
    light = new F.Light(0x5555aa, 2);
  const expected = ref.toJSON();
  expected.object.uuid = light.uuid;
  expect(light.toJSON()).toEqual(expected);
  const ambient = new F.AmbientLight(0xff0000, 2),
    sky = new THREE.AmbientLight(0xff0000, 2);
  ambient.color.g = sky.color.g = 0.25;
  ambient.intensity = sky.intensity = 3;
  checkLight(ambient, sky);
  const sum = [0, 0, 0];
  ambient.native.addDiffuseCoefficients(new Float32Array(27), sum);
  sum.forEach((v, i) =>
    expect(v).toBeCloseTo(
      (sky.color.toArray()[i] * sky.intensity) / Math.PI,
      12,
    ),
  );
});

it("copies directional targets independently and follows replacement targets in world space", () => {
  const source = new F.DirectionalLight(0x112233, 3),
    sun = new THREE.DirectionalLight(0x112233, 3);
  source.target.position.x = sun.target.position.x = 4;
  source.castShadow = sun.castShadow = true;
  const copy = new F.DirectionalLight(),
    ref = new THREE.DirectionalLight();
  ref.copy(sun);
  copy.copy(source);
  checkLight(copy, ref);
  expect(copy.native.castShadow).toBe(true);
  source.target.position.x = 6;
  expect(copy.target.position.toArray()).toEqual(ref.target.position.toArray());
  const parent = new Object3D();
  parent.position.y = 1;
  copy.target = new Object3D();
  parent.add(copy.target);
  copy.target.position.x = 3;
  expect(copy.native.getWorldDirection(new Vector3()).toArray()).toEqual([
    1, 0, 0,
  ]);
  expect(copy.getWorldDirection(new Vector3()).toArray()).toEqual(
    ref.getWorldDirection(new THREE.Vector3()).toArray(),
  );
});

function power(light, reference) {
  expect(light.power).toBeCloseTo(reference.power, 11);
  light.power = reference.power = 153;
  expect(light.intensity).toBeCloseTo(reference.intensity, 12);
}
function disposeCount(light) {
  const events = [];
  light.addEventListener("dispose", (e) => events.push(e.target === light));
  return events;
}
it("copies point attenuation and converts luminous flux in both directions", () => {
  const copy = new F.PointLight(),
    ref = new THREE.PointLight();
  ref.copy(new THREE.PointLight(0xff0088, 2, 4, 1));
  copy.copy(new F.PointLight(0xff0088, 2, 4, 1));
  checkLight(copy, ref);
  expect(copy.native.range).toBe(ref.distance);
  expect(copy.native.decay).toBe(ref.decay);
  power(copy, ref);
  const a = disposeCount(copy),
    b = disposeCount(ref);
  ref.dispose();
  copy.dispose();
  expect(a).toEqual(b);
  expect(a).toEqual([true]);
});
it("updates spot cone angles, power, target and attenuation on the native spot light", () => {
  const copy = new F.SpotLight(),
    ref = new THREE.SpotLight();
  ref.copy(new THREE.SpotLight(0x337766, 4, 12, 0.5, 0.2, 1));
  copy.copy(new F.SpotLight(0x337766, 4, 12, 0.5, 0.2, 1));
  checkLight(copy, ref);
  expect(copy.native.range).toBe(ref.distance);
  expect(copy.native.decay).toBe(ref.decay);
  expect(copy.native.innerConeAngle).toBe(ref.angle * (1 - ref.penumbra));
  copy.angle = ref.angle = 0.6;
  copy.penumbra = ref.penumbra = 0.3;
  expect(copy.native.outerConeAngle).toBe(ref.angle);
  expect(copy.native.innerConeAngle).toBe(ref.angle * (1 - ref.penumbra));
  copy.target.position.y = 3;
  expect(copy.native.getWorldDirection(new Vector3()).toArray()).toEqual([
    0, 1, 0,
  ]);
  power(copy, ref);
  const a = disposeCount(copy),
    b = disposeCount(ref);
  ref.dispose();
  copy.dispose();
  expect(a).toEqual(b);
  expect(a).toEqual([true]);
});
it("keeps a separate hemisphere ground color and positional sky axis", () => {
  const copy = new F.HemisphereLight(),
    ref = new THREE.HemisphereLight();
  ref.copy(new THREE.HemisphereLight(0xaaaaaa, 0x335566, 2));
  copy.copy(new F.HemisphereLight(0xaaaaaa, 0x335566, 2));
  checkLight(copy, ref);
  expect(copy.groundColor.getHex()).toBe(ref.groundColor.getHex());
  copy.groundColor.b = 0.4;
  expect(copy.native.groundColor[2]).toBe(0.4);
  copy.position.set(0, 0, 3);
  expect(copy.native.getWorldUp(new Vector3()).toArray()).toEqual([0, 0, 1]);
});
it("recomputes area light flux for dimension edits", () => {
  const copy = new F.RectAreaLight(),
    ref = new THREE.RectAreaLight();
  ref.copy(new THREE.RectAreaLight(0xaaaaaa, 2, 3, 4));
  copy.copy(new F.RectAreaLight(0xaaaaaa, 2, 3, 4));
  checkLight(copy, ref);
  expect(copy.native.width).toBe(ref.width);
  expect(copy.native.height).toBe(ref.height);
  copy.width = ref.width = 7;
  power(copy, ref);
});
it("deep copies spherical harmonics into a native probe", () => {
  const sample = new F.LightProbe(),
    data = new THREE.LightProbe();
  sample.sh.coefficients[2].set(1, 2, 3);
  data.sh.coefficients[2].set(1, 2, 3);
  const copy = new F.LightProbe(),
    ref = new THREE.LightProbe();
  ref.copy(data);
  copy.copy(sample);
  sample.sh.coefficients[2].x = 0;
  expect(copy.native.sh.coefficients[2].x).toBe(1);
  expect(copy.toJSON().object.sh).toEqual(ref.toJSON().object.sh);
});
it("forwards linear and exponential fog edits and clones the color independently", () => {
  const linear = new F.Fog(0x404040, 2, 15),
    ref = new THREE.Fog(0x404040, 2, 15);
  linear.near = ref.near = 4;
  linear.far = ref.far = 55;
  const haze = new F.FogExp2(0x808080),
    exp = new THREE.FogExp2(0x808080);
  haze.density = exp.density = 0.02;
  for (const [fog, expected] of [
    [linear, ref],
    [haze, exp],
  ]) {
    fog.name = expected.name = "clouds";
    fog.color.g = expected.color.g = 0.3;
    expect(fog.native.toJSON()).toEqual(expected.toJSON());
    const clone = fog.clone();
    fog.color.setHex(0xff0000);
    expect(clone.toJSON()).toEqual(expected.clone().toJSON());
  }
});

it("serializes and copies live shadow settings with independent cameras", () => {
  for (const [light, ref] of [
    [new F.PointLight(), new THREE.PointLight()],
    [new F.SpotLight(), new THREE.SpotLight()],
    [new F.DirectionalLight(), new THREE.DirectionalLight()],
  ]) {
    for (const s of [light.shadow, ref.shadow]) {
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
    }
    const clone = light.clone(),
      other = ref.clone();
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
    const expected = other.shadow.toJSON();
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
  expect(release(new F.SpotLight())).toEqual(release(new THREE.SpotLight()));
  expect(release(new F.PointLight())).toEqual(release(new THREE.PointLight()));
});
it("releases explicitly assigned light shadow resources independently of emitter disposal", () => {
  const ref = new THREE.PointLight(),
    light = new F.PointLight();
  const a = [],
    b = [];
  ref.shadow.map = { dispose: () => a.push("map") };
  light.shadow.map = { dispose: () => b.push("map") };
  ref.shadow.dispose();
  light.shadow.dispose();
  expect(a).toEqual(["map"]);
  expect(b).toEqual(a);
});
