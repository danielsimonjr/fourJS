import * as T from "three";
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
  const out = new T.ObjectLoader().parse(
    JSON.parse(JSON.stringify(writeThreeObject(group))),
  );
  out.updateMatrixWorld(true);
  const [sun, s, p, h, sh, rect] = out.children;
  const direction = sun.target
    .getWorldPosition(new T.Vector3())
    .sub(sun.getWorldPosition(new T.Vector3()))
    .normalize();
  const expected = dir.getWorldDirection(new Vector3());
  expect(
    direction.distanceTo(new T.Vector3(...expected.toArray())),
  ).toBeLessThan(1e-6);
  expect(sun.shadow.camera.left).toBe(-8);
  expect(sun.shadow.normalBias).toBe(0.2);
  expect(s.distance).toBe(7);
  expect(s.angle).toBe(0.6);
  expect(s.penumbra).toBe(0.5);
  expect(p.intensity).toBe(2 * Math.PI);
  expect(p.distance).toBe(9);
  const hemi = h.children.find((x) => x.isHemisphereLight);
  expect(
    hemi
      .getWorldPosition(new T.Vector3())
      .normalize()
      .distanceTo(new T.Vector3(...sky.getWorldUp(new Vector3()).toArray())),
  ).toBeLessThan(1e-5);
  expect(h.children[0].matrixWorld.elements[12]).toBeCloseTo(
    resolveWorldTransform(child).elements[12],
    5,
  );
  expect(sh.sh.coefficients[4].toArray()).toEqual([0.2, 0.3, 0.4]);
  expect(rect.width).toBe(3);
  expect(rect.height).toBe(5);
  expect(rect.intensity).toBe(4.5);
});

it("retains imported target identities, ambient colors and asymmetric shadow cameras", () => {
  const scene = new T.Scene(),
    target = new T.Group(),
    sun = new T.DirectionalLight(),
    spot = new T.SpotLight(),
    ambient = new T.AmbientLight(0x8090ab, 3),
    sky = new T.HemisphereLight(0xeeff33, 0xff0000, 2);
  sun.target = target;
  spot.target = target;
  target.position.set(1, 2, 3);
  sun.shadow.camera.left = -2;
  sun.shadow.camera.right = 7;
  sky.position.set(2, -2, 1);
  scene.add(target, sun, spot, ambient, sky);
  const native = parseThreeObject(scene.toJSON()),
    out = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(writeThreeObject(native.root))),
    );
  const [dest, a, b, c, h] = out.children;
  expect(a.target).toBe(dest);
  expect(b.target).toBe(dest);
  expect(a.shadow.camera.right).toBe(7);
  expect(c.isAmbientLight).toBe(true);
  expect(c.color.getHex()).toBe(0x8090ab);
  expect(c.intensity).toBeCloseTo(3);
  expect(h.isHemisphereLight).toBe(true);
  expect(h.groundColor.getHex()).toBe(0xff0000);
  native.dispose();
});

it("converts native scene ambient irradiance into r187 radiance including high intensity", () => {
  const root = new Scene();
  root.ambientLight[0] = 4;
  root.ambientLight[1] = 2;
  root.add(new Group());
  const out = new T.ObjectLoader().parse(writeThreeObject(root));
  const ambient = out.children.find((node) => node.isAmbientLight);
  expect(ambient.intensity).toBeCloseTo(4 * Math.PI);
  expect(ambient.color.r).toBe(1);
  expect(ambient.color.g).toBeCloseTo(0.5, 2);
  expect(ambient.color.b).toBe(0);
});

it("round-trips distance decay, shadow focus, packed map aspect and spot range with r187", () => {
  const root = new T.Group(),
    spot = new T.SpotLight(0xffffff, 2, 20, 0.45, 0.2, 1.25),
    point = new T.PointLight(0xff8080, 3, 7, 0);
  spot.shadow.focus = 0.7;
  spot.shadow.aspect = 1.2;
  spot.shadow.mapSize.set(512, 256);
  root.add(spot, spot.target, point);
  const native = parseThreeObject(root.toJSON()),
    out = new T.ObjectLoader().parse(writeThreeObject(native.root));
  const [light, , p] = out.children;
  expect(light.decay).toBe(1.25);
  expect(p.decay).toBe(0);
  expect(light.shadow.focus).toBe(0.7);
  light.shadow.updateMatrices(light);
  spot.shadow.updateMatrices(spot);
  expect(light.shadow.camera.aspect).toBeCloseTo(spot.shadow.camera.aspect, 8);
  expect(light.shadow.camera.fov).toBeCloseTo(spot.shadow.camera.fov, 8);
  expect(light.shadow.camera.far).toBe(20);
  native.dispose();
});
