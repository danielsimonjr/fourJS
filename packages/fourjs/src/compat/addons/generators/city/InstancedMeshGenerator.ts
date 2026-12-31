import { Color, type ColorRepresentation } from "../../../basic.js";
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
  setColorAt(index: number, color: ColorRepresentation): void;
  dispose(): void;
}

function applyMatrix(
  mesh: Mesh<BufferGeometry, MeshSurface>,
  matrix: Matrix4,
): void {
  const pos = new Vector3();
  const quat = new Quaternion();
  const scl = new Vector3();
  matrix.decompose(pos, quat, scl);
  mesh.position.copy(pos);
  mesh.quaternion.copy(quat);
  mesh.scale.copy(scl);
  mesh.updateMatrix();
}

function attachBatchApi(
  group: Group,
  geometry: BufferGeometry,
  material: MeshSurface,
): InstancedMeshBatch {
  const batch = group as InstancedMeshBatch;
  const matrices: Matrix4[] = [];
  const ownedMaterials: MeshStandardMaterial[] = [];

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
      const clamped = Math.max(0, Math.min(next, matrices.length));
      while (batch.children.length > clamped) {
        const removed = batch.children[batch.children.length - 1];
        if (removed) batch.remove(removed);
      }
      matrices.length = clamped;
    },
    enumerable: true,
    configurable: true,
  });

  batch.setMatrixAt = (index: number, matrix: Matrix4): void => {
    if (index < 0 || index >= matrices.length) return;
    matrices[index] = matrix.clone();
    const child = batch.children[index];
    if (child instanceof Mesh)
      applyMatrix(child as Mesh<BufferGeometry, MeshSurface>, matrix);
  };

  batch.getMatrixAt = (index: number, target: Matrix4): Matrix4 => {
    const source = matrices[index];
    if (source) target.copy(source);
    else target.identity();
    return target;
  };

  batch.setColorAt = (index: number, color: ColorRepresentation): void => {
    const child = batch.children[index];
    if (!(child instanceof Mesh)) return;
    const tinted = new MeshStandardMaterial({ color: new Color(color) });
    ownedMaterials.push(tinted);
    child.material = tinted;
    child.syncResources();
  };

  batch.dispose = (): void => {
    for (const child of [...batch.children]) batch.remove(child);
    for (const m of ownedMaterials) m.dispose();
    ownedMaterials.length = 0;
    matrices.length = 0;
  };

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
  const existing = target.children.length;
  for (let i = existing - 1; i >= matrices.length; i--) {
    const child = target.children[i];
    if (child) target.remove(child);
  }
  target.matrices.length = 0;
  for (let i = 0; i < matrices.length; i++) {
    const m = matrices[i] ?? new Matrix4();
    target.matrices.push(m.clone());
    const existingChild = target.children[i];
    let child: Mesh<BufferGeometry, MeshSurface>;
    if (existingChild instanceof Mesh) {
      child = existingChild as Mesh<BufferGeometry, MeshSurface>;
    } else {
      child = new Mesh(target.geometry, target.material);
      target.add(child);
    }
    applyMatrix(child, m);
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
