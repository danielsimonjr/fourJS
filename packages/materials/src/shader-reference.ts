/**
 * TSL `nodes/accessors` `ReferenceBaseNode` and its `reference$1` factory
 * (three@0.187.0
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/accessors/ReferenceBaseNode.js | src/nodes/accessors/ReferenceBaseNode.js}).
 *
 * ## Two factories, two classes
 *
 * `reference(name, type, object)` builds a `ReferenceNode`; the extra bundle
 * export `reference$1(name, type, object)` builds a **`ReferenceBaseNode`**.
 * They are separate spellings for separate classes (r187's own source carries a
 * "TODO: avoid duplicated code" over the pair), so this module mirrors the base
 * one and neither stands in for the other.
 *
 * ## What a reference is in fourJS
 *
 * r187's reference holds a `UniformNode` that it refreshes from the referred
 * object on every object update. A fourJS graph's uniform values are supplied
 * per draw (`NodeMaterial.setUniform`, or a draw-hook binding), so the same
 * behaviour is a uniform slot **plus** a reader: {@link ShaderReference.read}
 * returns the live value, and a caller hands it to the backend's per-draw
 * binding. The dotted property path, the type, the optional array count and
 * `getValueFromReference` are taken over unchanged.
 *
 * ```ts
 * const ref = shaderReference(builder, "roughness", "float", material);
 * builder.output.color = builder.vec4(ref.node, builder.constant(0), 0, 1);
 * setShaderDrawHooks(material, { uniforms: { [ref.name]: ref.read } });
 * ```
 */

import {
  SHADER_VALUE_COMPONENTS,
  type ShaderFloatType,
} from "./shader-graph.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/** The uniform types a reference may carry — r187's `uniformType`. */
export type ShaderReferenceType = ShaderFloatType;

/** The object a reference reads from: anything with addressable properties. */
export type ShaderReferenceTarget = Record<string, unknown>;

/** One reference: the graph uniform, and the reader that keeps it live. */
export interface ShaderReference {
  /** The uniform node the graph reads. */
  readonly node: ShaderExpression;
  /** The uniform's graph name, for `setUniform` and draw-hook bindings. */
  readonly name: string;
  /** Reads the referred property now, as the draw-hook binding's value. */
  readonly read: () => number | number[];
}

/**
 * r187's `ReferenceBaseNode` host contract: the referred property path, its
 * uniform type, the object, and the live value.
 */
export class ShaderReferenceNode {
  /** Name for subsequently built uniform slots. A null name uses the property path. */
  name: string | null = null;

  setName(name: string): this {
    this.name = name;
    return this;
  }

  /**
   * Name the uniform used to bind this reference.
   * @deprecated Use {@link setName}.
   */
  label(name: string): this {
    return this.setName(name);
  }

  /** Allocate a named graph slot and keep its reader live across reference changes. */
  bind(builder: ShaderGraphBuilder): ShaderReference {
    const name = this.name ?? "ref_" + this.properties.join("_");
    return {
      node: builder.uniform(name, this.uniformType),
      name,
      read: () => this.read(),
    };
  }

  /** The dotted property path, e.g. `"settings.gain"`. */
  readonly property: string;
  /** The uniform type the value is carried as. */
  readonly uniformType: ShaderReferenceType;
  /** The referred object, or `null` before a state assigns one. */
  readonly object: ShaderReferenceTarget | null;
  /** The path split on dots, as r187 stores it. */
  readonly properties: readonly string[];
  /** Array length when the referred property is array-like; otherwise `null`. */
  readonly count: number | null;

  /** The object the value is currently read from — `object` unless replaced. */
  reference: ShaderReferenceTarget | null;

  constructor(
    property: string,
    uniformType: ShaderReferenceType,
    object: ShaderReferenceTarget | null = null,
    count: number | null = null,
  ) {
    if (typeof property !== "string" || !property.length)
      throw new RangeError("A reference property must be a non-empty name.");
    this.property = property;
    this.uniformType = uniformType;
    this.object = object;
    this.count = count;
    this.properties = property.split(".");
    this.reference = object;
  }

  /**
   * The value at the referred path, from `object` or from an explicit override.
   * A missing intermediate throws, as r187's unchecked property walk does.
   */
  getValueFromReference(
    object: ShaderReferenceTarget | null = this.reference,
  ): unknown {
    if (object === null)
      throw new TypeError(
        `Reference ${JSON.stringify(this.property)} has no object to read.`,
      );
    let value: unknown = object[this.properties[0]];
    for (let i = 1; i < this.properties.length; i++) {
      if (value === null || typeof value !== "object")
        throw new TypeError(
          `Reference ${JSON.stringify(this.property)} cannot read ` +
            `${JSON.stringify(this.properties[i])}.`,
        );
      value = (value as ShaderReferenceTarget)[this.properties[i]];
    }
    return value;
  }

  /** Points the reference at `object` — r187's `updateReference` for an explicit object. */
  updateReference(
    object: ShaderReferenceTarget | null = this.object,
  ): ShaderReferenceTarget | null {
    this.reference = object;
    return this.reference;
  }

  /** The live value as the uniform's components; `number[]` for array-like values. */
  read(): number | number[] {
    const value = this.getValueFromReference();
    if (
      Array.isArray(value) &&
      value.some((item) => typeof item === "object")
    ) {
      // r187 uniform arrays store objects, fourJS bindings take tightly packed
      // element data without the GPU buffer's per-column or per-vector padding.
      const width = SHADER_VALUE_COMPONENTS[this.uniformType];
      return value.flatMap((item) => {
        const lanes = this.#readValue(item);
        if (!Array.isArray(lanes) || lanes.length !== width)
          throw new TypeError("Invalid shader reference array element.");
        return lanes;
      });
    }
    return this.#readValue(value);
  }

  #readValue(value: unknown): number | number[] {
    if (typeof value === "number") return value;
    if (typeof value === "object" && value !== null) {
      if (this.uniformType.startsWith("mat") && "elements" in value) {
        const { elements } = value;
        if (
          (!Array.isArray(elements) && !ArrayBuffer.isView(elements)) ||
          !("length" in elements) ||
          elements.length !== SHADER_VALUE_COMPONENTS[this.uniformType]
        )
          throw new TypeError("Invalid shader reference matrix width.");
        return Array.from(elements as ArrayLike<number>);
      }
      const record = value as Record<string, number>;
      if (typeof record["x"] === "number") {
        const lanes = [
          record["x"],
          record["y"] ?? 0,
          record["z"] ?? 0,
          record["w"] ?? 0,
        ];
        // A scalar reference reads the first lane, as r187's uniform does when
        // its type is `float` and the referred value is a vector.
        return SHADER_VALUE_COMPONENTS[this.uniformType] === 1
          ? lanes[0]
          : lanes.slice(0, SHADER_VALUE_COMPONENTS[this.uniformType]);
      }
      if ("r" in record && "g" in record)
        return [record["r"], record["g"], record["b"] ?? 0].slice(
          0,
          SHADER_VALUE_COMPONENTS[this.uniformType],
        );
      if (ArrayBuffer.isView(value) || Array.isArray(value))
        return Array.from(value as unknown as ArrayLike<number>, Number);
    }
    throw new TypeError(
      `Reference ${JSON.stringify(this.property)} is not a number or vector.`,
    );
  }
}

/**
 * r187's `reference$1(name, type, object)`: a graph uniform whose value follows
 * the referred property. `count` is r187's fourth argument for array-like
 * properties; a non-null count reads as a flat component list.
 */
export function shaderReference(
  builder: ShaderGraphBuilder,
  name: string,
  type: ShaderReferenceType,
  object: ShaderReferenceTarget | null = null,
  count: number | null = null,
): ShaderReference {
  return new ShaderReferenceNode(name, type, object, count).bind(builder);
}
