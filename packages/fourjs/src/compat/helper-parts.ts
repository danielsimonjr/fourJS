import { resolveWorldTransform, setNodeWorldMatrix } from "@fourjs/scene";
import { Color } from "./basic.js";
import { Object3D } from "./object3d.js";
import type { Mesh } from "./mesh.js";
import { Line } from "./primitives.js";

/** Copy transforms and retain independently owned materials and buffers. */
export function copyPart(
  target: Line | Mesh,
  source: Line | Mesh,
  recursive: boolean,
) {
  Object3D.prototype.copy.call(target, source, recursive);
  target.geometry.copy(source.geometry);
  target.material.setValues(source.material);
  target.syncResources();
}

/** Follow a source in world space, independent of the helper's own parent transform. */
export function follow(helper: Object3D, source: Object3D) {
  helper.matrixAutoUpdate = false;
  helper.matrix.copy(resolveWorldTransform(source.native));
  setNodeWorldMatrix(helper.native, helper.matrix);
}

/** Copy any caller-owned colors by value but retain the observed scene object. */
export function copyTint<T>(color: T) {
  return color instanceof Color ? color.clone() : color;
}

/** Construction, copying and cleanup for built-in parts in compound guides. */
export abstract class CompoundHelper extends Object3D {
  readonly #parts: (Line | Mesh)[] = [];
  protected own<T extends Line | Mesh>(part: T): T {
    this.add(part);
    this.#parts.push(part);
    part.syncResources();
    return part;
  }
  override copy(source: CompoundHelper, recursive = true): this {
    super.copy(source, false);
    for (let i = 0; i < this.#parts.length; i++)
      copyPart(this.#parts[i], source.#parts[i], recursive);
    if (recursive)
      for (const child of source.children)
        if (!source.#parts.some((part) => part === child))
          this.add(child.clone());
    return this;
  }
  override dispose(): void {
    const materials = new Set(this.#parts.map((part) => part.material));
    for (const part of this.#parts) {
      part.geometry.dispose();
      if (part instanceof Line) part.dispose();
      else part.native.dispose();
    }
    for (const material of materials) material.dispose();
    super.dispose();
  }
}
