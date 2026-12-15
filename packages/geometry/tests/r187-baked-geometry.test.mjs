import * as T from "three";
import { expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import {
  BufferGeometry,
  centerGeometry,
  orientGeometry,
  transformGeometry,
} from "../src/index.js";

it("matches the ordered r187 vertex and inverse-transpose normal transforms", () => {
  const positions = Float32Array.of(0, 0, 0, 3, -1, 2, 1, 3, 2, -1, 1, -1);
  const indices = Uint16Array.of(0, 1, 2, 0, 2, 3);
  let native = new BufferGeometry({ positions, indices });
  const ref = new T.BufferGeometry();
  ref.setAttribute("position", new T.BufferAttribute(positions.slice(), 3));
  ref.setIndex(new T.BufferAttribute(indices.slice(), 1));
  function check(next = native) {
    if (next !== native) {
      native.dispose();
      native = next;
    }
    for (const [array, name] of [
      [native.positions, "position"],
      [native.normals, "normal"],
    ]) {
      const other = ref.getAttribute(name).array;
      expect(array).toHaveLength(other.length);
      for (const [i, n] of array.entries()) expect(n).toBeCloseTo(other[i], 5);
    }
  }
  try {
    expect(native.indices).toEqual(ref.getIndex().array);
    expect(native.normals !== undefined).toBe(ref.hasAttribute("normal"));
    native.computeVertexNormals();
    ref.computeVertexNormals();
    check();
    native.normals[0] *= 3;
    ref.getAttribute("normal").array[0] *= 3;
    native.normalizeNormals();
    ref.normalizeNormals();
    check();
    ref.applyMatrix4(new T.Matrix4().makeTranslation(2, -1, 4));
    check(transformGeometry(native, new Matrix4().makeTranslation(2, -1, 4)));
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0.6, 0.8), 1.1);
    ref.applyQuaternion(new T.Quaternion(...q.toArray()));
    check(
      transformGeometry(native, new Matrix4().makeRotationFromQuaternion(q)),
    );
    ref.rotateY(-0.7);
    check(transformGeometry(native, new Matrix4().makeRotationY(-0.7)));
    ref.rotateZ(1.5);
    check(transformGeometry(native, new Matrix4().makeRotationZ(1.5)));
    ref.scale(-2, 0.3, 1);
    check(transformGeometry(native, new Matrix4().makeScale(-2, 0.3, 1)));
    ref.lookAt(new T.Vector3(2, -1, 0.5));
    check(orientGeometry(native, new Vector3(2, -1, 0.5)));
    ref.center();
    check(centerGeometry(native));
  } finally {
    native.dispose();
    ref.dispose();
  }
});
