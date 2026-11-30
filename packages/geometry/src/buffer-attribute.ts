import { noteGeometry } from "./resource-memory.js";

/** Numeric storage accepted for a named vertex or instance input. */
export type AttributeArray =
  | Float32Array
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array;
/** Number of scalar components in each attribute element. */
export type AttributeSize = 1 | 2 | 3 | 4;
/** Selects the element by vertex index or by instance index. */
export type AttributeRate = "vertex" | "instance";

interface AttributeHost {
  readonly vertexCount: number;
  readonly disposed: boolean;
  attributes?: GeometryAttributes;
  markDirty(): void;
}

/** A tightly packed shader input. Integer storage can be normalized to [0,1] or [-1,1]. */
export class BufferAttribute {
  /** Optional source semantic retained when an external attribute needs a different native shader name. */
  declare semantic?: string;
  /** Whether a name can identify a custom input in both shader languages. */
  static acceptsName(name: string): boolean {
    return (
      /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) &&
      !name.includes("__") &&
      !["position", "normal", "uv", "color"].includes(name)
    );
  }
  /** Monotonic revision used by GPU uploads after in-place edits. */
  version = 0;
  readonly count: number;
  constructor(
    readonly array: AttributeArray,
    readonly itemSize: AttributeSize,
    readonly normalized = false,
    readonly rate: AttributeRate = "vertex",
  ) {
    if (!(
      array instanceof Float32Array ||
      array instanceof Int8Array ||
      array instanceof Uint8Array ||
      array instanceof Int16Array ||
      array instanceof Uint16Array ||
      array instanceof Int32Array ||
      array instanceof Uint32Array
    ))
      throw new TypeError("Unsupported buffer attribute array.");
    if (
      !Number.isInteger(itemSize) ||
      itemSize < 1 ||
      itemSize > 4 ||
      array.length % itemSize !== 0
    )
      throw new RangeError(
        "Attributes require complete elements of one to four components.",
      );
    if (rate !== "vertex" && rate !== "instance")
      throw new RangeError("Unknown attribute input rate.");
    this.count = array.length / itemSize;
  }
  /** Announces in-place edits to the packed source data. */
  markDirty(): void {
    this.version++;
  }
  /** Assign true to publish source edits to each backend's independent cache. */
  set needsUpdate(value: boolean) {
    if (value) this.markDirty();
  }
  /** Installs this stream on a geometry and accounts for replacement storage. */
  attach(host: AttributeHost, name: string): void {
    if (host.disposed)
      throw new Error("Cannot attach an attribute to disposed geometry.");
    if (!BufferAttribute.acceptsName(name))
      throw new RangeError("Expected a distinct named shader input.");
    if (this.rate === "vertex" && this.count !== host.vertexCount)
      throw new RangeError("Vertex attribute count must match positions.");
    const attributes = (host.attributes ??= new GeometryAttributes());
    attributes.set(name, this);
    host.markDirty();
  }
  /** Expands packed integers to shader floating-point inputs with WebGL normalization semantics. */
  toFloat32(): Float32Array {
    const a = this.array;
    if (a instanceof Float32Array) return a;
    if (!this.normalized) return Float32Array.from(a);
    const signed =
      a instanceof Int8Array ||
      a instanceof Int16Array ||
      a instanceof Int32Array;
    const max = 2 ** (a.BYTES_PER_ELEMENT * 8 - Number(signed)) - 1;
    return Float32Array.from(a, (value) => Math.max(-1, value / max));
  }
  /** Copies source storage, optionally gathering per-vertex entries in a new order. */
  clone(order?: Uint16Array | Uint32Array): BufferAttribute {
    const array = this.array;
    if (!order || this.rate === "instance")
      return this.withArray(array.slice());
    const Type = array.constructor as new (length: number) => AttributeArray;
    const expanded = new Type(order.length * this.itemSize);
    for (let i = 0; i < order.length; i++) {
      const start = order[i] * this.itemSize;
      expanded.set(
        array.subarray(start, start + this.itemSize),
        i * this.itemSize,
      );
    }
    return this.withArray(expanded);
  }
  /** Copies the stream declaration together with its external semantic. */
  private withArray(array: AttributeArray): BufferAttribute {
    const copy = new BufferAttribute(
      array,
      this.itemSize,
      this.normalized,
      this.rate,
    );
    copy.semantic = this.semantic;
    return copy;
  }
}

/** Named streams attached to one geometry, separate from its fixed position, normal, UV and color streams. */
export class GeometryAttributes {
  readonly #streams = new Map<string, BufferAttribute>();
  byteLength = 0;
  /** Enumerates named inputs in attachment order. */
  entries(): MapIterator<[string, BufferAttribute]> {
    return this.#streams.entries();
  }
  /** Finds an input by its shader name. */
  get(name: string): BufferAttribute | undefined {
    return this.#streams.get(name);
  }
  /** Updates storage ownership after attachment validation. */
  set(name: string, attribute: BufferAttribute): void {
    const delta =
      attribute.array.byteLength - (this.get(name)?.array.byteLength ?? 0);
    this.#streams.set(name, attribute);
    this.byteLength += delta;
    noteGeometry(0, delta);
  }
  /** Removes one input and reconciles its storage accounting. */
  delete(name: string): boolean {
    const a = this.get(name);
    if (!a) return false;
    this.#streams.delete(name);
    this.byteLength -= a.array.byteLength;
    noteGeometry(0, -a.array.byteLength);
    return true;
  }
  /** Validates a proposed change to the base position count. */
  validateCount(count: number): void {
    for (const a of this.#streams.values())
      if (a.rate === "vertex" && a.count !== count)
        throw new RangeError(
          "Remove or resize attached vertex attributes before changing position count.",
        );
  }
  /** Copies the named streams alongside native vertex stream remapping. */
  copyTo(host: AttributeHost, order?: Uint16Array | Uint32Array): void {
    for (const [name, a] of this.#streams) a.clone(order).attach(host, name);
  }
}
