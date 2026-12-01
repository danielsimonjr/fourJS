import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TransformControls as Reference } from "three/examples/jsm/controls/TransformControls.js";
import { Group, OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { Box3, Vector3 } from "@fourjs/math";
import {
  TransformControls,
  type TransformAxis,
  type TransformMode,
  type TransformSpace,
} from "../src/transform-controls.js";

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
    const rc = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 50),
      ro = new THREE.Object3D(),
      rp = new THREE.Object3D(),
      rs = new THREE.Scene();
    rc.position.z = 8;
    rp.add(ro);
    rs.add(rc, rp);
    rp.position.set(0.2, -0.1, 0);
    rp.rotation.z = 0.25;
    rp.scale.setScalar(1.5);
    ro.rotation.z = 0.4;
    ro.position.set(0.13, 0.2, 0);
    ro.scale.set(0.8, 1.2, 1);
    const reference = new Reference(rc);
    reference.attach(ro);
    reference.setMode(mode);
    reference.setSpace(space);
    reference.axis = axis;
    reference.setTranslationSnap(0.25);
    reference.setRotationSnap(0.125);
    reference.setScaleSnap(0.2);
    rs.add(reference.getHelper());
    rs.updateMatrixWorld(true);
    const pointer = (x: number, y: number, button: number) =>
      ({ x, y, button }) as Parameters<Reference["pointerDown"]>[0];
    reference.pointerDown(pointer(0.4, 0.35, 0));
    reference.pointerMove(pointer(0.65, 0.56, -1));
    expect(ctrl.begin(axis, 0.4, 0.35)).toBe(true);
    expect(ctrl.move(0.65, 0.56)).toBe(true);
    expect(ctrl.move(0.65, 0.56)).toBe(true);
    ctrl.end();
    for (const [a, b] of [
      [o.position, ro.position],
      [o.scale, ro.scale],
      [o.rotation, ro.quaternion],
    ] as const)
      for (const k of ["x", "y", "z"] as const)
        expect(a[k]).toBeCloseTo(b[k], 7);
    expect(o.rotation.w).toBeCloseTo(ro.quaternion.w, 7);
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
      const rc = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 50),
        rp = new THREE.Group(),
        ro = new THREE.Group(),
        scene = new THREE.Scene();
      rc.position.z = 8;
      rp.rotation.z = 0.25;
      ro.position.z = 0.3;
      rp.add(ro);
      const r = new Reference(rc);
      r.attach(ro);
      r.setSpace(space);
      r.setTranslationSnap(0.25);
      r.axis = "XY";
      Object.assign(r, {
        minX: -0.3,
        minY: -0.4,
        minZ: -0.1,
        maxX: 0.4,
        maxY: 0.3,
        maxZ: 0.1,
      });
      scene.add(rc, rp, r.getHelper());
      scene.updateMatrixWorld(true);
      const pointer = (x: number, y: number, button: number) =>
        ({ x, y, button }) as Parameters<Reference["pointerDown"]>[0];
      n.begin("XY", 0.1, 0.1);
      r.pointerDown(pointer(0.1, 0.1, 0));
      for (const [x, y] of [
        [0.9, 0.9],
        [-0.8, -0.7],
        [0.2, 0.25],
      ]) {
        n.move(x, y);
        r.pointerMove(pointer(x, y, -1));
        for (const axis of ["x", "y", "z"] as const)
          expect(o.position[axis]).toBeCloseTo(ro.position[axis], 8);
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
