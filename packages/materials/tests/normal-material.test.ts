import { expect, it } from "vitest";
import { createNormalMaterial, type MaterialTexture } from "../src/index.js";

it("selects normal streams and sidedness for smooth, faceted and displaced surfaces", () => {
  expect(createNormalMaterial().reflection.attributes).toContain("normal");
  for (const side of ["front", "back", "double"] as const) {
    const smooth = createNormalMaterial({ side });
    expect(
      smooth.graph.nodes.some((node) => node.kind === "faceDirection"),
    ).toBe(side === "double");
    const flat = createNormalMaterial({ flatShading: true, side });
    expect(flat.reflection.attributes).not.toContain("normal");
    expect(
      flat.graph.nodes.some(
        (node) => node.kind === "unary" && node.op === "dFdy",
      ),
    ).toBe(true);
  }
  const displacementMap = {} as MaterialTexture;
  const displaced = createNormalMaterial({
    flatShading: true,
    displacementMap,
    displacementMapTransform: { texCoord: 1 },
  });
  expect(displaced.graph.positionOffset).toBeDefined();
  expect(displaced.reflection.attributes).toEqual(
    expect.arrayContaining(["normal", "uv1"]),
  );
  expect(displaced.getTexture("displacementMap")).toBe(displacementMap);
  for (const options of [
    { transparent: true },
    { alphaToCoverage: true },
    { blendMode: "multiply" as const },
  ]) {
    expect(createNormalMaterial(options).graph.alphaDiscard).toBeUndefined();
  }
});
