import {
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
} from "./shader-graph.js";
import type { NodeMaterial } from "./node-material.js";
interface Entry {
  type: ShaderValueType;
  value: Float32Array;
}
/** Independently owned uniform values shared by name across compatible node materials. */
export class MaterialUniformGroup {
  readonly #entries = new Map<string, Entry>();
  readonly #bindings = new Map<NodeMaterial, Map<string, () => void>>();
  #disposed = false;
  /** Adds a named value and connects it to every bound material after validating all declarations. */
  add(
    name: string,
    type: ShaderValueType,
    value: number | ArrayLike<number>,
  ): this {
    this.#live();
    if (
      !Object.hasOwn(SHADER_VALUE_COMPONENTS, type) ||
      this.#entries.has(name)
    )
      throw new RangeError("Invalid or duplicate uniform group declaration.");
    for (const material of this.#bindings.keys())
      this.#match(material, name, type);
    const storage = new Float32Array(SHADER_VALUE_COMPONENTS[type]);
    this.#write(storage, value);
    this.#entries.set(name, { type, value: storage });
    for (const [material, bindings] of this.#bindings)
      bindings.set(name, material.bindUniformStorage(name, storage));
    return this;
  }
  /** Updates every borrower atomically for the next draw. */
  set(name: string, value: number | ArrayLike<number>): this {
    this.#live();
    const entry = this.#entries.get(name);
    if (!entry) throw new RangeError("Unknown grouped uniform.");
    this.#write(entry.value, value);
    return this;
  }
  /** Stops sharing this name. Materials retain their last values. */
  remove(name: string): boolean {
    this.#live();
    if (!this.#entries.delete(name)) return false;
    for (const bindings of this.#bindings.values()) {
      bindings.get(name)!();
      bindings.delete(name);
    }
    return true;
  }
  /** Binds all group values by reference. Calling the returned function releases this material. */
  bind(material: NodeMaterial): () => void {
    this.#live();
    this.#validateMaterial(material);
    const existing = this.#bindings.get(material);
    const bindings = existing ?? new Map<string, () => void>();
    if (!existing) {
      for (const [name, entry] of this.#entries)
        bindings.set(name, material.bindUniformStorage(name, entry.value));
      this.#bindings.set(material, bindings);
    }
    return () => {
      if (this.#bindings.get(material) === bindings) this.unbind(material);
    };
  }
  /** Releases one material, preserving its most recent values in private storage. */
  unbind(material: NodeMaterial): void {
    const bindings = this.#bindings.get(material);
    if (!bindings) return;
    for (const release of bindings.values()) release();
    this.#bindings.delete(material);
  }
  /** Copies the group's current values into a material without binding their storage. */
  copyTo(material: NodeMaterial): void {
    this.#live();
    this.#validateMaterial(material);
    for (const [name, entry] of this.#entries)
      material.setUniform(name, entry.value);
  }
  /** Combines live groups into an unbound snapshot. The last declaration of each name supplies both type and value. */
  static merge(groups: readonly MaterialUniformGroup[]): MaterialUniformGroup {
    const entries = new Map<string, Entry>();
    for (const group of groups) {
      group.#live();
      for (const [name, entry] of group.#entries) entries.set(name, entry);
    }
    // Copy only the winning values. No source binding changes if validation fails.
    const copy = new MaterialUniformGroup();
    for (const [name, entry] of entries)
      copy.add(name, entry.type, entry.value);
    return copy;
  }
  /** Creates an independently editable group containing snapshots of the current values. */
  clone(): MaterialUniformGroup {
    return MaterialUniformGroup.merge([this]);
  }
  /** Detaches all materials and releases the group's storage. */
  dispose(): void {
    for (const material of this.#bindings.keys()) this.unbind(material);
    this.#entries.clear();
    this.#disposed = true;
  }
  #validateMaterial(material: NodeMaterial): void {
    if (material.disposed)
      throw new RangeError("Cannot use a disposed node material.");
    for (const [name, entry] of this.#entries)
      this.#match(material, name, entry.type);
  }
  #match(material: NodeMaterial, name: string, type: ShaderValueType): void {
    if (
      !material.reflection.uniforms.some(
        (u) => u.name === name && u.type === type,
      )
    )
      throw new RangeError(
        "Grouped uniform does not match the material declaration: " + name,
      );
  }
  #live(): void {
    if (this.#disposed) throw new Error("Uniform group is disposed.");
  }
  #write(storage: Float32Array, value: number | ArrayLike<number>): void {
    const values = typeof value === "number" ? [value] : value;
    if (values.length !== storage.length)
      throw new RangeError(
        "Grouped uniform component count does not match its declaration.",
      );
    for (let i = 0; i < values.length; i++)
      if (!Number.isFinite(Math.fround(values[i])))
        throw new RangeError(
          "Grouped uniforms require finite Float32 components.",
        );
    storage.set(values);
  }
}
