import { ModelBudget, modelError } from "./model-package.js";
import type { FbxMesh } from "./fbx.js";

/** Four normalized influences per original mesh control point, and the cluster bind transforms in joint order. */
export interface FbxSkin {
  readonly bones: readonly string[];
  readonly transformLinks: readonly Float64Array[];
  readonly joints: Uint16Array;
  readonly weights: Float32Array;
}
type Numeric = ArrayLike<number | string>;
const fail = (s: string): never => modelError("fbx", s);
function matrix(values: Numeric | undefined) {
  if (!values || values.length !== 16) return fail("Invalid FBX bind matrix.");
  const m = Float64Array.from(values, Number);
  if (!m.every(Number.isFinite)) fail("Nonfinite FBX bind matrix.");
  return m;
}
/** Collects skin and bind-pose records before resolving FBX object connections. */
export class FbxSkinTable {
  readonly poses = new Map<string, Float64Array>();
  private readonly skins = new Set<string>();
  private readonly clusters = new Map<
    string,
    { points: Numeric; weights: Numeric; link: Float64Array }
  >();
  constructor(private budget: ModelBudget) {}
  pose(id: string, values: Numeric) {
    this.budget.take(160);
    this.poses.set(id, matrix(values));
  }
  deformer(id: string, kind: string, fields: Map<string, Numeric>) {
    if (kind !== "Skin" && kind !== "Cluster") return;
    if (this.skins.has(id) || this.clusters.has(id))
      fail("Duplicate FBX deformer.");
    this.budget.take(224);
    if (kind === "Skin") this.skins.add(id);
    else {
      const points = fields.get("Indexes") ?? [],
        weights = fields.get("Weights") ?? [];
      if (points.length !== weights.length)
        fail("FBX cluster index and weight counts differ.");
      this.clusters.set(id, {
        points,
        weights,
        link: matrix(fields.get("TransformLink")),
      });
    }
  }
  finish(
    meshes: readonly FbxMesh[],
    models: ReadonlySet<string>,
    edges: readonly (readonly [string, string])[],
  ) {
    const result = new Map<string, FbxSkin>();
    if (!this.skins.size) return result;
    const children = new Map<string, string[]>();
    for (const [child, parent] of edges) {
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent)!.push(child);
    }
    for (const mesh of meshes) {
      const owners =
        children.get(mesh.id)?.filter((id) => this.skins.has(id)) ?? [];
      if (!owners.length) continue;
      if (owners.length !== 1) fail("Multiple FBX skins on one mesh.");
      const clusters = (children.get(owners[0]) ?? []).filter((id) =>
        this.clusters.has(id),
      );
      if (!clusters.length || clusters.length > 65536)
        fail("Unsupported FBX skin joint count.");
      const n = mesh.positions.length / 3;
      this.budget.take(n * 40);
      const joints = new Uint16Array(n * 4),
        weights = new Float32Array(n * 4);
      const entries = new Map<number, { joint: number; weight: number }[]>();
      const bones: string[] = [],
        transformLinks: Float64Array[] = [];
      for (const [joint, id] of clusters.entries()) {
        const linked = (children.get(id) ?? []).filter((k) => models.has(k));
        if (linked.length !== 1)
          fail("FBX skin cluster needs one linked model.");
        const c = this.clusters.get(id)!;
        bones.push(linked[0]);
        transformLinks.push(c.link);
        this.budget.take(c.points.length * 48);
        for (let i = 0; i < c.points.length; i++) {
          const p = Number(c.points[i]),
            weight = Number(c.weights[i]);
          if (
            !Number.isSafeInteger(p) ||
            p < 0 ||
            p >= n ||
            !Number.isFinite(weight) ||
            weight < 0
          )
            fail("Invalid FBX skin influence.");
          if (!entries.has(p)) entries.set(p, []);
          entries.get(p)!.push({ joint, weight });
        }
      }
      for (let p = 0; p < n; p++) {
        const list = entries.get(p) ?? [];
        if (list.length > 4) {
          list.sort((a, b) => b.weight - a.weight);
          list.length = 4;
        }
        const total = list.reduce((sum, i) => sum + i.weight, 0);
        if (total)
          for (const [i, entry] of list.entries()) {
            joints[4 * p + i] = entry.joint;
            weights[4 * p + i] = entry.weight / total;
          }
        else weights[4 * p] = 1;
      }
      result.set(mesh.id, { joints, weights, bones, transformLinks });
    }
    return result;
  }
}
