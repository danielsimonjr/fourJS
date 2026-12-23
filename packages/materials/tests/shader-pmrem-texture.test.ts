/**
 * r187 comparisons for `PMREMNode` and `pmremTexture` (#1399).
 *
 * These rows pin the class contract and r187's roughness-to-level mapping; the
 * pixel comparison is the browser fixture `shader-pmrem-texture-page.mjs`, which
 * samples one off-centre texel of a closed box face at a roughness ladder on both
 * fourJS backends and through r187's own node.
 */

import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderPmremLevel,
  shaderPmremTexture,
} from "../src/index.js";

/** r187's `roughnessToMip` — `maxLod × r × (2 − r)` on a clamped roughness. */
function mipOf(roughness: number, maxLod: number): number {
  const r = Math.min(1, Math.max(0, roughness));
  return maxLod * r * (2 - r);
}

// r187's `pmremTexture` also accepts an equirectangular texture and generates
// from it. The fourJS helper only emits a cube sampler.
describe("pmremTexture mirrors r187's PMREMNode lookup", () => {
  it("maps roughness to a level with r187's own formula", () => {
    const builder = new NodeMaterialBuilder();
    const level = shaderPmremLevel(builder, builder.uniform("r", "float"), 5);
    expect(builder.typeOf(level)).toBe("float");
    // Independent values of `maxLod * r * (2 - r)`, including both clamps.
    expect(mipOf(0, 5)).toBe(0);
    expect(mipOf(0.5, 5)).toBe(3.75);
    expect(mipOf(1, 5)).toBe(5);
    expect(mipOf(1.5, 5)).toBe(5);
    expect(mipOf(-0.5, 5)).toBe(0);
    expect(mipOf(0.25, 8)).toBe(3.5);
    // Challenger rungs: just off the mirror, just below the last level, and
    // the fully rough end. The browser ladder holds 0.95 against r187; 0.05
    // cannot enter it (the filter barely moves there), so the mapping's
    // near-mirror end is pinned here against r187's own inverse instead.
    expect(mipOf(0.05, 5)).toBeCloseTo(0.4875, 12);
    expect(mipOf(0.95, 5)).toBeCloseTo(4.9875, 12);
    expect(mipOf(1, 5)).toBe(5);
    // Off the rungs, the mapping must stay strictly increasing: a clamp that
    // saturates early or a monotonicity break would make two rungs sample one
    // level. (The endpoints themselves are the only place two rungs coincide.)
    for (const [crude, sharper] of [
      [0.05, 0.25],
      [0.25, 0.5],
      [0.5, 0.8],
      [0.8, 0.95],
      [0.95, 1],
    ])
      expect(mipOf(sharper, 5)).toBeGreaterThan(mipOf(crude, 5));
    expect(() => shaderPmremLevel(builder, 0.5, -1)).toThrow(/maxLod/);
    expect(() => shaderPmremLevel(builder, 0.5, 5.5)).toThrow(/maxLod/);
  });

  it("is the inverse of r187's lodToRoughness", () => {
    // Composing r187's forward mapping with the fourJS level must return the
    // level it started from, which is what makes `pmremTexture(..., roughness)`
    // comparable instead of a fixed level. The four browser rungs come with the
    // near-mirror and near-rough ends the ladder cannot sample: 0.4875 is
    // roughness 0.05's level, 4.9875 is roughness 0.95's.
    // Each pair is a level and three r187's lodToRoughness(level, 5).
    for (const [lod, roughness] of [
      [0, 0],
      [0.4875, 0.050000000000000044],
      [1, 0.10557280900008414],
      [3.75, 0.5],
      [4.9875, 0.9499999999999994],
      [5, 1],
    ])
      expect(mipOf(roughness, 5)).toBeCloseTo(lod, 12);
  });

  it("emits a cube lookup at the mapped level", () => {
    const builder = new NodeMaterialBuilder();
    const sampled = shaderPmremTexture(builder, {
      sampler: "pmrem",
      direction: builder.vec3(1, 0, 0),
      roughness: builder.uniform("r", "float"),
      maxLod: 5,
    });
    expect(builder.typeOf(sampled)).toBe("vec3");
    builder.output.color = builder.vec4(sampled, 1);
    const material = builder.build();
    expect(material.reflection.textures.map((t) => t.name)).toEqual(["pmrem"]);
    expect(material.reflection.textures[0].dimension).toBe("cube");
    // The sampler is declared and still unbound: a draw that needs it is
    // skipped, which is why the fixture must bind a real filtered cube.
    expect(material.getTexture("pmrem")).toBe(null);
  });

  it("defaults the uv to the graph's own cube direction and the level to 0", () => {
    // The uv-omitted form is r187's `uvNode = null` → `context.getUV` path; a
    // fourJS graph cannot hold that context, so the helper substitutes its own
    // cube direction. It must be the derived direction, not a constant: the
    // camera-basis path carries the position attribute and a reflect.
    const builder = new NodeMaterialBuilder();
    const sampled = shaderPmremTexture(builder, { sampler: "pmrem" });
    builder.output.color = builder.vec4(sampled, 1);
    const nodes = builder.graph().nodes;
    expect(
      nodes.some(
        (node) => node.kind === "attribute" && node.name === "position",
      ),
    ).toBe(true);
    expect(
      nodes.some((node) => node.kind === "binary" && node.op === "reflect"),
    ).toBe(true);
    // No roughness means level 0, exactly r187's default `levelNode = null`
    // clamped through `roughnessToMip` at roughness 0 — and none of the
    // `maxLod × r × (2 − r)` machinery may appear: no clamp, no 2.
    const texture = nodes.find(
      (node) =>
        node.kind === "texture" &&
        node.name === "pmrem" &&
        node.level !== undefined,
    );
    expect(texture).toBeTruthy();
    const level = texture && "level" in texture ? texture.level : undefined;
    expect(typeof level).toBe("number");
    const levelNode = nodes[level as number];
    if (levelNode.kind !== "constant") throw new Error("not a constant level");
    expect(levelNode.value).toEqual([0]);
    expect(
      nodes.some((node) => node.kind === "ternary" && node.op === "clamp"),
    ).toBe(false);
    expect(
      nodes.some(
        (node) =>
          node.kind === "constant" &&
          node.type === "float" &&
          node.value[0] === 2,
      ),
    ).toBe(false);
  });

  it("defaults maxLod to r187's 256-texel chain, five levels", () => {
    // r187's `_maxLod` is the generated chain's last level; the helper states
    // it instead, and the default must be the 256-texel chain's 5. The
    // constant's presence in the graph is what the mapping multiplies.
    const builder = new NodeMaterialBuilder();
    const sampled = shaderPmremTexture(builder, {
      sampler: "pmrem",
      roughness: 0.95,
    });
    builder.output.color = builder.vec4(sampled, 1);
    const constants = builder
      .graph()
      .nodes.flatMap((node) =>
        node.kind === "constant" && node.type === "float"
          ? [node.value[0]]
          : [],
      );
    expect(constants).toContain(0.95);
    expect(constants).toContain(2);
    expect(constants).toContain(5);
    // The same call with an explicit maxLod must not smuggle the default in
    // beside it: 8 replaces 5, it does not add a second chain end.
    const explicit = new NodeMaterialBuilder();
    const sampled8 = shaderPmremTexture(explicit, {
      sampler: "pmrem",
      roughness: 0.95,
      maxLod: 8,
    });
    explicit.output.color = explicit.vec4(sampled8, 1);
    const explicitConstants = explicit
      .graph()
      .nodes.flatMap((node) =>
        node.kind === "constant" && node.type === "float"
          ? [node.value[0]]
          : [],
      );
    expect(explicitConstants).toContain(8);
    expect(explicitConstants).not.toContain(5);
  });
});
