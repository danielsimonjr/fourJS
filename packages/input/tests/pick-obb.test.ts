import { Box3, Matrix3, Matrix4, OBB, Vector3 } from "@fourjs/math";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import { pick } from "../src/index.js";

it("refines a rotated slender box beneath a nonuniformly scaled node", () => {
  const camera = new OrthographicCamera({
    left: -4,
    right: 4,
    top: 4,
    bottom: -4,
    near: 1,
    far: 20,
  });
  const node = new Group();
  node.transform.position.z = -5;
  node.transform.scale.set(2, 1, 0.5);
  const orientedBounds = new OBB(
    new Vector3(),
    new Vector3(1, 0.12, 0.4),
    new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(Math.PI / 4)),
  );
  const { min, max } = orientedBounds.getBoundingBox(new Box3());
  const broad = { node, boundsMin: min, boundsMax: max };
  expect(pick(camera, 0.25, -0.125, [broad])).toHaveLength(1);
  const precise = { ...broad, orientedBounds };
  expect(pick(camera, 0.25, -0.125, [precise])).toHaveLength(0);
  const hit = pick(camera, 0.25, 0.125, [precise]);
  expect(hit).toHaveLength(1);
  expect(hit[0].distance).toBeCloseTo(3.8);
  expect(hit[0].point.z).toBeCloseTo(-4.8);
});
