/**
 * TSL `nodes/geometry` `RangeNode` / `range` (three@0.187.0
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/geometry/RangeNode.js | src/nodes/geometry/RangeNode.js}).
 *
 * ## What r187 computes
 *
 * `range(min, max)` mixes `min` and `max` by a per-instance random value: it
 * hashes the instance index with four consecutive PCG seeds and takes the first
 * lane, so every instance of an `InstancedMesh` gets its own value inside the
 * range. The seed is `imul(object.id, 0x9E3779B9) >>> 0` exclusive-ored with a
 * per-node salt that counts how many range nodes the process has built.
 *
 * ## Why the seed is an argument here
 *
 * Object ids are per-process counters, so r187's own seed for two engines'
 * objects is different by construction — an r187 mesh and a fourJS renderable
 * never share an id. A comparison therefore has to state the seed rather than
 * hope two counters agree: {@link ShaderRangeOptions.seed} takes the **combined**
 * word (object hash xor salt), which a caller reads from the r187 node it is
 * comparing against. Omitted, the seed is zero — the salt of the first range
 * node in a fresh process — so a single-object scene reproduces r187's own
 * numbers once the id hash is supplied.
 *
 * ```ts
 * const value = shaderRange(builder, 0.25, 0.75, { seed: 0x9e3779b9 });
 * ```
 */

import {
  SHADER_VALUE_COMPONENTS,
  isShaderIntegerType,
  type ShaderValueType,
} from "./shader-graph.js";
import type {
  ShaderGraphBuilder,
  ShaderExpression,
  ShaderOperand,
} from "./node-material-builder.js";

/** The width of a range bound: a float, or a vector of 2–4 floats. */
export type ShaderRangeWidth = 1 | 2 | 3 | 4;

/** Options for {@link ShaderRangeNode}. */
export interface ShaderRangeOptions {
  /**
   * The combined `object-hash xor salt` word r187 derives per node. Defaults to
   * zero, r187's salt for the first range node a process builds.
   */
  seed?: number;
}

/** The four-component random the range mixes by, from r187's four hashes. */
const HASH_LANES = 4;

function widthOf(operand: ShaderOperand, builder: ShaderGraphBuilder): number {
  const expression = builder.expression(operand);
  const type = builder.typeOf(expression);
  if (isShaderIntegerType(type))
    throw new RangeError("A range bound must be a float or a float vector.");
  return SHADER_VALUE_COMPONENTS[type];
}

/**
 * r187's `RangeNode`: a per-instance value between two constant bounds.
 *
 * The class mirrors r187's host contract — the two bound operands are public,
 * defaults are `0`/`0` (`float()` is zero), and the value width is the wider of
 * the two bounds — and {@link ShaderRangeNode.build} emits the mix. Bounds must
 * be constants of that width, as r187's `getConstNode` requires; a bound built
 * from a uniform throws, exactly as r187's "No ConstNode found in node graph"
 * does.
 */
export class ShaderRangeNode {
  /** The lower bound (r187's `minNode`), `0` by default. */
  readonly minNode: ShaderOperand;
  /** The upper bound (r187's `maxNode`), `0` by default. */
  readonly maxNode: ShaderOperand;
  /** The combined seed word mixed into the instance index. */
  readonly seed: number;

  constructor(
    minNode: ShaderOperand = 0,
    maxNode: ShaderOperand = 0,
    options: ShaderRangeOptions = {},
  ) {
    this.minNode = minNode;
    this.maxNode = maxNode;
    const seed = options.seed ?? 0;
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
      throw new RangeError("A range seed must be a uint32.");
    this.seed = seed >>> 0;
  }

  /** The component count of the value — r187's `getVectorLength`. */
  getVectorLength(builder: ShaderGraphBuilder): ShaderRangeWidth {
    const min = widthOf(this.minNode, builder),
      max = widthOf(this.maxNode, builder);
    return Math.max(min, max) as ShaderRangeWidth;
  }

  /**
   * Emits the mix: `mix(min, max, random)` where `random` is r187's four PCG
   * hashes of `instanceIndex * 4 + seed`, truncated to the value's width.
   */
  build(builder: ShaderGraphBuilder): ShaderExpression {
    builder.requireConstantBound(this.minNode);
    builder.requireConstantBound(this.maxNode);
    const width = this.getVectorLength(builder);
    /** A bound's components, widened to the value's width. */
    const lanesOf = (operand: ShaderOperand, label: string) => {
      const expression = builder.expression(operand);
      const components = widthOf(expression, builder);
      if (components === 1)
        return Array.from({ length: width }, () => expression);
      if (components === width)
        return Array.from({ length: width }, (_, lane) =>
          expression.swizzle("xyzw"[lane] as "x" | "y" | "z" | "w"),
        );
      throw new RangeError(
        `A ${label} bound is ${String(components)} wide; the range is ${String(width)}.`,
      );
    };
    const pad = (lanes: readonly ShaderExpression[]) =>
      builder.vec4(
        ...lanes,
        ...Array.from({ length: HASH_LANES - lanes.length }, () =>
          builder.constant(0),
        ),
      );
    const min = pad(lanesOf(this.minNode, "lower")),
      max = pad(lanesOf(this.maxNode, "upper"));
    const index = builder
      .meshIndex("instance")
      .multiply(builder.integer("uint", HASH_LANES))
      .add(builder.integer("uint", this.seed));
    const random = builder.vec4(
      ...Array.from({ length: HASH_LANES }, (_, lane) =>
        index.add(builder.integer("uint", lane)).hash(),
      ),
    );
    const mixed = min.mix(max, random);
    return width === HASH_LANES ? mixed : mixed.swizzle("xyzw".slice(0, width));
  }
}

/**
 * r187's `range(min, max)` — the two-argument factory over
 * {@link ShaderRangeNode}, as `nodeProxy(RangeNode).setParameterLength(2)`.
 */
export function shaderRange(
  builder: ShaderGraphBuilder,
  min: ShaderOperand,
  max: ShaderOperand,
  options: ShaderRangeOptions = {},
): ShaderExpression {
  return new ShaderRangeNode(min, max, options).build(builder);
}

/** The graph type r187 reports for a range of the given width. */
export function shaderRangeType(width: ShaderRangeWidth): ShaderValueType {
  return width === 1 ? "float" : `vec${width}`;
}
