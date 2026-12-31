import { hierarchyLines } from "../../../static-triangle-index-helper.js";
import type { ColorRepresentation } from "../../basic.js";
import { BufferGeometry } from "../../geometry.js";
import { copyPart } from "../../helper-parts.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { LineSegments } from "../../primitives.js";
import type { Octree } from "../math/Octree.js";

function outlines(root: Octree) {
  // subTrees is mutable. Reject a cycle before replacing the last good drawing.
  const seen = new Set<Octree>(),
    nodes: Octree[] = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (seen.has(node))
      throw new TypeError("An octree node may appear only once.");
    seen.add(node);
    if (!node.box.isEmpty()) nodes.push(node);
    for (let i = node.subTrees.length - 1; i >= 0; i--)
      pending.push(node.subTrees[i]);
  }
  return new BufferGeometry(
    hierarchyLines({
      nodeCount: nodes.length,
      forEachBounds(visit) {
        for (const node of nodes) visit(node.box);
      },
    }),
  );
}

/** Draw the twelve bounds edges of each occupied spatial node, root first. */
export class OctreeHelper extends LineSegments {
  override type = "OctreeHelper";
  constructor(
    public octree: Octree,
    color: ColorRepresentation = 0xffff00,
  ) {
    super(outlines(octree), new LineBasicMaterial({ color }));
    this.syncResources();
  }
  /** Rebuild after editing the tree or replacing the root. */
  update(): void {
    const next = outlines(this.octree);
    this.geometry.dispose();
    this.geometry = next;
    this.syncResources();
  }
  override copy(source: this, recursive = true): this {
    this.octree = source.octree;
    copyPart(this, source, recursive);
    return this;
  }
  override clone(recursive = true): this {
    return new OctreeHelper(this.octree).copy(this, recursive) as this;
  }
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
