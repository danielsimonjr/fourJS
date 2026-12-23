import { describe, expect, it } from "vitest";
import { Group, OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { Box3, Vector3 } from "@fourjs/math";
import {
  TransformControls,
  type TransformAxis,
  type TransformMode,
  type TransformSpace,
} from "../src/transform-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function camera() {
  const c = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 50,
  });
  c.position.z = 8;
  return c;
}
describe("deterministic transform handles", () => {
  const cases: [TransformMode, TransformAxis, TransformSpace][] = [
    ["translate", "X", "world"],
    ["translate", "XY", "world"],
    ["translate", "Y", "local"],
    ["translate", "XYZ", "local"],
    ["rotate", "X", "world"],
    ["rotate", "Y", "local"],
    ["rotate", "Z", "world"],
    ["rotate", "E", "world"],
    ["rotate", "XYZE", "world"],
    ["scale", "X", "world"],
    ["scale", "XY", "local"],
    ["scale", "XYZ", "world"],
  ];
  it.each(cases)("matches r187 %s on %s in %s space", (mode, axis, space) => {
    const c = camera(),
      o = new Group(),
      p = new Group();
    p.add(o);
    p.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.25);
    p.position.set(0.2, -0.1, 0);
    p.scale.set(1.5, 1.5, 1.5);
    o.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.4);
    o.position.set(0.13, 0.2, 0);
    o.scale.set(0.8, 1.2, 1);
    const ctrl = new TransformControls(c, {
      mode,
      space,
      translationSnap: 0.25,
      rotationSnap: 0.125,
      scaleSnap: 0.2,
    }).attach(o);
    // The object r187 TransformControls leaves after the same drag.
    const expected = recording(`${mode} ${axis} ${space}`);
    expect(ctrl.begin(axis, 0.4, 0.35)).toBe(true);
    expect(ctrl.move(0.65, 0.56)).toBe(true);
    expect(ctrl.move(0.65, 0.56)).toBe(true);
    ctrl.end();
    for (const [a, b] of [
      [o.position, expected.position],
      [o.scale, expected.scale],
      [o.rotation, expected.rotation],
    ] as const)
      for (const [i, k] of (["x", "y", "z"] as const).entries())
        expect(a[k]).toBeCloseTo(b[i], 7);
    expect(o.rotation.w).toBeCloseTo(expected.rotation[3], 7);
  });
  it.each(["local", "world"] as const)(
    "bounds a snapped planar drag in parent coordinates (%s)",
    (space) => {
      const o = new Group(),
        parent = new Group();
      parent.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.25);
      parent.add(o);
      o.position.z = 0.3;
      const bounds = new Box3(
        new Vector3(-0.3, -0.4, -0.1),
        new Vector3(0.4, 0.3, 0.1),
      );
      const n = new TransformControls(camera(), {
        space,
        translationSnap: 0.25,
        translationBounds: bounds,
      }).attach(o);
      const moves = [
        [0.9, 0.9],
        [-0.8, -0.7],
        [0.2, 0.25],
      ];
      // The r187 object position after each move.
      const expected = recording(`bounded planar drag, ${space}`);
      n.begin("XY", 0.1, 0.1);
      for (const [i, [x, y]] of moves.entries()) {
        n.move(x, y);
        for (const [k, axis] of (["x", "y", "z"] as const).entries())
          expect(o.position[axis]).toBeCloseTo(expected[i][k], 8);
      }
      n.cancel();
      expect(o.position.toArray()).toEqual([0, 0, 0.3]);
    },
  );
  it("handles perspective depth conventions, cancellation, unsupported axes and singular frames", () => {
    const c = new PerspectiveCamera({
      near: 0.25,
      far: Infinity,
      aspect: 1,
      fieldOfView: Math.PI / 2,
    });
    c.position.z = 4;
    const p = new Group(),
      node = new Group();
    p.add(node);
    p.scale.set(2, 0.5, 1);
    p.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    node.transform.pivot.set(0.1, 0.2, 0);
    const ctrl = new TransformControls(c).attach(node);
    for (const depth of [
      "zero-to-one",
      "reversed-zero-to-one",
      "negative-one-to-one",
    ] as const) {
      c.updateProjectionMatrix(depth);
      expect(ctrl.begin("XY", 0, 0)).toBe(true);
      expect(ctrl.begin("Y", 0, 0)).toBe(false);
      expect(ctrl.move(0.25, 0)).toBe(true);
      expect(node.position.y).toBeCloseTo(-2);
      expect(node.position.x).toBeCloseTo(0);
      ctrl.cancel();
      expect(node.position.length()).toBe(0);
    }
    expect(ctrl.begin("E", 0, 0)).toBe(false);
    ctrl.options.mode = "rotate";
    expect(ctrl.begin("XY", 0, 0)).toBe(false);
    ctrl.options.rotationSnap = NaN;
    expect(() => ctrl.begin("E", 0, 0)).toThrow(RangeError);
    ctrl.options.rotationSnap = 0;
    node.transform.matrixAutoUpdate = false;
    expect(ctrl.begin("X", 0, 0)).toBe(false);
    node.transform.matrixAutoUpdate = true;
    node.transformAuthority = "physics";
    expect(ctrl.begin("X", 0, 0)).toBe(false);
    node.transformAuthority = "manual";
    p.scale.set(0, 1, 1);
    expect(ctrl.begin("X", 0, 0)).toBe(false);
    p.scale.set(1, 1, 1);
    ctrl.options.mode = "translate";
    expect(ctrl.begin("XY", NaN, 0)).toBe(false);
    ctrl.detach();
    expect(ctrl.object).toBeNull();
    expect(ctrl.move(0, 0)).toBe(false);
    ctrl.dispose();
  });
});
