import { BufferGeometry } from "@fourjs/geometry";
import type { Box3 } from "@fourjs/math";
import type { StaticTriangleIndex } from "@fourjs/input";
import { UnlitMaterial, type UnlitMaterialOptions } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";

// Corner indices encode maximum X, Y, Z in bits 0, 1, 2. The lines wind
// around the near and far faces, then connect corresponding corners.
const edges = [
  7, 6, 6, 4, 4, 5, 5, 7, 3, 2, 2, 0, 0, 1, 1, 3, 7, 3, 6, 2, 4, 0, 5, 1,
];

/** Generate indexed bounds for a depth-first walk over a spatial hierarchy. */
export function hierarchyLines(index: {
  nodeCount: number;
  forEachBounds(visit: (box: Box3) => void): void;
}): BufferGeometry {
  const vertices = index.nodeCount * 8;
  const positions = new Float32Array(vertices * 3);
  const Index = vertices <= 65536 ? Uint16Array : Uint32Array;
  const indices = new Index(index.nodeCount * edges.length);
  let node = 0;
  index.forEachBounds(({ min, max }) => {
    const start = node * 8;
    for (let corner = 0; corner < 8; corner++) {
      const xyz = (start + corner) * 3;
      positions[xyz] = corner & 1 ? max.x : min.x;
      positions[xyz + 1] = corner & 2 ? max.y : min.y;
      positions[xyz + 2] = corner & 4 ? max.z : min.z;
    }
    for (let i = 0; i < edges.length; i++)
      indices[node * edges.length + i] = start + edges[i];
    node++;
  });
  return new BufferGeometry({ positions, indices, mode: "lines" });
}

/** Displays the local bounds of a static triangle picking and collision hierarchy. */
export class StaticTriangleIndexHelper extends Mesh<UnlitMaterial> {
  constructor(
    public index: StaticTriangleIndex,
    color: UnlitMaterialOptions["color"] = [1, 1, 0, 1],
  ) {
    super(hierarchyLines(index), new UnlitMaterial({ color }));
  }

  /** Rebuilds the wire boxes, optionally switching to a replacement collision index. */
  update(index = this.index): this {
    const next = hierarchyLines(index);
    const previous = this.geometry;
    this.geometry = next;
    this.index = index;
    previous.dispose();
    return this;
  }

  /** Releases the helper's line geometry and material. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
