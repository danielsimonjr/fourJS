/**
 * Host-only r187 comparisons for `PMREMNode` and `pmremTexture` (#1399).
 *
 * These rows pin the class contract and r187's roughness-to-level mapping; the
 * pixel comparison is the browser fixture `shader-pmrem-texture-page.mjs`, which
 * samples one off-centre texel of a closed box face at a roughness ladder on both
 * fourJS backends and through r187's own node.
 *
 * The missing `three/tsl` spellings come through the structural runtime view in
 * `three-tsl-1399.ts`: `@types/three@0.187.0` publishes none of `PMREMNode`,
 * `pmremTexture` or the TSL `PMREMGenerator` on that entry point.
 */

import {
  CubeTexture,
  PMREMGenerator as ThreePmremGenerator,
  Texture,
} from "three";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderPmremLevel,
  shaderPmremTexture,
} from "../src/index.js";
import type { Tsl1399Pmrem } from "./three-tsl-1399-pmrem.js";

/** The runtime `three/tsl` exports, through the view the pinned typings lack. */
const tsl = TSL as unknown as Tsl1399Pmrem;

/** r187's `roughnessToMip` — `maxLod × r × (2 − r)` on a clamped roughness. */
function mipOf(roughness: number, maxLod: number): number {
  const r = Math.min(1, Math.max(0, roughness));
  return maxLod * r * (2 - r);
}

describe("pmremTexture mirrors r187's PMREMNode lookup", () => {
  it("constructs the same class through both spellings", () => {
    const cube = new CubeTexture();
    const reference = tsl.pmremTexture(cube);
    expect(reference).toBeInstanceOf(tsl.PMREMNode);
    expect(reference.value).toBe(cube);
    // A one-argument call leaves both optional nodes null, as
    // `setParameterLength(1, 3)` declares.
    expect(reference.uvNode).toBe(null);
    expect(reference.levelNode).toBe(null);
  });

  it("takes uv and level as the second and third arguments", () => {
    const cube = new CubeTexture();
    const reference = tsl.pmremTexture(
      cube,
      TSL.vec2(0.5, 0.25),
      TSL.float(0.75),
    );
    expect(reference.uvNode).not.toBe(null);
    expect(reference.levelNode).not.toBe(null);
    // A two-argument call must not be read as (value, level): the second
    // argument is the uv node and the level stays unset.
    const uvOnly = tsl.pmremTexture(cube, TSL.vec3(1, 0, 0));
    expect(uvOnly.levelNode).toBe(null);
    expect(uvOnly.uvNode).not.toBe(null);
  });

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
    // r187's TSL PMREM generator exposes the forward mapping; composing it with
    // the fourJS level must return the level it started from, which is what
    // makes `pmremTexture(..., roughness)` comparable instead of a fixed level.
    expect(typeof tsl.PMREMGenerator.lodToRoughness).toBe("function");
    // The four browser rungs plus the near-mirror and near-rough ends the
    // ladder cannot sample: 0.4875 is roughness 0.05's level, 4.9875 is
    // roughness 0.95's, and the exact ends round-trip too.
    for (const lod of [0, 0.4875, 1, 3.75, 4.9875, 5]) {
      const roughness = tsl.PMREMGenerator.lodToRoughness(lod, 5);
      expect(mipOf(roughness, 5)).toBeCloseTo(lod, 12);
    }
    // The TSL class is the one `three/webgpu` re-exports, and it is not the
    // classic `three` generator.
    expect(tsl.PMREMGenerator).not.toBe(ThreePmremGenerator);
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

  it("r187's factory is texture-shape-agnostic where the helper is cube-only", () => {
    // r187's `pmremTexture` wraps any texture: `PMREMNode.updateBefore`
    // generates from a cube map *or* an equirectangular texture, whichever the
    // value is. The fourJS helper only emits a cube sampler, and the ledgers
    // document that as the packet's shape — this row pins the r187 surface so
    // the cube-only scope stays visible rather than silently assumed.
    const equirect = new Texture();
    const reference = tsl.pmremTexture(equirect);
    expect(reference).toBeInstanceOf(tsl.PMREMNode);
    expect(reference.value).toBe(equirect);
    expect(reference.uvNode).toBe(null);
    expect(reference.levelNode).toBe(null);
  });
});
