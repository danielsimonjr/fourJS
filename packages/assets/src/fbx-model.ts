import { FbxAnimationTable } from "./fbx-animation.js";
import { FbxSkinTable } from "./fbx-skin.js";
import { FbxTextureTable } from "./fbx-texture.js";
import { FbxShapes } from "./fbx-shape.js";
import {
  fbxMaterial,
  isFbxMaterialProperty,
  type FbxMaterial,
} from "./fbx-material.js";
import { modelError, type ModelBudget } from "./model-package.js";
const vectors = [
  "Lcl Translation",
  "Lcl Rotation",
  "Lcl Scaling",
  "PreRotation",
  "PostRotation",
  "RotationOffset",
  "RotationPivot",
  "ScalingOffset",
  "ScalingPivot",
  "GeometricTranslation",
  "GeometricRotation",
  "GeometricScaling",
] as const;
/** FBX local translation, orientation, scale, pivot and geometry-only properties in source units and degrees. */
export interface FbxTransform {
  readonly vectors: ReadonlyMap<
    (typeof vectors)[number],
    readonly [x: number, y: number, z: number]
  >;
  readonly rotationOrder: number;
  readonly inheritType: number;
}
/** An FBX scene model, identified independently of mesh definitions and named parents. */
export interface FbxModel {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly transform: FbxTransform;
  readonly parent?: string;
  readonly materialIds: readonly string[];
  readonly meshIds: readonly string[];
}
function invalid(s: string): never {
  return modelError("fbx", s);
}
const identifier = (id: string) => {
  if (!/^-?\d+$/.test(id)) invalid("Invalid FBX object identifier.");
  return id;
};
/** Collects the same model properties and OO connections from binary or ASCII records. */
export class FbxModelTable {
  /** Identifies scalar channels used to build static transforms. */
  static usesProperty(key: string) {
    return (
      ["Translation", "Scaling", "WrapModeU", "WrapModeV"].includes(key) ||
      isFbxMaterialProperty(key) ||
      key === "RotationOrder" ||
      key === "InheritType" ||
      vectors.some((v) => v === key)
    );
  }
  private readonly models = new Map<
    string,
    {
      id: string;
      name: string;
      kind: string;
      transform: FbxTransform;
      parent?: string;
      materialIds: string[];
      meshIds: string[];
    }
  >();
  readonly materials = new Map<string, FbxMaterial>();
  material(header: string[], shading: string, properties: string[][]) {
    if (
      !header[0] ||
      header[1] === undefined ||
      this.materials.has(identifier(header[0]))
    )
      invalid("Invalid or duplicate FBX material.");
    this.budget.take(256);
    this.materials.set(header[0], fbxMaterial(header, shading, properties));
  }
  readonly edges: [string, string][] = [];
  readonly shapes: FbxShapes;
  readonly animations: FbxAnimationTable;
  readonly textures: FbxTextureTable;
  readonly deformations: FbxSkinTable;
  skins(meshes: ReadonlyArray<{ id: string; positions: Float32Array }>) {
    return this.deformations.finish(
      meshes,
      new Set(this.models.keys()),
      this.edges,
    );
  }
  constructor(private readonly budget: ModelBudget) {
    this.animations = new FbxAnimationTable(budget);
    this.shapes = new FbxShapes(budget);
    this.textures = new FbxTextureTable(budget);
    this.deformations = new FbxSkinTable(budget);
  }
  model(header: string[], properties: string[][]) {
    const [id, name, kind] = header;
    if (!id || name === undefined || !kind || this.models.has(identifier(id)))
      invalid("Invalid or duplicate FBX model.");
    this.budget.take(192);
    const values = new Map<
      (typeof vectors)[number],
      readonly [x: number, y: number, z: number]
    >();
    let rotationOrder = 0,
      inheritType = 0;
    for (const p of properties) {
      const vec = vectors.find((v) => v === p[0]);
      if (vec) {
        const v = p.slice(4).map(Number);
        if (v.length !== 3 || !v.every((x) => Number.isFinite(Math.fround(x))))
          invalid("Invalid FBX transform vector.");
        values.set(vec, [v[0], v[1], v[2]]);
      } else if (p[0] === "RotationOrder" || p[0] === "InheritType") {
        const n = Number(p[4]),
          order = p[0] === "RotationOrder";
        if (!Number.isInteger(n) || n < 0 || n > (order ? 6 : 2))
          invalid("Invalid FBX rotation or inheritance mode.");
        if (order) rotationOrder = n;
        else inheritType = n;
      }
    }
    this.models.set(id, {
      id,
      name: name.replace(/^Model::/, "").split("\0", 1)[0],
      kind,
      transform: { vectors: values, rotationOrder, inheritType },
      materialIds: [],
      meshIds: [],
    });
  }
  connection(p: string[]) {
    if (p[0] === "OP" && p.length === 4) {
      this.animations.property(p[1], p[2], p[3]);
      this.textures.connect(p[1], p[2], p[3]);
    }
    if (p[0] !== "OO") return;
    if (p.length !== 3) invalid("Invalid FBX object connection.");
    this.budget.take(64);
    this.edges.push([identifier(p[1]), identifier(p[2])]);
  }
  finish(meshes: readonly { id: string }[]): FbxModel[] {
    const geometry = new Set(meshes.map((m) => m.id));
    if (
      geometry.size !== meshes.length ||
      meshes.some(({ id }) => this.textures.has(id)) ||
      [...this.materials.keys()].some(
        (id) =>
          geometry.has(id) || this.models.has(id) || this.textures.has(id),
      ) ||
      [...this.models.keys()].some(
        (id) => geometry.has(id) || this.textures.has(id),
      )
    )
      invalid("Duplicate FBX object identifier.");
    for (const [child, parent] of this.edges) {
      this.textures.connect(child, parent);
      const owner = this.models.get(parent);
      if (!owner) continue;
      const model = this.models.get(child);
      if (model) {
        if (model.parent !== undefined && model.parent !== parent)
          invalid("FBX model has multiple parents.");
        model.parent = parent;
      } else if (this.materials.has(child)) owner.materialIds.push(child);
      else if (geometry.has(child)) owner.meshIds.push(child);
    }
    const done = new Set<string>();
    for (const model of this.models.values()) {
      const path = new Set<string>();
      let cursor: FbxModel | undefined = model;
      while (cursor && !done.has(cursor.id)) {
        if (path.has(cursor.id)) invalid("Cyclic FBX model hierarchy.");
        path.add(cursor.id);
        cursor =
          cursor.parent === undefined
            ? undefined
            : this.models.get(cursor.parent);
      }
      for (const id of path) done.add(id);
    }
    return [...this.models.values()];
  }
}
