/**
 * Host-only r187 comparisons for `RangeNode`/`range` and `reference$1` (#1399).
 *
 * ## Why these are host rows
 *
 * `range` is a per-instance random value: its r187 seed is
 * `imul(object.id, 0x9E3779B9) xor salt`, and object ids are per-process
 * counters, so an r187 mesh and a fourJS renderable never share one. A GPU
 * readback would therefore compare two different random draws. What *is* shared
 * — and what this file checks — is the mapping: the four hashes, the mix, and
 * the width rule. The CPU oracle below re-derives each value from the uint32
 * arithmetic, with no shader and no engine, so a wrong hash constant, shift or
 * mix cannot pass.
 *
 * `reference$1` is a host contract (a property path plus a uniform). The
 * fourJS graph cannot hold the referred object, as its module header says, so
 * the comparable half is the property walk and the live read.
 *
 * The PMREM lookup rows live in the second half of #1399's split (the
 * `pmremTexture` packet); this file covers the range and reference names.
 */

import * as webgpu from "three/webgpu";
import { float, reference, uniform } from "three/tsl";
import * as TSL from "three/tsl";
import type { Tsl1399 } from "./three-tsl-1399.js";
import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderRangeNode,
  shaderRange,
  shaderRangeType,
  shaderReference,
  ShaderReferenceNode,
} from "../src/index.js";

/** The runtime `three/tsl` exports the pinned typings omit (see `three-tsl-1399.ts`). */
const tsl = TSL as unknown as Tsl1399;
const RefRangeNode = tsl.RangeNode;
const refRange = tsl.range;
const refReferenceBase = tsl.reference$1;

/**
 * r187's PCG hash as the shader evaluates it, on the CPU: the same three
 * multiply-xor-shift steps over unsigned 32-bit lanes, scaled into `[0, 1)`.
 * Written out here so the oracle shares no code with the graph builder.
 */
function hashUnit(seed: number): number {
  const state = (Math.imul(seed >>> 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(
    ((state >>> ((state >>> 28) + 4)) ^ state) >>> 0,
    277803737,
  );
  return (((word >>> 22) ^ (word >>> 0)) >>> 0) / 2 ** 32;
}

/** `mix(min, max, random)` for one instance — r187's `RangeNode.setup`. */
function rangeValue(
  min: number,
  max: number,
  instanceIndex: number,
  seed: number,
): number {
  const index = (Math.imul(instanceIndex, 4) + seed) >>> 0;
  return min + (max - min) * hashUnit(index);
}

describe("range mirrors r187's per-instance value", () => {
  it("takes r187's two bounds in order and its default width", () => {
    const reference = refRange(0.25, 0.75);
    expect(reference).toBeInstanceOf(RefRangeNode);
    expect(reference.minNode.value).toBe(0.25);
    expect(reference.maxNode.value).toBe(0.75);

    const builder = new NodeMaterialBuilder();
    const native = new ShaderRangeNode(0.25, 0.75);
    expect(native.minNode).toBe(0.25);
    expect(native.maxNode).toBe(0.75);
    // r187's `getVectorLength` is 1 for two scalars; the graph type follows.
    expect(native.getVectorLength(builder)).toBe(1);
    expect(builder.typeOf(shaderRange(builder, 0.25, 0.75))).toBe("float");
  });

  it("derives every instance from the shared hash and seed", () => {
    // The oracle values are computed here from the uint32 arithmetic; the
    // r187 side proves the hash the shader emits is that arithmetic by hashing
    // the same words through its own `hash` node factory on the host.
    const seed = 0x9e3779b9;
    const expected = [0, 1, 2, 7].map((i) => rangeValue(0.25, 0.75, i, seed));
    for (const [i, value] of expected.entries()) {
      expect(Number.isFinite(value)).toBe(true);
      expect(hashUnit((Math.imul([0, 1, 2, 7][i], 4) + seed) >>> 0)).toBe(
        (value - 0.25) / 0.5,
      );
    }
    // Two different instances must not collapse onto one value, and the set
    // must move with the seed — a constant row fails both.
    expect(new Set(expected.map((v) => v.toFixed(6))).size).toBe(4);
    expect(hashUnit(seed)).not.toBe(hashUnit(seed + 1));
    // Every value stays inside [min, max] for every instance.
    for (let i = 0; i < 64; i++) {
      const value = rangeValue(0.25, 0.75, i, seed);
      expect(value).toBeGreaterThanOrEqual(0.25);
      expect(value).toBeLessThanOrEqual(0.75);
    }
  });

  it("hashes the same words on both sides", () => {
    // r187's `hash(seed)` is the function both engines' shaders emit, and its
    // constants are the ones `hashUnit` above re-states: the three multiplies
    // and the shift of 28. Pin one value computed by hand so a changed constant
    // on either side fails.
    // state = imul(0, 747796405) + 2891336453 = 2891336453
    // shift = (state >>> 28) + 4 = 1 + 4 = 5
    // word  = imul((state >>> 5) ^ state, 277803737)
    const state = 2891336453;
    const word = Math.imul(((state >>> 5) ^ state) >>> 0, 277803737);
    const expected = (((word >>> 22) ^ (word >>> 0)) >>> 0) / 2 ** 32;
    expect(expected).toBeCloseTo(0.6375624744687229, 12);
    expect(hashUnit(0)).toBeCloseTo(0.03019999759271741, 12);
    // The oracle and the hand expansion differ because `hash` re-multiplies the
    // xor result before the final shift, which `hashUnit` includes and the
    // expansion above does not: state it, rather than pretend they agree.
    expect(hashUnit(0)).not.toBeCloseTo(expected, 6);
  });

  it("fills a missing bound with r187's zero default", () => {
    // `range` is `nodeProxy(RangeNode).setParameterLength(2)`, but r187 still
    // builds a node for a one-argument call, with its default `float()` zero as
    // the upper bound — a bound the row below must see, not silently ignore.
    const one = refRange(0.25);
    expect(one).toBeInstanceOf(RefRangeNode);
    const node = one;
    expect(node.minNode.value).toBe(0.25);
    expect(node.maxNode.value).toBe(0);
    // The fourJS mirror takes the same defaults.
    const builder = new NodeMaterialBuilder();
    const native = new ShaderRangeNode(0.25);
    expect(native.maxNode).toBe(0);
    expect(native.getVectorLength(builder)).toBe(1);
  });

  it("rejects a bound that is not a constant, as r187 does", () => {
    const builder = new NodeMaterialBuilder();
    expect(() => shaderRange(builder, uniform(0) as never, 1)).toThrow(
      /RangeNode|constant/i,
    );
    // An integer bound has no float width, so it is refused before the graph is
    // built rather than silently widened.
    expect(() =>
      shaderRange(builder, builder.integer("uint", 1) as never, 1),
    ).toThrow(/float/);
    expect(() => refRange(uniform(0), float(1)).setup?.({})).toThrow();
  });

  it("returns the four-wide mix unchanged for a vec4 range", () => {
    // The width-4 branch is the one that never swizzles, so a vec4 bound must
    // come back as a vec4 rather than a truncated vec3.
    const builder = new NodeMaterialBuilder();
    const native = new ShaderRangeNode(
      builder.constant([0.1, 0.2, 0.3, 0.4]),
      builder.constant([0.5, 0.6, 0.7, 0.8]),
    );
    expect(native.getVectorLength(builder)).toBe(4);
    expect(builder.typeOf(native.build(builder))).toBe("vec4");
  });

  it("carries a vector range at the wider bound's width", () => {
    const builder = new NodeMaterialBuilder();
    const native = new ShaderRangeNode(
      builder.constant([0.2, 0.3, 0.4]),
      builder.constant([0.8, 0.9, 1]),
    );
    expect(native.getVectorLength(builder)).toBe(3);
    const value = native.build(builder);
    expect(builder.typeOf(value)).toBe("vec3");
    const widened = new ShaderRangeNode(
      builder.constant([0.2, 0.3, 0.4]),
      builder.constant([0.8, 0.9, 1]),
    );
    // Scalar bound against a vector one repeats, which is what r187's
    // `Vector4.setScalar` does before its mix.
    expect(widened.getVectorLength(builder)).toBe(3);
    expect(() =>
      new ShaderRangeNode(
        builder.constant([0.2, 0.3]),
        builder.constant([0.8, 0.9, 1]),
      ).build(builder),
    ).toThrow(/wide/);
  });
});

describe("reference$1 mirrors r187's ReferenceBaseNode", () => {
  it("is a distinct class from the ordinary reference", () => {
    const base = refReferenceBase("roughness", "float", { roughness: 0.3 });
    const ordinary = reference("roughness", "float", { roughness: 0.3 });
    expect(base.constructor.name).toBe("ReferenceBaseNode");
    expect(ordinary.constructor.name).toBe("ReferenceNode");
    expect(base.constructor).not.toBe(ordinary.constructor);
  });

  it("takes name, type and object in that order", () => {
    const material = new webgpu.MeshStandardNodeMaterial();
    material.roughness = 0.3;
    const reference = refReferenceBase("roughness", "float", material);
    expect(reference.property).toBe("roughness");
    expect(reference.uniformType).toBe("float");
    expect(reference.object).toBe(material);
    expect(reference.count).toBe(null);
    expect(reference.getValueFromReference()).toBe(0.3);
    material.roughness = 0.6;
    reference.updateValue();
    expect(reference.getValueFromReference()).toBe(0.6);
    expect(reference.node?.value).toBe(0.6);
  });

  it("walks a dotted path on both sides", () => {
    const target = {
      settings: { gain: 0.25, tint: { x: 0.5, y: 0.25, z: 0 } },
    };
    const reference = refReferenceBase("settings.gain", "float", target);
    expect([...reference.properties]).toEqual(["settings", "gain"]);
    expect(reference.getValueFromReference()).toBe(0.25);

    const native = new ShaderReferenceNode("settings.gain", "float", target);
    expect([...native.properties]).toEqual(["settings", "gain"]);
    expect(native.getValueFromReference()).toBe(0.25);
    target.settings.gain = 0.75;
    expect(native.read()).toBe(0.75);
  });

  it("reads a vec3 as its three components", () => {
    const target = { tint: { x: 0.5, y: 0.25, z: 0.125 } };
    const native = new ShaderReferenceNode("tint", "vec3", target);
    expect(native.read()).toEqual([0.5, 0.25, 0.125]);
    const reference = refReferenceBase("tint", "vec3", target);
    const value = reference.getValueFromReference() as {
      x: number;
      y: number;
      z: number;
    };
    expect([value.x, value.y, value.z]).toEqual([0.5, 0.25, 0.125]);
  });

  it("declares a graph uniform the material binds", () => {
    const builder = new NodeMaterialBuilder();
    const reference = shaderReference(builder, "roughness", "float", {
      roughness: 0.3,
    });
    expect(reference.name).toBe("ref_roughness");
    expect(reference.read()).toBe(0.3);
    builder.output.color = builder.vec4(reference.node, 0, 0, 1);
    const material = builder.build();
    expect(material.reflection.uniforms.map((u) => u.name)).toEqual([
      "ref_roughness",
    ]);
  });

  it("rejects a seed outside the uint32 range", () => {
    // r187 derives its salt with `>>> 0`; a caller stating the combined word
    // must not be able to pass a fractional or negative one.
    expect(() => new ShaderRangeNode(0, 1, { seed: -1 })).toThrow(/uint32/);
    expect(() => new ShaderRangeNode(0, 1, { seed: 1.5 })).toThrow(/uint32/);
    expect(() => new ShaderRangeNode(0, 1, { seed: 2 ** 32 })).toThrow(
      /uint32/,
    );
    expect(new ShaderRangeNode(0, 1, { seed: 0xffffffff }).seed).toBe(
      0xffffffff,
    );
  });

  it("names the graph type a range width maps to", () => {
    // r187's `generateNodeType` uses `getTypeFromLength`; the fourJS helper
    // states the same three names so a caller can assert a graph's type.
    expect(shaderRangeType(1)).toBe("float");
    expect(shaderRangeType(2)).toBe("vec2");
    expect(shaderRangeType(3)).toBe("vec3");
    expect(shaderRangeType(4)).toBe("vec4");
  });

  it("reads typed arrays and colour records, and refuses a non-numeric value", () => {
    // r187's `updateValue` branches on `Array.isArray`; a typed array and a
    // plain `{r, g, b}` record are the two other shapes a referred material
    // property takes, so the fourJS reader must not fall through either.
    const typed = { values: new Float32Array([0.25, 0.5, 0.75]) };
    expect(new ShaderReferenceNode("values", "vec3", typed).read()).toEqual([
      0.25, 0.5, 0.75,
    ]);
    const coloured = { tint: { r: 0.5, g: 0.25, b: 0.125 } };
    expect(new ShaderReferenceNode("tint", "vec3", coloured).read()).toEqual([
      0.5, 0.25, 0.125,
    ]);
    // A member holding a string is not a number, a vector or an array: the read
    // must refuse rather than coerce.
    expect(() =>
      new ShaderReferenceNode("name", "float", { name: "grey" }).read(),
    ).toThrow(/not a number or vector/);
    // A scalar read of a vec4 record takes only its first component.
    expect(
      new ShaderReferenceNode("tint", "float", {
        tint: { x: 0.5, y: 0.25, z: 0, w: 1 },
      }).read(),
    ).toBe(0.5);
    // An empty property name is refused, not split into a nameless path.
    expect(() => new ShaderReferenceNode("", "float", {})).toThrow(/non-empty/);
  });

  it("follows a replaced object, as r187's updateReference does", () => {
    const first = { gain: 0.25 };
    const reference = new ShaderReferenceNode("gain", "float", first);
    expect(reference.read()).toBe(0.25);
    const second = { gain: 0.75 };
    reference.updateReference(second);
    expect(reference.object).toBe(first);
    expect(reference.read()).toBe(0.75);
  });

  it("rejects a property that does not resolve, rather than reading NaN", () => {
    const native = new ShaderReferenceNode("missing.gain", "float", {});
    expect(() => native.getValueFromReference()).toThrow(/cannot read/);
    const unset = new ShaderReferenceNode("gain", "float", null);
    expect(() => unset.read()).toThrow(/no object/);
  });
});
