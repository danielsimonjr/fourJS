import { it, expect } from "vitest";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { createStlLoader } from "../src/index.js";

it("decodes an r187 binary facet and rejects a truncated body", async () => {
  const data = new ArrayBuffer(134);
  const view = new DataView(data);
  view.setUint32(80, 1, true);
  [0, 0, 1, -2, 0, 0, 2, 0, 0, 0, 1, 0].forEach((n, i) =>
    view.setFloat32(84 + 4 * i, n, true),
  );
  const ref = new STLLoader().parse(data);
  const loader = createStlLoader();
  const actual = await loader.load(new Response(data), "model.stl");
  expect(actual.positions).toEqual(ref.attributes.position.array);
  expect(actual.normals).toEqual(ref.attributes.normal.array);
  await expect(
    loader.load(new Response(data.slice(0, -1)), "short.stl"),
  ).rejects.toThrow();
});
