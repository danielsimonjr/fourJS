import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { Node, OrthographicCamera, resolveWorldTransform } from "@fourjs/scene";
import { createShaderTransformReader } from "../src/shader-transform.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const array = (value) =>
  typeof value === "number"
    ? [value]
    : (value.toArray?.() ?? Array.from(value));

it("compares captured and explicit poses against all six recorded r187 model and object node scopes", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(-2, 0, 0, 2, 0, 0, 0, 1.7, 0),
  });
  const camera = new OrthographicCamera();
  const root = new Node(),
    fixed = new Node();

  // Rotations of the fixed node and world matrices of the drawn mesh, both
  // composed by three r187 from Euler angles, for three animation steps.
  const poses = reference("poses");
  root.add(fixed);
  camera.position.set(0.15, 0.2, 1.7);
  camera.updateViewMatrix();
  const captured = new Matrix4(),
    draw = { view: { camera }, item: { geometry, worldMatrix: captured } };
  try {
    for (const [member, scope] of Object.entries({
      world: "worldMatrix",
      position: "position",
      viewPosition: "viewPosition",
      direction: "direction",
      scale: "scale",
      radius: "radius",
    })) {
      const current = createShaderTransformReader(member),
        explicit = createShaderTransformReader(member, fixed);

      for (let i = 0; i < 3; i++) {
        const { rotation, meshWorld } = poses[i];
        root.position.set(i, -i / 3, 0);
        fixed.position.set(0.4, 0.5, 0.6);
        fixed.rotation.set(...rotation);
        fixed.scale.set(1.2 + i / 3, 1.7, 2);
        if (i === 2 && member === "radius") {
          geometry.positions[0] = -3;
          geometry.markDirty();
        }
        captured.fromArray(meshWorld);
        const expected = reference(`${scope} at step ${i}`);
        for (const [actual, e] of [
          [current(draw), expected.model],
          [explicit(draw), expected.object],
        ]) {
          const a = array(actual);
          expect(a.length).toBe(e.length);
          for (let j = 0; j < a.length; j++) expect(a[j]).toBeCloseTo(e[j], 9);
        }
      }
    }
    const camReader = createShaderTransformReader("direction", camera);
    expect(array(camReader(draw))).toEqual(reference("camera direction"));
    expect(resolveWorldTransform(fixed)).not.toBe(captured);
    const matrices = reference("mesh matrices at step 2");
    for (const [member, e] of Object.entries(matrices)) {
      const measure = createShaderTransformReader(member);
      const a = array(measure(draw));
      for (let j = 0; j < e.length; j++) expect(a[j]).toBeCloseTo(e[j], 9);
    }
    const inverse = createShaderTransformReader("inverseWorld");
    const singular = reference("singular mesh matrix");
    captured.fromArray(singular.world);
    expect(array(inverse(draw))).toEqual(singular.inverse);
    const { world, inverse: expected } = reference("recovered mesh matrix");
    captured.fromArray(world);
    const recovered = array(inverse(draw));
    for (let i = 0; i < expected.length; i++)
      expect(recovered[i]).toBeCloseTo(expected[i], 9);
  } finally {
    geometry.dispose();
  }
});
