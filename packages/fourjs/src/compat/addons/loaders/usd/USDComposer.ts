import type { UsdLayer, UsdPrim, UsdValue } from "@fourjs/assets";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
} from "../../../three.js";

/** USD specification record kinds compatible with Three.js r187 `USDComposer`. */
export const SpecType = Object.freeze({
  Unknown: 0,
  Attribute: 1,
  Connection: 2,
  Expression: 3,
  Mapper: 4,
  MapperArg: 5,
  Prim: 6,
  PseudoRoot: 7,
  Relationship: 8,
  RelationshipTarget: 9,
  Variant: 10,
  VariantSet: 11,
});

function readPointTriples(value: UsdValue | undefined): number[] {
  if (!Array.isArray(value)) return [];
  const out: number[] = [];
  for (const item of value) {
    if (Array.isArray(item) && item.length >= 3) {
      out.push(Number(item[0]), Number(item[1]), Number(item[2]));
    } else if (typeof item === "number") {
      out.push(item);
    }
  }
  return out;
}

function readIntList(value: UsdValue | undefined): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => Number(v));
}

function buildMeshFromPrim(
  prim: UsdPrim,
): Mesh<BufferGeometry, MeshStandardMaterial> | null {
  const points = readPointTriples(prim.properties.get("points")?.value);
  if (points.length < 9) return null;
  const counts = readIntList(prim.properties.get("faceVertexCounts")?.value);
  const rawIndices = readIntList(
    prim.properties.get("faceVertexIndices")?.value,
  );
  const triangles: number[] = [];
  if (counts.length > 0 && rawIndices.length > 0) {
    let cursor = 0;
    for (const count of counts) {
      if (count >= 3 && cursor + count <= rawIndices.length) {
        const i0 = rawIndices[cursor]!;
        for (let k = 1; k + 1 < count; k++) {
          triangles.push(
            i0,
            rawIndices[cursor + k]!,
            rawIndices[cursor + k + 1]!,
          );
        }
      }
      cursor += count;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(points), 3),
  );
  if (triangles.length > 0) geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial());
  mesh.name = prim.name;
  return mesh;
}

/** Composes parsed native {@link UsdLayer} prims into a Three.js-compatible {@link Group}. */
export class USDComposer {
  /** Applies a `Matrix4` or 16-element matrix array to an {@link Object3D}. */
  applyTransform(
    object: Object3D,
    matrix: Matrix4 | readonly number[],
  ): Object3D {
    const m =
      matrix instanceof Matrix4 ? matrix : new Matrix4().fromArray(matrix);
    m.decompose(object.position, object.quaternion, object.scale);
    object.updateMatrix();
    return object;
  }

  /** Composes a parsed {@link UsdLayer} hierarchy into a scene {@link Group}. */
  compose(layer: UsdLayer): Group {
    const root = new Group();
    const visit = (prim: UsdPrim, parent: Object3D): void => {
      const node: Object3D =
        prim.typeName === "Mesh"
          ? (buildMeshFromPrim(prim) ?? new Group())
          : new Group();
      node.name = prim.name;
      const xform = prim.properties.get("xformOp:transform")?.value;
      if (Array.isArray(xform)) {
        const flat = xform.flatMap((row) =>
          Array.isArray(row) ? row.map(Number) : [Number(row)],
        );
        if (flat.length === 16) this.applyTransform(node, flat);
      }
      parent.add(node);
      for (const child of prim.children) visit(child, node);
    };
    for (const prim of layer.roots) visit(prim, root);
    return root;
  }
}
