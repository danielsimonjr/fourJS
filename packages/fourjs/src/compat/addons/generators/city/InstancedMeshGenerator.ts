import { MeshBasicMaterial, type ColorRepresentation } from "../../../basic.js";
import type { BufferGeometry } from "../../../geometry.js";
import { Matrix4, Quaternion, Vector3 } from "../../../math.js";
import { Mesh, type MeshSurface } from "../../../mesh.js";
import { Group } from "../../../object3d.js";
import { MeshStandardMaterial } from "../../../standard.js";

/** An instanced mesh batch group backed by native fourJS Mesh children. */
export interface InstancedMeshBatch extends Group {
  count: number;
  geometry: BufferGeometry;
  material: MeshSurface;
  readonly matrices: Matrix4[];
  setMatrixAt(index: number, matrix: Matrix4): void;
  getMatrixAt(index: number, target: Matrix4): Matrix4;
  /**
   * Colors one instance. The instance gets its own copy of the batch material,
   * which later calls reuse.
   */
  setColorAt(index: number, color: ColorRepresentation): void;
  dispose(): void;
}

type InstanceMesh = Mesh<BufferGeometry, MeshSurface>;
type TintMaterial = MeshBasicMaterial | MeshStandardMaterial;

/** One entry per instance. `tints` holds the material an instance owns, if any. */
interface BatchState {
  readonly meshes: InstanceMesh[];
  readonly tints: (TintMaterial | undefined)[];
}

const states = new WeakMap<InstancedMeshBatch, BatchState>();

/** Removes the instances from `count` up and releases their own materials. */
function truncate(batch: InstancedMeshBatch, count: number): void {
  const { meshes, tints } = states.get(batch)!;
  for (let i = meshes.length - 1; i >= count; i--) {
    batch.remove(meshes[i]);
    tints[i]?.dispose();
  }
  meshes.length = Math.min(meshes.length, count);
  tints.length = meshes.length;
  batch.matrices.length = meshes.length;
}

function applyMatrix(mesh: InstanceMesh, matrix: Matrix4): void {
  const pos = new Vector3();
  const quat = new Quaternion();
  const scl = new Vector3();
  matrix.decompose(pos, quat, scl);
  mesh.position.copy(pos);
  mesh.quaternion.copy(quat);
  mesh.scale.copy(scl);
  // The decomposition drops shear. Render the supplied matrix itself.
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(matrix);
  mesh.matrixWorldNeedsUpdate = true;
}

function attachBatchApi(
  group: Group,
  geometry: BufferGeometry,
  material: MeshSurface,
): InstancedMeshBatch {
  const batch = group as InstancedMeshBatch;
  const matrices: Matrix4[] = [];
  const state: BatchState = { meshes: [], tints: [] };
  states.set(batch, state);

  batch.geometry = geometry;
  batch.material = material;
  Object.defineProperty(batch, "matrices", {
    value: matrices,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(batch, "count", {
    get: () => matrices.length,
    set: (next: number) => {
      truncate(
        batch,
        Math.max(0, Math.min(Math.trunc(next) || 0, matrices.length)),
      );
    },
    enumerable: true,
    configurable: true,
  });

  batch.setMatrixAt = (index: number, matrix: Matrix4): void => {
    if (index < 0 || index >= matrices.length) return;
    matrices[index] = matrix.clone();
    applyMatrix(state.meshes[index], matrix);
  };

  batch.getMatrixAt = (index: number, target: Matrix4): Matrix4 => {
    const source = matrices[index];
    if (source) target.copy(source);
    else target.identity();
    return target;
  };

  batch.setColorAt = (index: number, color: ColorRepresentation): void => {
    const mesh = state.meshes[index];
    if (!mesh) return;
    let tint = state.tints[index];
    if (!tint) {
      const base = batch.material;
      tint =
        base instanceof MeshStandardMaterial ||
        base instanceof MeshBasicMaterial
          ? base.clone()
          : new MeshStandardMaterial();
      state.tints[index] = tint;
      mesh.material = tint;
      mesh.syncResources();
    }
    tint.color.set(color);
  };

  batch.dispose = (): void => truncate(batch, 0);

  return batch;
}

/**
 * Updates an existing {@link InstancedMeshBatch} in place with a new matrix
 * list and optional per-instance colors.
 */
export function updateInstances(
  target: InstancedMeshBatch,
  matrices: readonly Matrix4[],
  colors?: readonly ColorRepresentation[],
): InstancedMeshBatch {
  // `matrices` can be the live list of `target`.
  const next = matrices.map((matrix) => matrix.clone());
  truncate(target, next.length);
  const { meshes } = states.get(target)!;
  for (let i = 0; i < next.length; i++) {
    target.matrices[i] = next[i];
    if (!meshes[i]) {
      meshes[i] = new Mesh(target.geometry, target.material);
      target.add(meshes[i]);
    }
    applyMatrix(meshes[i], next[i]);
    const tint = colors?.[i];
    if (tint !== undefined) target.setColorAt(i, tint);
  }
  return target;
}

/**
 * Creates a native-backed group of placed mesh instances for a shared geometry
 * and material, matching the r187 `createInstances` helper contract.
 */
export function createInstances(
  geometry: BufferGeometry,
  material: MeshSurface,
  matrices: readonly Matrix4[],
  colors?: readonly ColorRepresentation[],
): InstancedMeshBatch {
  const group = new Group();
  group.name = "InstancedMeshBatch";
  const batch = attachBatchApi(group, geometry, material);
  return updateInstances(batch, matrices, colors);
}

/** Base class for procedural city furniture and prop generators. */
export class InstancedMeshGenerator {
  readonly parameters: Record<string, unknown>;
  geometry: BufferGeometry | null = null;
  material: MeshStandardMaterial | null = null;
  mesh: InstancedMeshBatch | null = null;
  readonly #buildGeometry: () => BufferGeometry;
  readonly #buildMaterial: () => MeshStandardMaterial;
  readonly #name: string;

  constructor(
    buildGeometry: () => BufferGeometry,
    buildMaterial: () => MeshStandardMaterial = () =>
      new MeshStandardMaterial({ color: 0x808080, roughness: 0.75 }),
    parameters: Record<string, unknown> = {},
    name = "InstancedMeshGenerator",
  ) {
    this.#buildGeometry = buildGeometry;
    this.#buildMaterial = buildMaterial;
    this.parameters = { ...parameters };
    this.#name = name;
  }

  /** Builds or rebuilds the instanced batch at the supplied transforms. */
  build(
    matrices: readonly Matrix4[] = [new Matrix4()],
    colors?: readonly ColorRepresentation[],
  ): InstancedMeshBatch {
    this.dispose();
    const geometry = this.#buildGeometry();
    const material = this.#buildMaterial();
    const batch = createInstances(geometry, material, matrices, colors);
    batch.name = this.#name;
    this.geometry = geometry;
    this.material = material;
    this.mesh = batch;
    return batch;
  }

  /** Releases generated geometry, material, and placed mesh children. */
  dispose(): void {
    this.mesh?.dispose();
    this.mesh = null;
    this.geometry?.dispose();
    this.geometry = null;
    this.material?.dispose();
    this.material = null;
  }
}
