import { decalGeometry } from "@fourjs/geometry";
import { reserve } from "../../../three-primitive-surface.js";
import { Euler, Quaternion, Vector3 } from "../../math.js";
import type { BufferGeometry } from "../../geometry.js";
import type { Mesh, MeshSurface } from "../../mesh.js";
import { drawGeometry } from "../../mesh-geometry.js";
import { GeneratedGeometry } from "./generated.js";

type Source = Mesh<BufferGeometry, MeshSurface>;
type Parameters = {
  mesh: Source | undefined;
  position: Vector3;
  orientation: Euler;
  size: Vector3;
};

/** One projected position and its optional shading normal. */
export class DecalVertex {
  constructor(
    public position: Vector3,
    public normal: Vector3 | null = null,
  ) {}
  /** Copy both vectors so clipping edits cannot move the original vertex. */
  clone(): DecalVertex {
    return new DecalVertex(this.position.clone(), this.normal?.clone() ?? null);
  }
}

/** Project a local XY rectangle onto the base triangles of one world-space mesh. */
export class DecalGeometry extends GeneratedGeometry<Parameters> {
  constructor(
    mesh?: Source,
    position = new Vector3(),
    orientation = new Euler(),
    size = new Vector3(1, 1, 1),
  ) {
    const params = { mesh, position, orientation, size };
    const source = mesh && drawGeometry(mesh.geometry);
    if (!source || !mesh) {
      super(undefined, "DecalGeometry", params);
      return;
    }
    // Each of six clipping planes adds at most one polygon vertex. A
    // nine-sided clipped triangle produces at most seven triangles.
    reserve(7 * (source.indices?.length ?? source.vertexCount));
    mesh.updateWorldMatrix(true, false);
    super(
      decalGeometry(source, {
        worldMatrix: mesh.matrixWorld,
        position,
        orientation: new Quaternion().setFromEuler(orientation),
        size,
      }),
      "DecalGeometry",
      params,
    );
  }
}
