import { expect, it } from "vitest";
import {
  createMatcapMaterial,
  analyzeShaderGraph,
  ShaderFunction,
  ShaderGraphBuilder,
  type MaterialTexture,
} from "../src/index.js";

it("retains named texture resources and serializable capture coordinates", () => {
  const matcap = {} as MaterialTexture,
    map = {} as MaterialTexture;
  const bare = createMatcapMaterial({ matcap });
  expect(bare.getTexture("matcap")).toBe(matcap);
  expect(Array.from(bare.getUniform("tint"))).toEqual([1, 1, 1, 1]);
  const mapped = createMatcapMaterial({
    matcap,
    map,
    color: [0.5, 1, 0, 0.75],
  });
  expect(mapped.getTexture("map")).toBe(map);
  expect(Array.from(mapped.getUniform("tint"))).toEqual([0.5, 1, 0, 0.75]);
  const b = new ShaderGraphBuilder("surface");
  const coord = b.matcapUv(undefined, undefined, undefined, true);
  b.output.color = b.vec4(coord, 0, 1);
  const fn = new ShaderFunction({
    name: "captureCoordinate",
    graph: JSON.parse(JSON.stringify(b.graph())) as ReturnType<typeof b.graph>,
    parameters: [],
    result: coord.nodeId,
  });
  const other = new ShaderGraphBuilder("surface");
  other.output.color = other.vec4(fn.call(other), 0, 1);
  expect(other.graph().nodes).toEqual(b.graph().nodes);
});

it("limits capture coordinates to three-component surface inputs in a fragment shader", () => {
  for (const domain of ["screen", "surface"] as const) {
    const builder = new ShaderGraphBuilder(domain);
    const p = builder.constant([0, 0, 1]),
      scalar = builder.constant(1);
    const uv = builder.matcapUv(p, domain === "surface" ? scalar : p, p);
    builder.output.color = builder.vec4(uv, 0, 1);
    expect(() => builder.graph()).toThrow(/matcapUv/);
  }
  const b = new ShaderGraphBuilder("surface"),
    p = b.constant([0, 0, 1]);
  b.output.positionOffset = b.vec3(b.matcapUv(p, p, p), 0);
  b.output.color = b.constant([1, 1, 1, 1]);
  expect(() => b.graph()).toThrow(/fragment-stage/);
});

it("builds the untextured fallback for front, back and two-sided normals", () => {
  for (const side of ["front", "back", "double"] as const) {
    const material = createMatcapMaterial({ side });
    expect(material.side).toBe(side);
    expect(material.graph.nodes.some((node) => node.kind === "matcapUv")).toBe(
      true,
    );
    expect(() => material.getTexture("matcap")).toThrow();
    material.dispose();
  }
  const defaultMaterial = createMatcapMaterial();
  expect(defaultMaterial.side).toBe("front");
  defaultMaterial.dispose();
});

it("multiplies independent alpha coverage into the matcap output", () => {
  const alphaMap = {} as MaterialTexture;
  const mask = createMatcapMaterial({
    alphaMap,
    alphaMapTransform: { texCoord: 1, repeat: [-1, 1], offset: [1, 0] },
    alphaCutoff: 0.35,
    alphaHash: true,
  });
  expect(mask.getTexture("alphaMap")).toBe(alphaMap);
  expect(mask.reflection.attributes).toContain("uv1");
  expect(mask.graph.alphaDiscard).toMatchObject({
    cutoff: 0.35,
    hash: true,
    opaque: true,
  });
  const opaque = createMatcapMaterial({ alphaMap });
  expect(opaque.graph.alphaDiscard?.opaque).toBe(true);
  expect(opaque.reflection.textures).toHaveLength(0);
  const blended = createMatcapMaterial({ alphaMap, transparent: true });
  expect(blended.graph.alphaDiscard).toBeUndefined();
  expect(blended.getTexture("alphaMap")).toBe(alphaMap);
  expect(
    createMatcapMaterial({ alphaCutoff: 0.5, alphaToCoverage: true }).graph
      .alphaDiscard,
  ).toMatchObject({ smooth: true, opaque: false });
});

it("derives flat capture normals without an authored normal stream", () => {
  for (const side of ["front", "back", "double"] as const) {
    const material = createMatcapMaterial({ flatShading: true, side });
    expect(material.reflection.attributes).not.toContain("normal");
    expect(
      material.graph.nodes.some((n) => n.kind === "unary" && n.op === "dFdy"),
    ).toBe(true);
    material.dispose();
  }
});

it("samples authored matcap normal maps in world space and validates their graph representation", () => {
  const normalMap = {} as MaterialTexture,
    bumpMap = {} as MaterialTexture;
  const m = createMatcapMaterial({
    normalMap,
    bumpMap,
    normalMapTransform: { texCoord: 1 },
    normalScale: [0.5, -0.5],
  });
  expect(m.getTexture("normalMap")).toBe(normalMap);
  expect(() => m.getTexture("bumpMap")).toThrow();
  expect(m.reflection.attributes).toContain("uv1");
  expect([...m.getUniform("normalScale")]).toEqual([0.5, -0.5]);
  expect(m.graph.alphaDiscard?.opaque).toBe(true);
  const nodes = m.graph.nodes.map((n) =>
    n.kind === "matcapUv" ? { ...n, worldNormal: 0 as unknown as true } : n,
  );
  expect(() => analyzeShaderGraph({ ...m.graph, nodes })).toThrow(
    /normal space/,
  );
});

it("prioritizes authored graph normals, coordinates, tint and opacity over mapped defaults", () => {
  const ignored = {} as MaterialTexture;
  const material = createMatcapMaterial(
    {
      normalMap: ignored,
      displacementMap: ignored,
      map: ignored,
      alphaMap: ignored,
      transparent: true,
      opacity: 0.25,
    },
    (b) => ({
      normal: b.uniform("direction", "vec3"),
      position: b.attribute("position").multiply(0.5),
      color: b.constant([0.75, 0.25, 1, 0.8]),
      opacity: b.constant(0.5),
      uniforms: { direction: [0.5, 1, 0.25] },
    }),
  );
  expect(material.reflection.textures).toHaveLength(0);
  expect(material.reflection.attributes).not.toContain("normal");
  expect(material.graph.nodes.some((n) => n.kind === "viewProjection")).toBe(
    true,
  );
  expect(material.graph.positionOffset).toBeDefined();
  expect(material.opacity).toBe(1);
  material.setUniform("direction", [0, -0.2, 0.8]);
  expect(material.getUniform("direction")[1]).toBeCloseTo(-0.2);
  material.dispose();
  expect(() =>
    createMatcapMaterial({}, (b) => ({ position: b.constant(1) })),
  ).toThrow(/position input/);
});
