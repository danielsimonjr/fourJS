import { selectRectangle } from "@fourjs/input";
import { Matrix4, Vector2, Vector3 } from "@fourjs/math";
import { BatchedMesh, Mesh, PointCloud } from "@fourjs/render";
import {
  PerspectiveCamera,
  resolveWorldTransform,
  type Camera,
  type Node,
} from "@fourjs/scene";
import {
  threeInstanceHosts,
  threeInstanceSources,
} from "./three-instance-sources.js";

interface Candidate {
  node: Node;
  boundsMin: Vector3;
  boundsMax: Vector3;
  ids?: number[];
  index?: number;
}
/** Rectangle selection over a scene subtree, with separate identities for batched and imported instanced draws. */
export class SelectionBox {
  /** First drag corner in normalized device coordinates. */
  readonly startPoint = new Vector2();
  /** Opposite drag corner in normalized device coordinates. */
  readonly endPoint = new Vector2();
  /** Selected ordinary meshes (including line and point mesh topologies). */
  collection: Node[] = [];
  /** Selected source instance indices by imported host node. */
  readonly instances = new Map<Node, number[]>();
  /** Selected persistent batch IDs by batch node. */
  readonly batches = new Map<Node, number[]>();
  constructor(
    public camera: Camera,
    public scene: Node,
    public deep = Infinity,
  ) {}
  /** Selects mesh centers and instance origins, in scene traversal order. */
  select(
    start: Pick<Vector2, "x" | "y"> = this.startPoint,
    end: Pick<Vector2, "x" | "y"> = this.endPoint,
  ): Node[] {
    const rect = { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
    this.startPoint.set(rect.x1, rect.y1);
    this.endPoint.set(rect.x2, rect.y2);
    this.collection = [];
    this.instances.clear();
    this.batches.clear();
    const candidates: Candidate[] = [],
      scratch = new Matrix4(),
      origin = new Vector3(),
      world = new Vector3();
    const limited =
      this.camera instanceof PerspectiveCamera && this.deep !== Infinity;
    const view = limited
      ? this.camera.getViewWorldMatrix(new Matrix4()).invert()
      : undefined;
    const offer = (
      node: Node,
      point: Vector3,
      ids?: number[],
      index?: number,
    ) => {
      if (view) {
        world
          .copy(point)
          .applyMatrix4(resolveWorldTransform(node))
          .applyMatrix4(view);
        if (-world.z > this.deep) return;
      }
      candidates.push({ node, boundsMin: point, boundsMax: point, ids, index });
    };
    this.scene.traverse((node) => {
      if (threeInstanceHosts.has(node)) this.instances.set(node, []);
      if (node instanceof BatchedMesh) {
        const ids: number[] = [];
        this.batches.set(node, ids);
        for (const id of node.instanceIds())
          offer(
            node,
            new Vector3().setFromMatrixPosition(node.getMatrixAt(id, scratch)),
            ids,
            id,
          );
      } else if (node instanceof Mesh || node instanceof PointCloud) {
        const source = threeInstanceSources.get(node);
        const ids =
          source &&
          node.parent === source.host &&
          this.instances.get(source.host);
        if (source && ids) offer(node, origin, ids, source.index);
        else if (node.geometry.vertexCount)
          offer(node, node.geometry.bounds.center);
      }
    });
    for (const selected of selectRectangle(this.camera, rect, candidates, {
      depthRange: this.camera.projectionDepthRange,
    })) {
      if (selected.ids && selected.index !== undefined)
        selected.ids.push(selected.index);
      else this.collection.push(selected.node);
    }
    return this.collection;
  }
}
