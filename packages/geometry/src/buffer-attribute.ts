import { checkedUsage, type WebglBufferUsage } from "./buffer-usage.js";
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
  /** Optional sparse-update hint for a backend holding an older version. Offsets and counts are scalar components. */
  declare uploadRangesSince?: (
    version: number,
  ) =>
    readonly { readonly start: number; readonly count: number }[] | undefined;
  /** Invoked after this named input is successfully uploaded to an independent renderer cache. */
  declare onUpload?: () => void;
  /** Optional source semantic retained when an external attribute needs a different native shader name. */
  declare semantic?: string;
  /** True for packed binary16 floating-point storage. */
  declare readonly isFloat16BufferAttribute?: boolean;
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
  readonly #divisor: number;
  constructor(
    readonly array: AttributeArray,
    readonly itemSize: AttributeSize,
    readonly normalized = false,
    readonly rate: AttributeRate = "vertex",
    /** WebGL2 allocation hint for this named attribute. */
    readonly webglUsage?: WebglBufferUsage,
  ) {
    checkedUsage(webglUsage);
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
    const signed =
      array instanceof Int8Array ||
      array instanceof Int16Array ||
      array instanceof Int32Array;
    this.#divisor =
      normalized && !(array instanceof Float32Array)
        ? 2 ** (array.BYTES_PER_ELEMENT * 8 - Number(signed)) - 1
        : 0;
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
  toFloat32(start = 0, count = this.array.length - start): Float32Array {
    const a =
      start === 0 && count === this.array.length
        ? this.array
        : this.array.subarray(start, start + count);
    if (a instanceof Float32Array) return a;
    return this.#divisor
      ? Float32Array.from(a, (value) => this.decode(value))
      : Float32Array.from(a);
  }
  protected decode(value: number): number {
    return this.#divisor ? Math.max(-1, value / this.#divisor) : value;
  }
  /** Reads one decoded scalar from a packed element. */
  getComponent(index: number, component: number): number {
    return this.decode(this.array[this.componentOffset(index, component)]);
  }
  /** Writes a shader-space component using the stream encoding and publishes the edit. */
  setComponent(index: number, component: number, value: number): this {
    const at = this.componentOffset(index, component);
    this.array[at] = this.#divisor ? Math.round(value * this.#divisor) : value;
    this.markDirty();
    return this;
  }
  /** Validates and locates a scalar within this packed stream. */
  protected componentOffset(index: number, component: number): number {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.count ||
      !Number.isInteger(component) ||
      component < 0 ||
      component >= this.itemSize
    )
      throw new RangeError("Attribute component outside packed storage.");
    return index * this.itemSize + component;
  }
  /** Reads component 0 of a packed element. */
  getX(index: number): number {
    return this.getComponent(index, 0);
  }
  /** Reads component 1 of a packed element. */
  getY(index: number): number {
    return this.getComponent(index, 1);
  }
  /** Reads component 2 of a packed element. */
  getZ(index: number): number {
    return this.getComponent(index, 2);
  }
  /** Reads component 3 of a packed element. */
  getW(index: number): number {
    return this.getComponent(index, 3);
  }
  /** Copies source storage, optionally gathering per-vertex entries in a new order. */
  clone(order?: Uint16Array | Uint32Array): this {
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
  protected withArray(array: AttributeArray): this {
    const copy = new BufferAttribute(
      array,
      this.itemSize,
      this.normalized,
      this.rate,
      this.webglUsage,
    );
    copy.semantic = this.semantic;
    return copy as this;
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
