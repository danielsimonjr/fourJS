import { Group } from "@fourjs/scene";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createLwoLoader } from "@fourjs/assets";
import { instantiateLwo } from "../src/lwo.js";
it("instantiates out-of-order parent layers and authored nonzero rotation pivots", async () => {
  const bytes = new Uint8Array(
    readFileSync(
      new URL("../../assets/tests/fixtures/lwo/hierarchy.lwo", import.meta.url),
    ),
  );
  const instance = instantiateLwo(
    await createLwoLoader().load(new Response(bytes), "hierarchy.lwo"),
  );
  const root = instance.scene.children[0],
    grandchild = root.children
      .find((c) => c.name === "ChildOfRoot0")!
      .children.find((c) => c.name === "GrandChildOfRoot0")!;
  expect(root.name).toBe("RootOfHierarchy");
  expect(grandchild.transform.pivot.x).toBeCloseTo(-0.8);
  expect(grandchild.transform.pivot.z).toBeCloseTo(1.35);
  grandchild.transform.scale.set(2, 2, 2);
  grandchild.transform.updateLocalMatrix();
  expect(grandchild.transform.localMatrix.elements[12]).toBeCloseTo(0.8);
  expect(grandchild.transform.localMatrix.elements[14]).toBeCloseTo(-1.35);
  expect(instance.meshes).toHaveLength(4);
  instance.dispose();
  expect(instance.meshes.every((m) => m.geometry.disposed)).toBe(true);
});

it("shares fallback surface materials across native line and point batches and cleans up failed builds", () => {
  const point = {
    mode: "points" as const,
    surface: "unknown",
    positions: new Float32Array([0, 0, 0]),
    indices: new Uint32Array([0]),
  };
  const line = {
    mode: "lines" as const,
    surface: "unknown",
    positions: new Float32Array([0, 0, 0, 1, 0, 0]),
    indices: new Uint32Array([0, 1]),
  };
  const layer = {
    id: 1,
    name: "marks",
    pivot: [0, 0, 0] as [number, number, number],
    primitives: [point, line],
  };
  const asset = {
    layers: [layer],
    surfaces: new Map<string, [number, number, number]>(),
  };
  const a = instantiateLwo(asset);
  expect(a.meshes[0].material).toBe(a.meshes[1].material);
  expect(a.meshes.map((m) => m.geometry.mode)).toEqual(["points", "lines"]);
  const parent = new Group();
  parent.add(a.scene);
  a.dispose();
  expect(parent.children).toHaveLength(0);
  expect(() =>
    instantiateLwo({
      ...asset,
      layers: [
        {
          ...layer,
          primitives: [point, { ...line, indices: new Uint32Array([0, 8]) }],
        },
      ],
    }),
  ).toThrow();
});
