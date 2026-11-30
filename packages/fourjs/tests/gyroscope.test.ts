import {
  Group,
  Gyroscope,
  reparentPreservingWorld,
  resolveWorldTransform,
  PoseBuffer,
} from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { Mesh, buildInterpolatedRenderList } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import * as THREE from "three";
import { Gyroscope as ThreeGyroscope } from "three/addons/misc/Gyroscope.js";
import { expect, it } from "vitest";

it("matches r187 world matrices for reflected, rotated and nonuniform parent transforms", () => {
  const outer = new Group(),
    gyro = new Gyroscope(),
    reference = new THREE.Group(),
    model = new ThreeGyroscope();
  const geo = planeGeometry(),
    mat = new UnlitMaterial(),
    mesh = new Mesh(geo, mat),
    child = new THREE.Group();
  outer.add(gyro);
  gyro.add(mesh);
  reference.add(model);
  model.add(child);
  mesh.position.set(1, 2, 3);
  child.position.set(1, 2, 3);
  for (const sx of [-2, 1.5])
    for (const scale of [-1, 2])
      for (const a of [0, 0.3, 2.8]) {
        outer.position.set(1, 2, 3);
        outer.scale.set(sx, 2, 3);
        outer.rotation.setFromAxisAngle(new Vector3(0, 1, 0), a);
        reference.position.set(1, 2, 3);
        reference.scale.set(sx, 2, 3);
        reference.rotation.y = a;
        gyro.position.set(3, -1, 2);
        gyro.scale.set(scale, 1, 2);
        gyro.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.7);
        model.position.set(3, -1, 2);
        model.scale.set(scale, 1, 2);
        model.rotation.z = 0.7;
        reference.updateMatrixWorld(true);
        const expected = child.matrixWorld.elements;
        for (const m of [
          resolveWorldTransform(mesh),
          buildInterpolatedRenderList(outer, new PoseBuffer(), 0.5, [])[0]
            .worldMatrix,
        ])
          expected.forEach((v, i) => expect(m.elements[i]).toBeCloseTo(v, 10));
      }
  const world = resolveWorldTransform(gyro).clone(),
    next = new Group();
  next.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
  next.scale.set(-2, 3, 1);
  reparentPreservingWorld(gyro, next);
  world.elements.forEach((v, i) =>
    expect(resolveWorldTransform(gyro).elements[i]).toBeCloseTo(v, 10),
  );
  mesh.dispose();
  geo.dispose();
  mat.dispose();
});
