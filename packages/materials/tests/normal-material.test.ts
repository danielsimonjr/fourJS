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

it("selects the normal or bump sampler, its UV channel, and live strength", () => {
  const normalMap = {} as MaterialTexture,
    bumpMap = {} as MaterialTexture;
  const tangent = createNormalMaterial({
    normalMap,
    bumpMap,
    normalScale: [-0.5, 0.8],
    normalMapTransform: { texCoord: 1 },
  });
  expect(tangent.reflection.attributes).toContain("uv1");
  expect(tangent.getTexture("normalMap")).toBe(normalMap);
  expect(() => tangent.getTexture("bumpMap")).toThrow();
  expect(tangent.getUniform("normalScale")[0]).toBe(-0.5);
  const object = createNormalMaterial({ normalSpace: "object", normalMap });
  expect(() => object.getUniform("normalScale")).toThrow();
  const bump = createNormalMaterial({
    bumpMap,
    bumpMapTransform: { texCoord: 1 },
    bumpScale: -2,
  });
  expect(bump.reflection.attributes).toContain("uv1");
  expect(bump.getUniform("bumpScale")[0]).toBe(-2);
});

it("accepts working shader inputs and validates normal and opacity types", () => {
  const m = createNormalMaterial(
    { preserveOpacity: true, opacity: 0.4 },
    (b) => ({ normal: b.constant([0, 0, 1]) }),
  );
  expect(m.opacity).toBe(0.4);
  expect(m.graph.alphaDiscard).toBeUndefined();
  expect(() =>
    createNormalMaterial({}, (b) => ({ normal: b.constant(1) })),
  ).toThrow(/vec3/);
  expect(() =>
    createNormalMaterial({}, (b) => ({ opacity: b.constant([1, 1]) })),
  ).toThrow(/float/);
});

it("uses an authored position for both rasterization and facet normals", () => {
  const material = createNormalMaterial(
    { flatShading: true, displacementMap: {} as MaterialTexture },
    (b) => ({
      position: b.attribute("position").add(b.constant([0, 0, 1])),
    }),
  );
  expect(material.graph.positionOffset).toBeDefined();
  expect(material.reflection.textures).toHaveLength(0);
  expect(material.graph.nodes.some((node) => node.kind === "interpolate")).toBe(
    true,
  );
  expect(() =>
    createNormalMaterial({}, (b) => ({ position: b.constant(1) })),
  ).toThrow(/vec3/);
  material.dispose();
});
