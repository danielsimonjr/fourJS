import { expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import {
  BufferGeometry,
  centerGeometry,
  orientGeometry,
  transformGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches the ordered r187 vertex and inverse-transpose normal transforms", () => {
  const positions = Float32Array.of(0, 0, 0, 3, -1, 2, 1, 3, 2, -1, 1, -1);
  const indices = Uint16Array.of(0, 1, 2, 0, 2, 3);
  let native = new BufferGeometry({ positions, indices });
  function check(step, next = native) {
    if (next !== native) {
      native.dispose();
      native = next;
    }
    const expected = reference(step);
    for (const [array, name] of [
      [native.positions, "position"],
      [native.normals, "normal"],
    ]) {
      const other = expected[name];
      expect(array).toHaveLength(other.length);
      for (const [i, n] of array.entries()) expect(n).toBeCloseTo(other[i], 5);
    }
  }
  try {
    expect(native.indices).toEqual(indices);
    expect(native.normals).toBeUndefined();
    native.computeVertexNormals();
    check("computed normals");
    native.normals[0] *= 3;
    native.normalizeNormals();
    check("normalized normals");
    check(
      "translated",
      transformGeometry(native, new Matrix4().makeTranslation(2, -1, 4)),
    );
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0.6, 0.8), 1.1);
    check(
      "rotated by a quaternion",
      transformGeometry(native, new Matrix4().makeRotationFromQuaternion(q)),
    );
    check(
      "rotated about Y",
      transformGeometry(native, new Matrix4().makeRotationY(-0.7)),
    );
    check(
      "rotated about Z",
      transformGeometry(native, new Matrix4().makeRotationZ(1.5)),
    );
    check(
      "scaled",
      transformGeometry(native, new Matrix4().makeScale(-2, 0.3, 1)),
    );
    check("oriented", orientGeometry(native, new Vector3(2, -1, 0.5)));
    check("centered", centerGeometry(native));
  } finally {
    native.dispose();
  }
});
