import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { BufferGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { Node, OrthographicCamera, resolveWorldTransform } from "@fourjs/scene";
import { createShaderTransformReader } from "../src/shader-transform.js";

const array = (value) =>
  typeof value === "number"
    ? [value]
    : (value.toArray?.() ?? Array.from(value));

it("compares captured and explicit poses against all six r187 model and object node scopes", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(-2, 0, 0, 2, 0, 0, 0, 1.7, 0),
  });
  const refGeometry = new T.BufferGeometry().setAttribute(
    "position",
    new T.BufferAttribute(geometry.positions, 3),
  );
  const camera = new OrthographicCamera(),
    tc = new T.OrthographicCamera();
  const root = new Node(),
    fixed = new Node(),
    tr = new T.Group(),
    tf = new T.Object3D(),
    tm = new T.Mesh(refGeometry);
  root.add(fixed);
  tr.add(tf);
  camera.position.set(0.15, 0.2, 1.7);
  tc.position.set(0.15, 0.2, 1.7);
  camera.updateViewMatrix();
  tc.updateMatrixWorld();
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
      const refCurrent = new T.ModelNode(scope),
        refExplicit = new T.Object3DNode(scope, tf);
      for (let i = 0; i < 3; i++) {
        root.position.set(i, -i / 3, 0);
        tr.position.set(i, -i / 3, 0);
        fixed.position.set(0.4, 0.5, 0.6);
        tf.position.set(0.4, 0.5, 0.6);
        tf.rotation.set(0.24 * i, 0.1, -0.15);
        fixed.rotation.set(...tf.quaternion.toArray());
        tm.rotation.set(-0.2, i * 0.14, 0.3);
        tm.position.set(i * 0.35, 0.2, 0.1);
        tm.scale.set(0.6 + i, 1.1, 2 - i / 2);
        tf.scale.set(1.2 + i / 3, 1.7, 2);
        fixed.scale.set(1.2 + i / 3, 1.7, 2);
        if (i === 2 && member === "radius") {
          geometry.positions[0] = -3;
          geometry.markDirty();
          refGeometry.computeBoundingSphere();
        }
        tr.updateMatrixWorld();
        tm.updateMatrixWorld();
        captured.fromArray(tm.matrixWorld.elements);
        const frame = { camera: tc, object: tm };
        refCurrent.update(frame);
        refExplicit.update(frame);
        for (const [actual, expected] of [
          [current(draw), refCurrent.uniformNode.value],
          [explicit(draw), refExplicit.uniformNode.value],
        ]) {
          const a = array(actual),
            e = array(expected);
          expect(a.length).toBe(e.length);
          for (let j = 0; j < a.length; j++) expect(a[j]).toBeCloseTo(e[j], 9);
        }
      }
    }
    const camReader = createShaderTransformReader("direction", camera),
      tcReader = new T.Object3DNode("direction", tc);
    tcReader.update({ camera: tc, object: tm });
    expect(array(camReader(draw))).toEqual(
      tcReader.uniformNode.value.toArray(),
    );
    expect(resolveWorldTransform(fixed)).not.toBe(captured);
    const view = new T.Matrix4().multiplyMatrices(
      tc.matrixWorldInverse,
      tm.matrixWorld,
    );
    for (const [member, expected] of [
      ["modelView", view],
      ["inverseWorld", tm.matrixWorld.clone().invert()],
      ["normal", new T.Matrix3().getNormalMatrix(tm.matrixWorld)],
      ["normalView", new T.Matrix3().getNormalMatrix(view)],
    ]) {
      const measure = createShaderTransformReader(member);
      const a = array(measure(draw)),
        e = expected.elements;
      for (let j = 0; j < e.length; j++) expect(a[j]).toBeCloseTo(e[j], 9);
    }
    const inverse = createShaderTransformReader("inverseWorld");
    tm.scale.set(0, 1, 2);
    tm.updateMatrixWorld();
    captured.fromArray(tm.matrixWorld.elements);
    expect(array(inverse(draw))).toEqual(
      tm.matrixWorld.clone().invert().elements,
    );
    tm.scale.set(1, 1, 2);
    tm.updateMatrixWorld();
    captured.fromArray(tm.matrixWorld.elements);
    const recovered = array(inverse(draw));
    const expected = tm.matrixWorld.clone().invert().elements;
    for (let i = 0; i < expected.length; i++)
      expect(recovered[i]).toBeCloseTo(expected[i], 9);
  } finally {
    refGeometry.dispose();
    geometry.dispose();
  }
});
