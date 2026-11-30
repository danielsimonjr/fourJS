import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Group, MorphWeights } from "@fourjs/scene";
import { createConvexHullFromObject, Mesh } from "../src/index.js";

it("builds an independent world-space hull from the posed vertices of a nested subtree", () => {
  const parent = new Group(),
    subtree = new Group();
  const base = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 2, 0, 0, 0, 2, 0),
    }),
    new UnlitMaterial(),
  );
  const apex = new Mesh(
    new BufferGeometry({
      positions: new Float32Array(9),
      positions1: Float32Array.of(0, 0, 4, 0, 0, 4, 0, 0, 4),
    }),
    new UnlitMaterial(),
  );
  parent.add(subtree);
  subtree.add(base, apex);
  parent.transform.position.set(10, 7, -3);
  subtree.transform.scale.set(-1, 2, 1);
  const weights = apex.addComponent(new MorphWeights([0.5]));
  const hull = createConvexHullFromObject(subtree);
  const p = new Vector3(9.75, 7.25, -2);
  expect(hull.faces).toHaveLength(4);
  expect(hull.containsPoint(p)).toBe(true);
  expect(hull.containsPoint(p.set(10, 7, 0))).toBe(false);
  weights.weights[0] = 1;
  expect(createConvexHullFromObject(subtree).containsPoint(p)).toBe(true);
  expect(hull.containsPoint(p)).toBe(false);
  expect(() => createConvexHullFromObject(base)).toThrow(/noncoplanar/);
  expect(() => createConvexHullFromObject(new Group())).toThrow(/noncoplanar/);
});
