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
