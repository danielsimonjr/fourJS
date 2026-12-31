import { sortInstanceAttributes } from "@fourjs/geometry";
import { Color } from "../../basic.js";
import type { BufferGeometry } from "../../geometry.js";
import type { InstancedMesh } from "../../instanced-mesh.js";
import { Matrix4, Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import { Group, type Object3D } from "../../object3d.js";

/** Converts each active instance of an {@link InstancedMesh} into an individual {@link Mesh} in a {@link Group}. */
export function createMeshesFromInstancedMesh(
  instancedMesh: InstancedMesh,
): Group {
  const group = new Group();
  const count = instancedMesh.count;
  const geometry = instancedMesh.geometry;
  const material = instancedMesh.material;
  const matrix = new Matrix4();
  const color = new Color();

  for (let i = 0; i < count; i++) {
    let meshMaterial = material;
    if (instancedMesh.instanceColor) {
      const cloned = material.clone();
      instancedMesh.getColorAt(i, color);
      if ("color" in cloned && cloned.color instanceof Color) {
        cloned.color.multiply(color);
      }
      meshMaterial = cloned;
    }
    const mesh = new Mesh(geometry, meshMaterial);
    instancedMesh.getMatrixAt(i, matrix);
    matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    group.add(mesh);
  }

  group.copy(instancedMesh, false);
  return group;
}

/** Splits a mesh with an array of materials into a {@link Group} with one {@link Mesh} per material. */
export function createMeshesFromMultiMaterialMesh(mesh: Mesh): Group {
  const materials = mesh.material;
  if (!Array.isArray(materials)) {
    const group = new Group();
    group.add(mesh.clone());
    return group;
  }
  const group = new Group();
  for (const material of materials) {
    const part = new Mesh(mesh.geometry, material);
    part.position.copy(mesh.position);
    part.quaternion.copy(mesh.quaternion);
    part.scale.copy(mesh.scale);
    group.add(part);
  }
  return group;
}

/** Creates a {@link Group} containing one {@link Mesh} per supplied material sharing `geometry`. */
export function createMultiMaterialObject(
  geometry: BufferGeometry,
  materials: readonly MeshSurface[],
): Group {
  const group = new Group();
  for (const material of materials) {
    group.add(new Mesh(geometry, material));
  }
  return group;
}

/** Folds every world-space vertex position across all {@link Mesh} descendants of `object`. */
export function reduceVertices<T>(
  object: Object3D,
  func: (accumulator: T, vertex: Vector3) => T,
  initialValue: T,
): T {
  let value = initialValue;
  const vertex = new Vector3();
  object.updateWorldMatrix(true, true);
  object.traverseVisible((child) => {
    if (!(child instanceof Mesh)) return;
    const geom = (child as Mesh<BufferGeometry>).geometry;
    const position = geom.getAttribute("position");
    if (!position) return;
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i);
      vertex.applyMatrix4(child.matrixWorld);
      value = func(value, vertex);
    }
  });
  return value;
}

/**
 * Sorts active instances of an {@link InstancedMesh} in place using native
 * `@fourjs/geometry` `sortInstanceAttributes`, keeping `instanceMatrix` and
 * `instanceColor` synchronized.
 */
export function sortInstancedMesh(
  mesh: InstancedMesh,
  compareFn: (indexA: number, indexB: number) => number,
): void {
  const attributes = new Map<string, Float32Array>();
  attributes.set("matrix", mesh.instanceMatrix.array);
  if (mesh.instanceColor) {
    attributes.set("color", mesh.instanceColor.array);
  }
  const sorted = sortInstanceAttributes(
    {
      count: mesh.count,
      capacity: mesh.instanceMatrix.count,
      attributes,
    },
    compareFn,
  );
  mesh.instanceMatrix.set(sorted.attributes.get("matrix")!);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.array.set(sorted.attributes.get("color")!);
    mesh.instanceColor.needsUpdate = true;
  }
}

/** Depth-first generator traversing `object` and all descendants. */
export function* traverseGenerator(object: Object3D): Generator<Object3D> {
  yield object;
  for (const child of object.children) {
    yield* traverseGenerator(child);
  }
}

/** Depth-first generator traversing `object` and all visible descendants. */
export function* traverseVisibleGenerator(
  object: Object3D,
): Generator<Object3D> {
  if (!object.visible) return;
  yield object;
  for (const child of object.children) {
    yield* traverseVisibleGenerator(child);
  }
}

/** Generator walking upward through `object.parent` ancestors. */
export function* traverseAncestorsGenerator(
  object: Object3D,
): Generator<Object3D> {
  let parent = object.parent;
  while (parent) {
    yield parent;
    parent = parent.parent;
  }
}
