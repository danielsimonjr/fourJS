import type { Layers } from "../../events.js";
import { BufferGeometry } from "../../geometry.js";
import { InstancedMesh } from "../../instanced-mesh.js";
import { Matrix4, Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** World-space snapshots for static geometry queries. Pass layers for mesh triangles in draw order. */
export function worldPoints(root: Object3D, limit: number, layers?: Layers) {
  root.updateWorldMatrix(true, true);
  const points: Vector3[] = [];
  const local = new Matrix4(),
    world = new Matrix4();
  root.traverse((object) => {
    if (layers && (!(object instanceof Mesh) || !layers.test(object.layers)))
      return;
    if (!("geometry" in object) || !(object.geometry instanceof BufferGeometry))
      return;
    const { attributes, index } = object.geometry;
    const { position } = attributes;
    if (!position?.count) return;
    const order = layers ? index : null;
    const count = order?.count ?? position.count;
    const copies = object instanceof InstancedMesh ? object.count : 1;
    if (layers && count % 3 !== 0)
      throw new RangeError("Expected complete triangle triples.");
    if (count * copies > limit - points.length)
      throw new RangeError(
        "Spatial geometry snapshot exceeds its vertex budget.",
      );
    for (let i = 0; i < copies; i++) {
      if (object instanceof InstancedMesh) {
        object.getMatrixAt(i, local);
        world.multiplyMatrices(object.matrixWorld, local);
      } else world.copy(object.matrixWorld);
      for (let j = 0; j < count; j++) {
        const k = order?.getX(j) ?? j;
        if (!Number.isInteger(k) || k < 0 || k >= position.count)
          throw new RangeError("Invalid spatial geometry index.");
        const point = new Vector3();
        if (object instanceof Mesh) object.getVertexPosition(k, point);
        else point.fromBufferAttribute(position, k);
        points.push(point.applyMatrix4(world));
      }
    }
  });
  return points;
}
