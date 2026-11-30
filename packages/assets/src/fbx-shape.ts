import { modelError, type ModelBudget } from "./model-package.js";
type Data = ArrayLike<number | string>;
/** Absolute native morph target and its full-strength channel percentage. */
export interface FbxShapeTarget {
  readonly id: string;
  readonly name: string;
  readonly fullWeight: number;
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
}
/** FBX blend-shape channel in its source percentage units, including successive in-between shapes. */
export interface FbxMorphChannel {
  readonly id: string;
  readonly name: string;
  readonly percent: number;
  readonly targets: readonly FbxShapeTarget[];
}
type SourceMesh = {
  id: string;
  positions: Float32Array;
  renderGeometry?: {
    controlPoints: Uint32Array;
    positions: Float32Array;
    normals?: Float32Array;
  };
};
const fail = (s: string): never => modelError("fbx", s);
function finite(n: string | number) {
  const v = Number(n);
  if (n === "" || !Number.isFinite(Math.fround(v)))
    fail("Invalid FBX shape value.");
  return v;
}
/** Collects sparse shape geometry and blend deformers for resolution across OO connections. */
export class FbxShapes {
  private readonly shapes = new Map<
    string,
    { name: string; indices: Data; positions: Data; normals?: Data }
  >();
  private readonly deformers = new Set<string>();
  private readonly channels = new Map<
    string,
    { name: string; percent: number; full: Data }
  >();
  constructor(private readonly budget: ModelBudget) {}
  shape(
    id: string,
    name: string,
    indices: Data,
    positions: Data,
    normals?: Data,
  ) {
    if (
      this.shapes.has(id) ||
      positions.length !== indices.length * 3 ||
      (normals && normals.length !== positions.length)
    )
      fail("Invalid FBX shape dimensions or identifier.");
    this.shapes.set(id, { name, indices, positions, normals });
  }
  deformer(header: string[], percent: string | number, full: Data) {
    const [id, name, kind] = header;
    if (kind === "BlendShape") this.deformers.add(id);
    if (kind === "BlendShapeChannel") {
      if (this.channels.has(id)) fail("Duplicate FBX blend shape channel.");
      this.channels.set(id, {
        name: name.replace(/^.*?::/, "").split("\0", 1)[0],
        percent: finite(percent),
        full,
      });
    }
  }
  resolve(
    meshes: readonly SourceMesh[],
    edges: readonly (readonly [string, string])[],
  ) {
    const result = new Map<string, FbxMorphChannel[]>();
    if (!this.shapes.size) return result;
    const children = new Map<string, string[]>();
    for (const [child, parent] of edges) {
      if (
        !this.shapes.has(child) &&
        !this.channels.has(child) &&
        !this.deformers.has(child)
      )
        continue;
      let list = children.get(parent);
      if (!list) {
        list = [];
        children.set(parent, list);
      }
      list.push(child);
    }
    for (const mesh of meshes) {
      const channels: FbxMorphChannel[] = [];
      for (const blend of children.get(mesh.id) ?? []) {
        if (!this.deformers.has(blend)) continue;
        for (const ch of children.get(blend) ?? []) {
          const channel = this.channels.get(ch);
          if (!channel) continue;
          const targets: FbxShapeTarget[] = [];
          let previous = 0;
          for (const id of children.get(ch) ?? []) {
            const shape = this.shapes.get(id);
            if (!shape) continue;
            const fullWeight = finite(channel.full[targets.length] ?? 100);
            if (fullWeight <= previous)
              fail("FBX shape weights must increase.");
            previous = fullWeight;
            const stream = mesh.renderGeometry ?? mesh;
            this.budget.take(
              stream.positions.byteLength *
                (shape.normals && mesh.renderGeometry?.normals ? 2 : 1) +
                shape.indices.length * 40,
            );
            const positions = stream.positions.slice(),
              normals = shape.normals
                ? mesh.renderGeometry?.normals?.slice()
                : undefined;
            const sparse = new Map<number, number>();
            for (let i = 0; i < shape.indices.length; i++) {
              const ix = Number(shape.indices[i]);
              if (
                !Number.isSafeInteger(ix) ||
                ix < 0 ||
                ix >= mesh.positions.length / 3 ||
                sparse.has(ix)
              )
                fail("Invalid FBX shape control point.");
              sparse.set(ix, i);
              for (let k = 0; k < 3; k++) {
                finite(shape.positions[i * 3 + k]);
                if (shape.normals) finite(shape.normals[i * 3 + k]);
              }
            }
            for (let i = 0; i < positions.length / 3; i++) {
              const point = mesh.renderGeometry?.controlPoints[i] ?? i,
                offset = sparse.get(point);
              if (offset === undefined) continue;
              for (let k = 0; k < 3; k++) {
                positions[3 * i + k] = finite(
                  positions[3 * i + k] +
                    Number(shape.positions[3 * offset + k]),
                );
                if (normals && shape.normals)
                  normals[3 * i + k] = finite(
                    normals[3 * i + k] + Number(shape.normals[3 * offset + k]),
                  );
              }
            }
            targets.push({
              id,
              name: shape.name,
              fullWeight,
              positions,
              normals,
            });
          }
          if (targets.length)
            channels.push({
              id: ch,
              name: channel.name,
              percent: channel.percent,
              targets,
            });
        }
      }
      if (channels.length) result.set(mesh.id, channels);
    }
    return result;
  }
}
/** Sets one channel’s native weights using linear interpolation between its progressive shapes. */
export function setFbxMorphWeights(
  weights: Float32Array,
  offset: number,
  channel: FbxMorphChannel,
  percent: number,
): void {
  finite(percent);
  const t = channel.targets;
  if (
    offset < 0 ||
    !Number.isInteger(offset) ||
    offset + t.length > weights.length ||
    !t.length
  )
    throw new RangeError("Invalid FBX morph weight range.");
  weights.fill(0, offset, offset + t.length);
  let i = 0;
  while (i + 1 < t.length && percent > t[i].fullWeight) i++;
  const start = i ? t[i - 1].fullWeight : 0;
  const f = (percent - start) / (t[i].fullWeight - start);
  if (i) weights[offset + i - 1] = 1 - f;
  weights[offset + i] = f;
}
