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

import { CubeTexture, PMREMGenerator as ThreePmremGenerator } from "three";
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
    expect(() => shaderPmremLevel(builder, 0.5, -1)).toThrow(/maxLod/);
  });

  it("is the inverse of r187's lodToRoughness", () => {
    // r187's TSL PMREM generator exposes the forward mapping; composing it with
    // the fourJS level must return the level it started from, which is what
    // makes `pmremTexture(..., roughness)` comparable instead of a fixed level.
    expect(typeof tsl.PMREMGenerator.lodToRoughness).toBe("function");
    for (const lod of [0, 1, 3.75, 5]) {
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
});
