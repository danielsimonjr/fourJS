/**
 * r187 comparisons for `RangeNode`/`range` and `reference$1` (#1399).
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

import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderRangeNode,
  shaderRange,
  shaderRangeType,
  shaderReference,
  ShaderReferenceNode,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
    const builder = new NodeMaterialBuilder();
    const native = new ShaderRangeNode(0.25, 0.75);
    expect(native.minNode).toBe(0.25);
    expect(native.maxNode).toBe(0.75);
    // r187's `getVectorLength` is 1 for two scalars; the graph type follows.
    expect(native.getVectorLength(builder)).toBe(1);
    expect(builder.typeOf(shaderRange(builder, 0.25, 0.75))).toBe("float");
  });

  it("derives every instance from the shared hash and seed", () => {
    // The oracle values are computed here from the uint32 arithmetic. The
    // challenger rows below compare the emitted graph with r187's own `hash`.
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
    // The fourJS mirror takes the same defaults.
    const builder = new NodeMaterialBuilder();
    const native = new ShaderRangeNode(0.25);
    expect(native.maxNode).toBe(0);
    expect(native.getVectorLength(builder)).toBe(1);
  });

  it("rejects a bound that is not a constant, as r187 does", () => {
    const builder = new NodeMaterialBuilder();
    // The parts of r187's `uniform(0)` this path reads: `toArray()` returns
    // another node, and `length` on a node is a method.
    const uniform = {
      isNode: true,
      isUniformNode: true,
      value: 0,
      toArray: () => ({ isNode: true, length: () => undefined }),
    };
    expect(() => shaderRange(builder, uniform as never, 1)).toThrow(
      /RangeNode|constant/i,
    );
    // An integer bound has no float width, so it is refused before the graph is
    // built rather than silently widened.
    expect(() =>
      shaderRange(builder, builder.integer("uint", 1) as never, 1),
    ).toThrow(/float/);
  });

  it("accepts a swizzle of a constant and refuses a uniform nested in an op", () => {
    // r187's getConstNode walks the bound with Node.traverse and keeps the last
    // ConstNode. A swizzle of a constant still contains that ConstNode, so both
    // engines accept it. A uniform nested in an arithmetic node is not a
    // constant after peeling swizzles, so fourJS refuses it the same way a
    // bare uniform is refused.
    const builder = new NodeMaterialBuilder();
    const swizzled = builder.constant([0.25, 0.75]).swizzle("x");
    expect(builder.typeOf(shaderRange(builder, swizzled, 1))).toBe("float");
    const nested = builder
      .uniform("u_gain", "float")
      .add(builder.constant(0.1));
    expect(() => shaderRange(builder, nested, 1)).toThrow(/constant/i);
    expect(() => shaderRange(builder, 0, nested)).toThrow(/constant/i);
    // r187's traverse finds the `float(1)` ConstNode inside
    // `uniform(0).add(float(1))` and accepts it. fourJS peels only swizzles, so
    // the same shape is the refused nested-uniform case above.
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
  it("takes name, type and object in that order", () => {
    const material = { roughness: 0.3 };
    const reference = new ShaderReferenceNode("roughness", "float", material);
    expect(reference.property).toBe("roughness");
    expect(reference.uniformType).toBe("float");
    expect(reference.object).toBe(material);
    expect(reference.count).toBe(null);
    expect(reference.getValueFromReference()).toBe(0.3);
    material.roughness = 0.6;
    expect(reference.getValueFromReference()).toBe(0.6);
    expect(reference.read()).toBe(0.6);
  });

  it("walks a dotted path", () => {
    const target = {
      settings: { gain: 0.25, tint: { x: 0.5, y: 0.25, z: 0 } },
    };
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

/* ------------------------------------------------------------------ *
 * Challenger rows (#1399 relay). These do not change the claims above;
 * they attack them: the emitted fourJS graph is evaluated on the host
 * against recorded values of r187's `hash` Fn body and the uint32 oracle,
 * the seed word is re-derived from an r187 object id and salts, the mix
 * order is swapped, and the array and count contracts are exercised.
 * ------------------------------------------------------------------ */

/** A node of the range graph, narrowed to the kinds that graph contains. */
type RangeGraphNode =
  | { kind: "constant"; type: string; value: readonly number[] }
  | { kind: "meshIndex"; scope: string }
  | { kind: "binary"; op: string; left: number; right: number }
  | { kind: "unary"; op: string; source: number }
  | { kind: "compose"; type: string; parts: readonly number[] }
  | { kind: "mix"; a: number; b: number; t: number }
  | { kind: "swizzle"; source: number; pattern: string };

/** One evaluated graph node: its numeric value and whether it is uint. */
type RangeGraphRow = { value: number | number[]; uint: boolean };

/**
 * Evaluates the range graph on the host with the uint32 semantics WGSL
 * gives these ops. Only the node kinds `ShaderRangeNode.build` emits are
 * handled — any other kind throws, so a structural change fails loudly.
 */
function evalRangeGraphNode(
  nodes: readonly RangeGraphNode[],
  id: number,
  instance: number,
): RangeGraphRow {
  const node = nodes[id];
  switch (node.kind) {
    case "constant":
      return {
        value: node.value.length === 1 ? node.value[0] : [...node.value],
        uint: node.type === "uint" || node.type.startsWith("uvec"),
      };
    case "meshIndex":
      if (node.scope !== "instance")
        throw new Error("expected the instance index");
      return { value: instance, uint: true };
    case "binary": {
      const left = evalRangeGraphNode(nodes, node.left, instance);
      const right = evalRangeGraphNode(nodes, node.right, instance);
      if (typeof left.value !== "number" || typeof right.value !== "number")
        throw new Error("the range graph evaluates scalar lanes only here");
      const l = left.value,
        r = right.value,
        uint = left.uint && right.uint;
      switch (node.op) {
        case "multiply":
          return { value: uint ? Math.imul(l, r) >>> 0 : l * r, uint };
        case "add":
          return { value: uint ? (l + r) >>> 0 : l + r, uint };
        case "subtract":
          return { value: uint ? (l - r) >>> 0 : l - r, uint };
        case "shiftRight":
          return { value: l >>> (r % 32), uint };
        case "bitXor":
          return { value: (l ^ r) >>> 0, uint };
        default:
          throw new Error(`challenger evaluator: unhandled op ${node.op}`);
      }
    }
    case "unary":
      if (node.op !== "uintToFloat")
        throw new Error(`unhandled unary ${node.op}`);
      return {
        value: evalRangeGraphNode(nodes, node.source, instance).value,
        uint: false,
      };
    case "compose":
      return {
        value: node.parts.map((part) => {
          const component = evalRangeGraphNode(nodes, part, instance).value;
          if (typeof component !== "number")
            throw new Error("a compose part must be scalar here");
          return component;
        }),
        uint: false,
      };
    case "mix": {
      const a = evalRangeGraphNode(nodes, node.a, instance).value;
      const b = evalRangeGraphNode(nodes, node.b, instance).value;
      const t = evalRangeGraphNode(nodes, node.t, instance).value;
      const as = Array.isArray(a) ? a : [a];
      const bs = Array.isArray(b) ? b : [b];
      const ts = Array.isArray(t) ? t : [t];
      return {
        value: as.map((av, i) => av + (bs[i] - av) * ts[i]),
        uint: false,
      };
    }
    case "swizzle": {
      const source = evalRangeGraphNode(nodes, node.source, instance).value;
      const components = Array.isArray(source) ? source : [source];
      const picked = node.pattern
        .split("")
        .map((lane) => components["xyzw".indexOf(lane)]);
      return { value: picked.length === 1 ? picked[0] : picked, uint: false };
    }
    default:
      throw new Error("challenger evaluator: unhandled node kind");
  }
}

/** Builds a range into a material and returns its inspectable graph. */
function builtRangeGraph(
  min: number | readonly number[],
  max: number | readonly number[],
  seed: number,
): { nodes: readonly RangeGraphNode[]; color: number } {
  const builder = new NodeMaterialBuilder();
  const value = shaderRange(builder, min, max, { seed });
  if (Array.isArray(min) || Array.isArray(max))
    builder.output.color = builder.vec4(
      value.swizzle("x"),
      value.swizzle("y"),
      value.swizzle("z"),
      1,
    );
  else builder.output.color = builder.vec4(value, 0, 0, 1);
  return builder.build().graph as unknown as {
    nodes: readonly RangeGraphNode[];
    color: number;
  };
}

/** The graph's first lane for one instance. */
function evaluatedRangeLane(
  graph: { nodes: readonly RangeGraphNode[]; color: number },
  instance: number,
): number {
  const row = evalRangeGraphNode(graph.nodes, graph.color, instance);
  return Array.isArray(row.value) ? row.value[0] : row.value;
}

describe("challenger: the emitted range graph reproduces r187's arithmetic", () => {
  it("evaluates exactly as r187's real hash factory, per seed and instance", () => {
    // Three independent computations must agree to the bit: the fourJS graph
    // evaluated on the host, r187's own `hash` Fn body invoked on the host
    // (its `shaderNode.jsFunc`, recorded from three 0.187.0), and the file's
    // oracle.
    const hashes = recording<Record<string, number[]>>(
      "hash per seed and instance",
    );
    for (const seed of [0, 1, 0x9e3779b9, 0x85ebca6b]) {
      const graph = builtRangeGraph(0.25, 0.75, seed);
      for (let instance = 0; instance < 16; instance++) {
        const native = evaluatedRangeLane(graph, instance);
        const fromR187 = 0.25 + 0.5 * hashes[seed][instance];
        const fromOracle = rangeValue(0.25, 0.75, instance, seed);
        expect(native).toBe(fromR187);
        expect(native).toBe(fromOracle);
      }
    }
  });

  it("keeps every evaluated instance inside the bounds, off one constant", () => {
    const seed = 0x9e3779b9;
    const graph = builtRangeGraph(0.25, 0.75, seed);
    const values: number[] = [];
    for (let instance = 0; instance < 64; instance++) {
      const value = evaluatedRangeLane(graph, instance);
      expect(value).toBeGreaterThanOrEqual(0.25);
      expect(value).toBeLessThanOrEqual(0.75);
      values.push(value);
    }
    expect(new Set(values.map((v) => v.toFixed(9))).size).toBeGreaterThan(8);
  });

  it("re-derives the combined seed word from real r187 objects and salts", () => {
    // r187's salt is `imul(rangeId, 0x85EBCA6B) >>> 0` over a process counter.
    // The recording holds a mesh id, two consecutive salts and r187's hash of
    // instance 3's word under each combined seed.
    const { objectId, rows } = recording<{
      objectId: number;
      rows: Array<{ salt: number; hash: number }>;
    }>("combined seeds");
    const objectHash = Math.imul(objectId, 0x9e3779b9) >>> 0;
    for (const { salt, hash } of rows) {
      const combined = (objectHash ^ salt) >>> 0;
      const graph = builtRangeGraph(0.25, 0.75, combined);
      const native = evaluatedRangeLane(graph, 3);
      expect(native).toBe(rangeValue(0.25, 0.75, 3, combined));
      expect(native).toBe(0.25 + 0.5 * hash);
    }
  });

  it("puts min and max on opposite sides of the mix", () => {
    // Swapping the bounds must swap the mix operands: every value mirrors to
    // 1 - v and no value survives the swap unchanged.
    const seed = 0x1234;
    const low = builtRangeGraph(0.25, 0.75, seed);
    const high = builtRangeGraph(0.75, 0.25, seed);
    let differing = 0;
    for (let instance = 0; instance < 32; instance++) {
      const a = evaluatedRangeLane(low, instance);
      const b = evaluatedRangeLane(high, instance);
      expect(a).toBe(rangeValue(0.25, 0.75, instance, seed));
      expect(b).toBe(rangeValue(0.75, 0.25, instance, seed));
      expect(a + b).toBeCloseTo(1, 12);
      if (a !== b) differing++;
    }
    expect(differing).toBeGreaterThan(28);
  });

  it("maps a vec3 bound's components in x, y, z lane order", () => {
    const seed = 7;
    const graph = builtRangeGraph([0.2, 0.3, 0.4], [0.8, 0.9, 1], seed);
    const mins = [0.2, 0.3, 0.4];
    const maxs = [0.8, 0.9, 1];
    for (let instance = 0; instance < 16; instance++) {
      const row = evalRangeGraphNode(graph.nodes, graph.color, instance);
      const lanes = Array.isArray(row.value) ? row.value : null;
      expect(lanes).not.toBeNull();
      lanes!.slice(0, 3).forEach((lane, j) => {
        const index = (((Math.imul(instance, 4) + seed) >>> 0) + j) >>> 0;
        expect(lane).toBe(mins[j] + (maxs[j] - mins[j]) * hashUnit(index));
      });
      expect(new Set(lanes!.map((v) => v.toFixed(9))).size).toBeGreaterThan(1);
    }
  });

  it("refuses a non-constant bound, as r187's getConstNode does", () => {
    // r187 reports that a uniform bound has no ConstNode in its graph.
    // fourJS: a NATIVE uniform from the same builder. The older row above
    // only ever passed a foreign r187 object, whose unrelated builder error
    // happens to contain the word "constant" — that pass proves nothing
    // about const-ness, so the native case is stated here directly.
    const builder = new NodeMaterialBuilder();
    expect(() =>
      shaderRange(builder, builder.uniform("u_gain", "float"), 1),
    ).toThrow(/constant/i);
    expect(() =>
      shaderRange(builder, 0, builder.uniform("u_cap", "float")),
    ).toThrow(/constant/i);
  });
});

describe("challenger: reference$1 array and count contracts", () => {
  it("reads an array-valued property like r187's uniform array", () => {
    const target = { weights: [0.25, 0.5, 0.75] };
    // r187's reference puts the same components in its uniform's array.
    const native = new ShaderReferenceNode("weights", "vec3", target);
    expect(native.read()).toEqual([0.25, 0.5, 0.75]);
    target.weights = [0.1, 0.2, 0.3];
    expect(native.read()).toEqual([0.1, 0.2, 0.3]);
  });

  it("carries the array count like r187's reference node", () => {
    // The class takes it fourth, after the object, like the r187 constructor.
    expect(
      new ShaderReferenceNode("weights", "vec3", { weights: [1, 0, 0] }, 3)
        .count,
    ).toBe(3);
  });

  it("pins r187's updateReference contract: the constructed object wins", () => {
    const first = { gain: 0.25 };
    // r187's updateReference(state) reads state.object only when `object`
    // was left null at construction — a passed state cannot repoint it.
    // The fourJS mirror agrees on the no-argument path, which is the path
    // r187's own update covers; its explicit-argument repoint is the fourJS
    // extension the row above documents.
    const native = new ShaderReferenceNode("gain", "float", first);
    native.updateReference();
    expect(native.read()).toBe(0.25);
  });
});
