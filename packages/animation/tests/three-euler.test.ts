import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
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

const orders: EulerOrder[] = ["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"];
function sameRotation(node: Group, ref: THREE.Object3D) {
  const q = node.rotation,
    r = ref.quaternion;
  expect(
    [q.x, q.y, q.z, q.w].map((v, i) => Math.abs(v - r.toArray()[i])),
  ).toEqual(Array(4).fill(expect.closeTo(0, 5)));
}

describe.each(orders)("Three Euler animation in %s order", (order) => {
  it("matches mixed scalar tracks, preserves whole turns and leaves unanimated axes intact", () => {
    const threeRoot = new THREE.Group(),
      child = new THREE.Group();
    child.name = "Elbow.L";
    threeRoot.add(child);
    child.rotation.set(0.3, 2 * Math.PI + 0.4, -0.5, order);
    const authored = new THREE.AnimationClip("euler", 2, [
      new THREE.NumberKeyframeTrack(
        "Elbow.L.rotation[x]",
        [0, 0.5, 2],
        [0.3, 1.2, -0.3],
      ),
      new THREE.NumberKeyframeTrack(
        "Elbow.L.rotation[z]",
        [0, 1, 2],
        [-0.5, -1.4, 2],
        THREE.InterpolateSmooth,
      ),
    ]);
    const reference = new THREE.AnimationMixer(threeRoot);
    const action = reference.clipAction(authored);
    action.zeroSlopeAtStart = false;
    action.zeroSlopeAtEnd = false;
    action.setLoop(THREE.LoopOnce, 1).play();
    const root = new Group(),
      node = new Group();
    node.name = child.name;
    node.transformAuthority = "animation";
    root.add(node);
    const target = new SceneAnimationTarget(root);
    setAnimationEulerRotation(
      node,
      new Euler(0.3, 2 * Math.PI + 0.4, -0.5, order),
    );
    const curve = parseThreeAnimationClip(authored.toJSON(), {
        mapPath: (path) => path,
      }),
      native = new AnimationActionMixer(target);
    native.action(curve).play();
    for (const dt of [0.125, 0.125, 0.25, 0.25, 0.25, 0.125]) {
      reference.update(dt);
      native.advance(dt);
      sameRotation(node, child);
      expect(
        createBinding(target, '["Elbow.L"].eulerRotation[y]').get(),
      ).toBeCloseTo(2 * Math.PI + 0.4);
    }
  });
  it("reads an externally written quaternion before applying another Euler channel", () => {
    const ref = new THREE.Object3D(),
      node = new Group();
    ref.rotation.order = order;
    setAnimationEulerRotation(node, new Euler(0, 0, 0, order));
    node.transformAuthority = "animation";
    const target = new SceneAnimationTarget(node),
      x = createBinding(target, ".eulerRotation[x]");
    const source = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-0.8, 0.24, 0.9, "XZY"),
    );
    ref.quaternion.copy(source);
    node.rotation.set(source.x, source.y, source.z, source.w);
    expect(x.get()).toBeCloseTo(ref.rotation.x, 6);
    ref.rotation.x = 0.5;
    x.set(0.5);
    sameRotation(node, ref);
  });
});

it("plays a full rotation vector, an order change, and imported quaternion tracks on the same target", () => {
  const node = new Group();
  node.transformAuthority = "animation";
  const target = new SceneAnimationTarget(node),
    ref = new THREE.Object3D();
  const original = new THREE.AnimationClip("full", 1, [
    new THREE.VectorKeyframeTrack(
      ".rotation",
      [0, 1],
      [0.1, 0.2, 0.3, 0.9, -0.6, 0.7],
    ),
  ]);
  const mixer = new AnimationMixer(target).play(
    parseThreeAnimationClip(original.toJSON()),
  );
  mixer.seek(0.5);
  ref.rotation.set(0.5, -0.2, 0.5);
  sameRotation(node, ref);
  const keys = new THREE.AnimationClip("order", 1, [
    new THREE.StringKeyframeTrack(".rotation[order]", [0, 0.5], ["XYZ", "ZXY"]),
  ]);
  new AnimationMixer(target)
    .play(parseThreeAnimationClip(keys.toJSON()))
    .seek(0.75);
  ref.rotation.order = "ZXY";
  sameRotation(node, ref);
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(1, 0.6, -0.4),
  );
  const rotation = new THREE.QuaternionKeyframeTrack(
    ".quaternion",
    [0, 1],
    [0, 0, 0, 1, ...quat.toArray()],
  );
  new AnimationMixer(target)
    .play(
      parseThreeAnimationClip(
        new THREE.AnimationClip("orientation", 1, [rotation]).toJSON(),
      ),
    )
    .seek(0.5);
  ref.quaternion.slerpQuaternions(new THREE.Quaternion(), quat, 0.5);
  sameRotation(node, ref);
  const angles = createBinding(target, ".eulerRotation").get() as Vector3;
  expect(angles.x).toBeCloseTo(ref.rotation.x);
  expect(angles.y).toBeCloseTo(ref.rotation.y);
  expect(angles.z).toBeCloseTo(ref.rotation.z);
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
