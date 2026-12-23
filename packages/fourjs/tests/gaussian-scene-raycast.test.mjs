import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { GaussianSplatMesh } from "@fourjs/render";
import { Group, PerspectiveCamera } from "@fourjs/scene";
import { SceneRaycaster } from "../src/scene-raycaster.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("queries the ellipsoids attached to a transformed mesh before and after its screen footprints update", () => {
  const r187 = recording.inOrder("splat hits");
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
  const nq = new SceneRaycaster();
  const resultCounts = [];
  try {
    for (const transformed of [false, true]) {
      if (transformed) {
        root.position.set(0.25, -0.2, -0.5);
        root.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.31);
        mesh.scale.set(1.3, 0.7, 1.8);
      }
      for (const prepared of [false, true]) {
        if (prepared) {
          const c = new PerspectiveCamera();
          c.position.z = 5;
          mesh.updateSplats(c, 30, 20);
        }
        for (const [near, far] of [
          [0, 20], // local origin (0, 0, 4)
          [3.9, 20], // (0, 0, 4)
          [0, 4.6], // (0, 0, 4)
          [0, 20], // (0, 0, 0)
          [0, 20], // (0.65, -0.15, 3)
          [0, 20], // (5, 5, 5)
        ]) {
          // Aim the same local -Z line through nested transforms, including nonuniform
          // scaling. r187 supplied the world rays and their hits.
          nq.near = near;
          nq.far = far;
          nq.set(
            new Vector3(...r187("origin")),
            new Vector3(...r187("direction")).multiplyScalar(7),
          );
          const expected = r187("hits"),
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
  }
});
