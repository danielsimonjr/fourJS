import { it, expect } from "vitest";
import { createStlLoader } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("decodes an r187 binary facet and rejects a truncated body", async () => {
  const r187 = recording.inOrder("binary facet");

  const data = new ArrayBuffer(134);
  const view = new DataView(data);
  view.setUint32(80, 1, true);
  [0, 0, 1, -2, 0, 0, 2, 0, 0, 0, 1, 0].forEach((n, i) =>
    view.setFloat32(84 + 4 * i, n, true),
  );
  const ref = r187("ref");
  const loader = createStlLoader();
  const actual = await loader.load(new Response(data), "model.stl");
  expect(actual.positions).toEqual(ref.attributes.position.array);
  expect(actual.normals).toEqual(ref.attributes.normal.array);
  await expect(
    loader.load(new Response(data.slice(0, -1)), "short.stl"),
  ).rejects.toThrow();
});
