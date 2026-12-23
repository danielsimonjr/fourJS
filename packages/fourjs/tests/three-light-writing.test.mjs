import { expect, it } from "vitest";
import {
  Scene,
  DirectionalLight,
  HemisphereLight,
  RectAreaLight,
  PointLight,
  SpotLight,
  Group,
  LightProbe,
  resolveWorldTransform,
} from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { writeThreeObject, parseThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

it("restores rotated native light directions, cones, shadow optics and hemisphere world axes in r187", () => {
  const group = new Group(),
    dir = new DirectionalLight(),
    spot = new SpotLight(),
    point = new PointLight(),
    sky = new HemisphereLight(),
    probe = new LightProbe(),
    area = new RectAreaLight();
  group.position.set(10, 2, 3);
  group.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
  dir.position.set(1, 3, 0);
  dir.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.9);
  dir.shadow.extent = 8;
  dir.castShadow = true;
  dir.shadow.normalBias = 0.2;
  spot.range = 7;
  spot.outerConeAngle = 0.6;
  spot.innerConeAngle = 0.3;
  point.intensity = 2;
  point.range = 9;
  area.width = 3;
  area.height = 5;
  area.intensity = 4.5;
  sky.position.set(2, -1, 8);
  sky.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.8);
  const child = new Group();
  sky.add(child);
  child.position.set(1, 2, 3);
  probe.sh.coefficients[4].set(0.2, 0.3, 0.4);
  group.add(dir, spot, point, sky, probe, area);
  const {
    sun,
    spot: s,
    point: p,
    sky: h,
    probe: sh,
    area: rect,
  } = readByThree(reference, "native lights", writeThreeObject(group));
  const expected = dir.getWorldDirection(new Vector3());
  expect(expected.distanceTo(new Vector3(...sun.direction))).toBeLessThan(1e-6);
  expect(sun.shadow.camera.left).toBe(-8);
  expect(sun.shadow.normalBias).toBe(0.2);
  expect(s.distance).toBe(7);
  expect(s.angle).toBe(0.6);
  expect(s.penumbra).toBe(0.5);
  expect(p.intensity).toBe(2 * Math.PI);
  expect(p.distance).toBe(9);
  expect(
    sky.getWorldUp(new Vector3()).distanceTo(new Vector3(...h.axis)),
  ).toBeLessThan(1e-5);
  expect(h.children[0].matrixWorld[12]).toBeCloseTo(
    resolveWorldTransform(child).elements[12],
    5,
  );
  expect(sh.sh.coefficients[4]).toEqual([0.2, 0.3, 0.4]);
  expect(rect.width).toBe(3);
  expect(rect.height).toBe(5);
  expect(rect.intensity).toBe(4.5);
});

it("retains imported target identities, ambient colors and asymmetric shadow cameras", () => {
  // An r187 scene whose directional and spot lights share a Group target.
  const document = reference("imported lights");
  const native = parseThreeObject(document),
    out = readByThree(
      reference,
      "imported lights export",
      writeThreeObject(native.root),
    );
  const [, a, , c, h] = out.children;
  expect(out.sharedTarget).toBe(true);
  expect(a.shadow.camera.right).toBe(7);
  expect(c.isAmbientLight).toBe(true);
  expect(c.color).toBe(0x8090ab);
  expect(c.intensity).toBeCloseTo(3);
  expect(h.isHemisphereLight).toBe(true);
  expect(h.groundColor).toBe(0xff0000);
  native.dispose();
});

it("converts native scene ambient irradiance into r187 radiance including high intensity", () => {
  const root = new Scene();
  root.ambientLight[0] = 4;
  root.ambientLight[1] = 2;
  root.add(new Group());
  const ambient = readByThree(
    reference,
    "scene ambient light",
    writeThreeObject(root),
  );
  expect(ambient.intensity).toBeCloseTo(4 * Math.PI);
  expect(ambient.color[0]).toBe(1);
  expect(ambient.color[1]).toBeCloseTo(0.5, 2);
  expect(ambient.color[2]).toBe(0);
});

it("round-trips distance decay, shadow focus, packed map aspect and spot range with r187", () => {
  // Both sides are read after updateMatrices, which derives the shadow camera lens.
  const source = reference("shadow lens");
  const native = parseThreeObject(source.document),
    { spot: light, point: p } = readByThree(
      reference,
      "shadow lens export",
      writeThreeObject(native.root),
    );
  expect(light.decay).toBe(1.25);
  expect(p.decay).toBe(0);
  expect(light.shadow.focus).toBe(0.7);
  const lens = source.spot.shadow.camera;
  expect(light.shadow.camera.aspect).toBeCloseTo(lens.aspect, 8);
  expect(light.shadow.camera.fov).toBeCloseTo(lens.fov, 8);
  expect(light.shadow.camera.far).toBe(20);
  native.dispose();
});
