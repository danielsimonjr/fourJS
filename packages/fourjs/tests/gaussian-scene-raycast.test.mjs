import * as T from "three";
import { GaussianSplat } from "three/addons/objects/GaussianSplat.js";
import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { GaussianSplatMesh } from "@fourjs/render";
import { Group, PerspectiveCamera } from "@fourjs/scene";
import { SceneRaycaster } from "../src/scene-raycaster.js";

it("queries the ellipsoids attached to a transformed mesh before and after its screen footprints update", () => {
  const positions = new Float32Array([
    0, 0, 0, 0.08, 0, -1.2, 0, 0, 1.4, 0.7, -0.15, -0.2,
  ]);
  const covariances = new Float32Array([
    0.14, 0.025, 0, 0.09, 0, 0.06, 0.08, -0.012, 0.006, 0.1, 0, 0.04, 0.03, 0,
    0, 0.03, 0, 0.03, 0.07, 0.015, 0, 0.04, 0, 0.002,
  ]);
  const colors = new Uint8Array([
    210, 10, 5, 255, 15, 12, 190, 180, 50, 50, 50, 5, 80, 80, 90, 200,
  ]);
  const mesh = new GaussianSplatMesh({ positions, covariances, colors });
  const root = new Group();
  root.add(mesh);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("covariance", new T.BufferAttribute(covariances, 6));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 4, true));
  const gaussian = new GaussianSplat(geometry),
    group = new T.Group();
  group.add(gaussian);
  const nq = new SceneRaycaster(),
    rq = new T.Raycaster();
  const resultCounts = [];
  try {
    for (const transformed of [false, true]) {
      if (transformed) {
        root.position.set(0.25, -0.2, -0.5);
        group.position.set(0.25, -0.2, -0.5);
        root.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.31);
        group.rotation.y = 0.31;
        mesh.scale.set(1.3, 0.7, 1.8);
        gaussian.scale.set(1.3, 0.7, 1.8);
      }
      group.updateMatrixWorld(true);
      for (const prepared of [false, true]) {
        if (prepared) {
          const c = new PerspectiveCamera();
          c.position.z = 5;
          mesh.updateSplats(c, 30, 20);
        }
        for (const [x, y, z, near, far] of [
          [0, 0, 4, 0, 20],
          [0, 0, 4, 3.9, 20],
          [0, 0, 4, 0, 4.6],
          [0, 0, 0, 0, 20],
          [0.65, -0.15, 3, 0, 20],
          [5, 5, 5, 0, 20],
        ]) {
          // Aim the same local line through nested transforms, including nonuniform scaling.
          const origin = new T.Vector3(x, y, z).applyMatrix4(
            gaussian.matrixWorld,
          );
          const direction = new T.Vector3(0, 0, -1).transformDirection(
            gaussian.matrixWorld,
          );
          rq.set(origin, direction);
          rq.near = nq.near = near;
          rq.far = nq.far = far;
          nq.set(
            new Vector3(...origin.toArray()),
            new Vector3(...direction.toArray()).multiplyScalar(7),
          );
          const expected = rq.intersectObject(group),
            actual = nq.intersectObject(root);
          expect(actual.map((h) => h.index)).toEqual(
            expected.map((h) => h.index),
          );
          actual.forEach((h, i) => {
            expect(h.object).toBe(mesh);
            expect(h.distance).toBeCloseTo(expected[i].distance, 5);
            for (const axis of ["x", "y", "z"])
              expect(h.point[axis]).toBeCloseTo(expected[i].point[axis], 5);
          });
          resultCounts.push(actual.length);
        }
      }
    }
    expect(resultCounts).toContain(0);
    expect(Math.max(...resultCounts)).toBeGreaterThan(1);
    mesh.scale.set(0, 1, 1);
    expect(nq.intersectObject(root)).toHaveLength(0);
  } finally {
    mesh.dispose();
    gaussian.geometry.dispose();
    gaussian.material.dispose();
    geometry.dispose();
  }
});
