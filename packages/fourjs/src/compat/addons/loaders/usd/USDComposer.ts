import type { UsdLayer, UsdPrim } from "@fourjs/assets";
import { BufferGeometry } from "../../../geometry.js";
import { Group, type Object3D } from "../../../object3d.js";
import { Matrix4 } from "../../../math.js";
import { Mesh } from "../../../mesh.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { usdGeometries } from "../../../../usd-geometry.js";
import { usdTransform } from "../../../../usd-time.js";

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
    const visit = (
      prim: UsdPrim,
      parent: Object3D,
      parentWorld: Matrix4,
    ): void => {
      const meshes =
        prim.typeName === "Mesh" && prim.properties.has("points")
          ? Array.from(
              usdGeometries(prim, undefined, true),
              ({ geometry }) =>
                new Mesh(
                  new BufferGeometry(geometry),
                  new MeshStandardMaterial(),
                ),
            )
          : [];
      const node = meshes.length === 1 ? meshes[0] : new Group();
      if (meshes.length > 1) node.add(...meshes);
      node.name = prim.name;

      const legacy = prim.properties.get("xformOp:transform")?.value;
      const { local, reset } = prim.properties.has("xformOpOrder")
        ? usdTransform(prim)
        : { local: new Matrix4(), reset: false };
      // Retain support for old documents that authored only a transform matrix.
      if (!prim.properties.has("xformOpOrder") && Array.isArray(legacy)) {
        const values = legacy.flatMap((row) =>
          Array.isArray(row) ? row.map(Number) : [Number(row)],
        );
        if (values.length === 16 && values.every(Number.isFinite))
          local.fromArray(values);
      }
      if (reset) local.premultiply(parentWorld.clone().invert());
      this.applyTransform(node, local);
      parent.add(node);
      const world = new Matrix4().multiplyMatrices(parentWorld, local);
      for (const child of prim.children) visit(child, node, world);
    };
    for (const prim of layer.roots) visit(prim, root, new Matrix4());
    return root;
  }
}
