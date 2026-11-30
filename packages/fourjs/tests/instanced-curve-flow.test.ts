import { expect, it } from "vitest";
import { decodeFloat16 } from "@fourjs/core";
import { BufferAttribute, boxGeometry } from "@fourjs/geometry";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import * as THREE from "three";
import { InstancedFlow } from "three/addons/modifiers/CurveModifier.js";
import { InstancedCurveFlow } from "../src/index.js";

const circle = {
  length: Math.PI * 2,
  getPointAt(t: number, out = new Vector3()) {
    return out.set(Math.cos(2 * Math.PI * t), Math.sin(2 * Math.PI * t), 0);
  },
  getTangentAt(t: number, out = new Vector3()) {
    return out.set(-Math.sin(2 * Math.PI * t), Math.cos(2 * Math.PI * t), 0);
  },
};
class Circle extends THREE.Curve<THREE.Vector3> {
  constructor() {
    super();
  }
  getPoint(t: number, out = new THREE.Vector3()) {
    return out.set(Math.cos(2 * Math.PI * t), Math.sin(2 * Math.PI * t), 0);
  }
  override getTangentAt(t: number, out = new THREE.Vector3()) {
    return out.set(-Math.sin(2 * Math.PI * t), Math.cos(2 * Math.PI * t), 0);
  }
}
it("stores r187 curve frames in four half-float rows per slot and updates only the selected region", () => {
  const g = boxGeometry();
  new BufferAttribute(new Float32Array(g.vertexCount), 1).attach(
    g,
    "curveInstance",
  );
  const flow = new InstancedCurveFlow(2, 2, g, {
      bend: false,
      shade: (b, n) => b.vec4(n, 1),
    }),
    tg = new THREE.BoxGeometry(),
    tm = new THREE.MeshBasicMaterial(),
    reference = new InstancedFlow(2, 2, tg, tm);
  const version = flow.splineTexture.version;
  flow.updateCurve(1, circle);
  reference.updateCurve(1, new Circle());
  expect(flow.splineTexture.getDirtyRegion(version)).toMatchObject({
    x: 0,
    y: 4,
    width: 1024,
    height: 4,
  });
  const words = new Uint16Array(flow.splineTexture.data!.buffer),
    ref = reference.splineTexture.image.data as Uint16Array;
  let max = 0;
  for (let i = 1024 * 16; i < words.length; i++)
    max = Math.max(
      max,
      Math.abs(decodeFloat16(words[i]) - decodeFloat16(ref[i])),
    );
  expect(max).toBeLessThan(0.001);
  flow.setCurve(0, 1);
  flow.setCurve(1, 1);
  flow.moveIndividualAlongCurve(1, -0.3);
  flow.moveAlongCurve(0.2);
  const record = flow.object3D.geometry.getAttribute("curveInstance_")!;
  expect(record.array[2]).toBe(0);
  expect(record.array[5]).toBeCloseTo(-0.3);
  const copy = flow.splineTexture.data!.slice(),
    revision = flow.splineTexture.version;
  expect(() =>
    flow.updateCurve(1, {
      ...circle,
      getPointAt: () => new Vector3(Infinity, 0, 0),
    }),
  ).toThrow(/half-float/);
  expect(flow.splineTexture.data).toEqual(copy);
  expect(flow.splineTexture.version).toBe(revision);
  flow.updateCurve(1, { ...circle, length: 12 });
  expect(record.array[0]).toBe(12);
  expect(record.array[3]).toBe(12);
  const root = new Group();
  root.add(flow.object3D);
  flow.dispose();
  flow.dispose();
  expect(root.children).toHaveLength(0);
  expect(g.disposed).toBe(false);
  expect(flow.splineTexture.disposed).toBe(true);
  expect(() => flow.moveAlongCurve(0)).toThrow(/disposed/);
  reference.splineTexture.dispose();
  tm.dispose();
  tg.dispose();
  g.dispose();
});
it("validates dimensions, slot assignments and finite updates", () => {
  const g = boxGeometry();
  expect(() => new InstancedCurveFlow(0, 2, g)).toThrow(RangeError);
  expect(() => new InstancedCurveFlow(1, 0, g)).toThrow(RangeError);
  expect(
    () => new InstancedCurveFlow(1, 1, g, { spineOffset: Infinity }),
  ).toThrow(RangeError);
  expect(
    () =>
      new InstancedCurveFlow(1, 1, g, {
        shade: () => {
          throw Error("invalid shading");
        },
      }),
  ).toThrow("invalid shading");
  const flow = new InstancedCurveFlow(2, 1, g);
  expect(() => flow.setCurve(0, 0)).toThrow(/empty/);
  expect(() => flow.setCurve(3, 0)).toThrow(RangeError);
  expect(() => flow.updateCurve(-1, circle)).toThrow(RangeError);
  expect(() => flow.updateCurve(0, { ...circle, length: 0 })).toThrow(
    RangeError,
  );
  expect(() => flow.updateCurve(0, { ...circle, length: 1e-99 })).toThrow(
    RangeError,
  );
  flow.updateCurve(0, circle);
  expect(() => flow.moveIndividualAlongCurve(0, Infinity)).toThrow(RangeError);
  flow.dispose();
  g.dispose();
  expect(() => new InstancedCurveFlow(1, 1, g)).toThrow(/live/);
});
