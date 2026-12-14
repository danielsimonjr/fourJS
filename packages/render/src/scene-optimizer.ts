import { BufferGeometry, geometryPrimitiveRange } from "@fourjs/geometry";
import { UnlitMaterial, type Material } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import {
  Group,
  LOD,
  getGroupRenderOrder,
  resolveWorldTransform,
  type Node,
} from "@fourjs/scene";
import { BatchedMesh } from "./batched-mesh.js";
import { ClippingGroup } from "./clipping-group.js";
import { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";

type Source = Mesh<Material | readonly Material[]>;
interface Span {
  mesh: Source;
  shape: BufferGeometry;
  start: number;
  count: number;
  material: Material;
}
function supported(node: Node): node is Source {
  return node.constructor === Mesh;
}
function spans(mesh: Source): Span[] | null {
  const g = mesh.bindGeometry;
  if (
    mesh.children.length ||
    !mesh.layers ||
    mesh.clip ||
    mesh.scissor ||
    mesh.skeleton ||
    mesh.morphTargetWeights ||
    g.disposed ||
    g.joints ||
    g.weights ||
    g.positions1 ||
    g.normals1 ||
    g.tangents1 ||
    g.extraMorphTargets?.length ||
    g.attributes?.byteLength ||
    !resolveWorldTransform(mesh).determinantAffine()
  )
    return null;
  const slots = Array.isArray(mesh.material)
    ? (mesh.material as readonly Material[])
    : null;
  const spans: Span[] = [];
  for (const group of slots ? g.groups : [undefined]) {
    const material = slots
      ? slots[group!.materialIndex]
      : (mesh.material as Material);
    if (!material || material.disposed) continue;
    if (
      material.transparent ||
      !["unlit", "lit", "standard"].includes(material.kind)
    )
      return null;
    const range = geometryPrimitiveRange(g, group);
    if (range.count) spans.push({ mesh, shape: g, material, ...range });
  }
  return spans;
}
const streams = ["normals", "tangents", "uvs", "uvs1", "colors"] as const;
const materialKeys = [
  "side",
  "shadowSide",
  "forceSinglePass",
  "allowOverride",
  "visible",
  "opacity",
  "alphaToCoverage",
  "blendMode",
  "depthTest",
  "depthFunc",
  "polygonOffset",
  "depthWrite",
  "colorWrite",
  "stencil",
  "map",
] as const;
function equivalent(a: Material, b: Material) {
  return (
    a === b ||
    (a instanceof UnlitMaterial &&
      b instanceof UnlitMaterial &&
      a.constructor === UnlitMaterial &&
      b.constructor === UnlitMaterial &&
      materialKeys.every((k) => a[k] === b[k]))
  );
}
function tintMaterial(m: UnlitMaterial): UnlitMaterial {
  return new UnlitMaterial({
    side: m.side,
    shadowSide: m.shadowSide,
    forceSinglePass: m.forceSinglePass,
    allowOverride: m.allowOverride,
    visible: m.visible,
    opacity: m.opacity,
    alphaToCoverage: m.alphaToCoverage,
    blendMode: m.blendMode,
    depthTest: m.depthTest,
    depthFunc: m.depthFunc,
    polygonOffset: m.polygonOffset,
    depthWrite: m.depthWrite,
    colorWrite: m.colorWrite,
    stencil: m.stencil,
    map: m.map,
    vertexColors: true,
  });
}
function compatible(a: Span, b: Span) {
  return (
    equivalent(a.material, b.material) &&
    a.shape.mode === b.shape.mode &&
    streams.every((k) => !!a.shape[k] === !!b.shape[k]) &&
    a.mesh.layers === b.mesh.layers &&
    a.mesh.castShadow === b.mesh.castShadow &&
    a.mesh.receiveShadow === b.mesh.receiveShadow &&
    a.mesh.frustumCulled === b.mesh.frustumCulled &&
    a.mesh.renderOrder === b.mesh.renderOrder &&
    a.mesh.depthMode === b.mesh.depthMode &&
    a.mesh.renderLayer === b.mesh.renderLayer
  );
}
function makeBatch(
  run: readonly Span[],
  owned: Material[],
): BatchedMesh<Material> {
  const first = run[0],
    mesh = first.mesh;
  const tinted = run.some((span) => span.material !== first.material);
  const material = tinted
    ? tintMaterial(first.material as UnlitMaterial)
    : first.material;
  if (tinted) owned.push(material);
  const batch = new BatchedMesh(material, {
    sortMode: "none",
    renderOrder: mesh.renderOrder,
    depthMode: mesh.depthMode,
    renderLayer: mesh.renderLayer,
    castShadow: mesh.castShadow,
    receiveShadow: mesh.receiveShadow,
    frustumCulled: mesh.frustumCulled,
  });
  batch.name = mesh.name + "_batch";
  batch.layers = mesh.layers;
  const inv = resolveWorldTransform(mesh).clone().invert(),
    local = new Matrix4();
  const shapes = new Map<BufferGeometry, Map<string, number>>();
  try {
    for (const span of run) {
      let ids = shapes.get(span.shape);
      if (!ids) shapes.set(span.shape, (ids = new Map<string, number>()));
      const key =
        span.start + "/" + span.count + (tinted ? "/" + span.material.id : "");
      let id = ids.get(key);
      if (id === undefined) {
        const source = span.shape;
        if (!tinted && span.start === 0 && span.count === source.drawCount)
          id = batch.addGeometry(source);
        else {
          // Keep arbitrary start offsets, overlapping groups and unreferenced vertices: the original index order defines the primitives.
          const g = source.clone();
          try {
            if (span.start !== 0 || span.count !== source.drawCount)
              g.indices = source.indices
                ? source.indices.slice(span.start, span.start + span.count)
                : Uint32Array.from(
                    { length: span.count },
                    (_, i) => span.start + i,
                  );
            if (tinted) {
              const m = span.material as UnlitMaterial,
                colors = new Float32Array(g.vertexCount * 4);
              for (let i = 0; i < colors.length; i++)
                colors[i] =
                  m.color[i % 4] *
                  (m.vertexColors ? (source.colors?.[i] ?? 1) : 1);
              g.colors = colors;
            }
            g.clearGroups();
            g.setDrawRange(0, Infinity);
            id = batch.addGeometry(g);
          } finally {
            g.dispose();
          }
        }
        ids.set(key, id);
      }
      const instance = batch.addInstance(id);
      if (span.mesh !== mesh)
        batch.setMatrixAt(
          instance,
          local.multiplyMatrices(inv, resolveWorldTransform(span.mesh)),
        );
    }
    return batch;
  } catch (error) {
    batch.dispose();
    throw error;
  }
}

/** Converts consecutive compatible rigid mesh draws to reversible, shared-material batches. */
export class SceneOptimizer {
  readonly #batches: BatchedMesh<Material>[] = [];
  readonly #materials: Material[] = [];
  readonly #sources = new Map<Source, number>();
  constructor(readonly scene: Node) {}
  /** Batches owned by this optimizer after conversion. Source geometry and materials remain caller-owned. */
  get batches(): readonly BatchedMesh<Material>[] {
    return this.#batches;
  }
  /** Reduce rigid draws. Static group ordering can combine separate groups at the same priority. Rebuild those batches after editing group priorities. */
  toBatchedMesh(options: { groupOrder?: "live" | "static" } = {}): Node {
    if (this.#batches.length) return this.scene;
    const runs: Span[][] = [];
    let last: Span[] | undefined;
    let lastGroup: Group | number | null = null;
    const visit = (node: Node, group: Group | null) => {
      if (node instanceof Group) group = node;
      if (!node.visible || !node.enabled) return;
      if (node.clip || node instanceof LOD || node instanceof ClippingGroup) {
        last = undefined;
        return;
      }
      if (node instanceof Renderable) {
        const draws = supported(node) ? spans(node) : null;
        if (!draws) last = undefined;
        else {
          // A live group must be free to move its own draws independently.
          const key =
            options.groupOrder === "static"
              ? getGroupRenderOrder(node.parent)
              : group;
          for (const span of draws) {
            if (!last || lastGroup !== key || !compatible(last[0], span))
              runs.push((last = []));
            lastGroup = key;
            last.push(span);
          }
        }
      }
      for (const child of node.children) visit(child, group);
    };
    visit(this.scene, null);
    const merged = new Set<Source>();
    for (const run of runs)
      if (run.length > 1) for (const s of run) merged.add(s.mesh);
    try {
      for (const run of runs)
        if (merged.has(run[0].mesh)) {
          const batch = makeBatch(run, this.#materials);
          this.#batches.push(batch);
          run[0].mesh.add(batch);
        }
      for (const mesh of merged) {
        this.#sources.set(mesh, mesh.layers);
        mesh.layers = 0;
      }
    } catch (e) {
      this.dispose();
      throw e;
    }
    return this.scene;
  }
  /** Restore source layer membership, detach batches and release their owned geometry snapshots. */
  dispose(): void {
    for (const [mesh, layers] of this.#sources) mesh.layers = layers;
    this.#sources.clear();
    for (const batch of this.#batches) {
      batch.parent?.remove(batch);
      batch.dispose();
    }
    this.#batches.length = 0;
    for (const m of this.#materials) m.dispose();
    this.#materials.length = 0;
  }
}
