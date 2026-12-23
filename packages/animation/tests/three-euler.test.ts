import { describe, expect, it, vi } from "vitest";
import { Euler, Vector3, type EulerOrder } from "@fourjs/math";
import { Group } from "@fourjs/scene";
import {
  AnimationMixer,
  AnimationActionMixer,
  SceneAnimationTarget,
  createBinding,
  numberAdapter,
  parseThreeAnimationClip,
  setAnimationEulerRotation,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const orders: EulerOrder[] = ["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"];
/** Compares with an r187 quaternion, given as x, y, z, w. */
function sameRotation(node: Group, expected: number[]) {
  const q = node.rotation;
  expect([q.x, q.y, q.z, q.w].map((v, i) => Math.abs(v - expected[i]))).toEqual(
    Array(4).fill(expect.closeTo(0, 5)),
  );
}

describe.each(orders)("Three Euler animation in %s order", (order) => {
  it("matches mixed scalar tracks, preserves whole turns and leaves unanimated axes intact", () => {
    const steps = [0.125, 0.125, 0.25, 0.25, 0.25, 0.125];
    // The clip as r187 writes it, and the child's quaternion after each step.
    const reference = recording(`${order} mixed tracks`);
    const root = new Group(),
      node = new Group();
    node.name = "Elbow.L";
    node.transformAuthority = "animation";
    root.add(node);
    const target = new SceneAnimationTarget(root);
    setAnimationEulerRotation(
      node,
      new Euler(0.3, 2 * Math.PI + 0.4, -0.5, order),
    );
    const curve = parseThreeAnimationClip(reference.clip, {
        mapPath: (path) => path,
      }),
      native = new AnimationActionMixer(target);
    native.action(curve).play();
    for (const [i, dt] of steps.entries()) {
      native.advance(dt);
      sameRotation(node, reference.rotations[i]);
      expect(
        createBinding(target, '["Elbow.L"].eulerRotation[y]').get(),
      ).toBeCloseTo(2 * Math.PI + 0.4);
    }
  });
  it("reads an externally written quaternion before applying another Euler channel", () => {
    // An r187 object's quaternion, the Euler x it reads back in this order, and
    // its quaternion after x is set to 0.5.
    const reference = recording(`${order} external quaternion`);
    const node = new Group();
    setAnimationEulerRotation(node, new Euler(0, 0, 0, order));
    node.transformAuthority = "animation";
    const target = new SceneAnimationTarget(node),
      x = createBinding(target, ".eulerRotation[x]");
    const [qx, qy, qz, qw] = reference.source;
    node.rotation.set(qx, qy, qz, qw);
    expect(x.get()).toBeCloseTo(reference.x, 6);
    x.set(0.5);
    sameRotation(node, reference.edited);
  });
});

it("plays a full rotation vector, an order change, and imported quaternion tracks on the same target", () => {
  // Three clips as r187 writes them, the r187 quaternion each one leads to, and
  // the final Euler angles.
  const reference = recording("rotation, order and quaternion clips");
  const node = new Group();
  node.transformAuthority = "animation";
  const target = new SceneAnimationTarget(node);
  for (const [i, time] of [0.5, 0.75, 0.5].entries()) {
    new AnimationMixer(target)
      .play(parseThreeAnimationClip(reference.clips[i]))
      .seek(time);
    sameRotation(node, reference.rotations[i]);
  }
  const angles = createBinding(target, ".eulerRotation").get() as Vector3;
  expect(angles.x).toBeCloseTo(reference.angles.x);
  expect(angles.y).toBeCloseTo(reference.angles.y);
  expect(angles.z).toBeCloseTo(reference.angles.z);
  const authority = vi.spyOn(console, "warn").mockImplementation(() => {});
  node.transformAuthority = "physics";
  const before = node.rotation.clone();
  try {
    createBinding(target, ".eulerRotation.x").set(1.5);
    expect(node.rotation.equals(before)).toBe(true);
  } finally {
    authority.mockRestore();
  }
  node.transformAuthority = "animation";
  expect(() =>
    createBinding(target, ".eulerRotation.order").set("XXX"),
  ).toThrow(/order/);
  expect(() => createBinding(target, ".eulerRotation", numberAdapter)).toThrow(
    /type/,
  );
  expect(() => createBinding(target, ".eulerRotation.w")).toThrow(/Euler/);
  expect(() => createBinding(target, ".eulerRotation.x.more")).toThrow(/Euler/);
});
