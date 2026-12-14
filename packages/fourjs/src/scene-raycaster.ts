import { geometryPrimitiveRange, type BufferGeometry } from "@fourjs/geometry";
import {
  createPickRay,
  PrimitivePickGeometry,
  samplePickAttribute,
  triangleParameter,
  TrianglePickSurface,
  type PickHit,
} from "@fourjs/input";
import { Matrix4, Ray, Vector2, Vector3 } from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import { BatchedMesh, Mesh, Renderable, Sprite } from "@fourjs/render";
import {
  resolveWorldTransform,
  LOD,
  type Camera,
  type Node,
} from "@fourjs/scene";
import {
  threePrimitiveSources,
  threeInstanceHosts,
  threeInstanceSources,
} from "./three-instance-sources.js";

/** Owned world-space ray hit. Face indices, face normals and interpolated normals are in source geometry space. */
export interface SceneRayHit {
  object: Node;
  distance: number;
  point: Vector3;
  face?: {
    a: number;
    b: number;
    c: number;
    normal: Vector3;
    materialIndex: number;
  };
  faceIndex?: number;
  normal?: Vector3;
  barycoord?: Vector3;
  uv?: Vector2;
  uv1?: Vector2;
  index?: number;
  distanceToRay?: number;
  instanceId?: number;
  batchId?: number;
}

/** Optional node-level raycast override. Returning false skips this node's descendants. */
export interface SceneRaycastObject {
  raycast(raycaster: SceneRaycaster, hits: SceneRayHit[]): boolean | void;
}

/** Queries all primitive intersections with native scene nodes and their current poses. */
export class SceneRaycaster {
  readonly ray = new Ray();
  near = 0;
  far = Infinity;
  layers = 1;
  pointThreshold = 1;
  lineThreshold = 1;
  camera: Camera | null = null;

  /** Uses world coordinates. A non-unit direction does not change reported distances. */
  set(origin: Vector3, direction: Vector3): this {
    this.ray.set(origin, direction);
    return this;
  }
  /** Uses the resolved world origin and negative local Z axis of a controller or other scene node. */
  setFromNode(node: Node): this {
    const world = resolveWorldTransform(node);
    this.ray.origin.setFromMatrixPosition(world);
    this.ray.direction.set(0, 0, -1).transformDirection(world).normalize();
    return this;
  }
  /** Builds the ray through NDC. Perspective distances start at the eye and parallel projection distances start in the camera plane. */
  setFromCamera(ndc: { x: number; y: number }, camera: Camera): this {
    this.camera = camera;
    createPickRay(camera, ndc.x, ndc.y, this.ray.origin, this.ray.direction);
    const world = camera.getViewWorldMatrix(new Matrix4());
    if (camera.projectionMatrix.elements[11] === -1)
      this.ray.origin.setFromMatrixPosition(world);
    else {
      // A parallel lens maps camera z=0 to a constant clip depth. Unproject
      // there, since projecting the eye onto a skew ray misses that plane.
      this.ray.origin
        .set(ndc.x, ndc.y, camera.projectionMatrix.elements[14])
        .applyProjection(camera.inverseProjectionMatrix)
        .applyMatrix4(world);
    }
    return this;
  }
  /** Appends hits for this object and optionally its descendants, then sorts the output nearest first. */
  intersectObject(
    object: Node,
    recursive = true,
    out: SceneRayHit[] = [],
  ): SceneRayHit[] {
    return this.intersectObjects([object], recursive, out);
  }
  /** Appends owned results for each root. Layers filter individual nodes and leave descendants independently eligible. */
  intersectObjects(
    objects: readonly Node[],
    recursive = true,
    out: SceneRayHit[] = [],
  ): SceneRayHit[] {
    if (
      this.near < 0 ||
      this.far < this.near ||
      !Number.isFinite(this.near) ||
      Number.isNaN(this.far)
    )
      throw new RangeError("Invalid raycaster distance range.");
    const ray = this.ray.clone();
    ray.direction.normalize();
    if (!ray.direction.lengthSq()) return out;
    const visit = (node: Node) => {
      const eligible = !!(node.layers & this.layers);
      const custom = (node as Node & Partial<SceneRaycastObject>).raycast;
      if (eligible && custom) {
        if (custom.call(node, this, out) === false) return;
      } else if (eligible) {
        if (threeInstanceHosts.has(node)) {
          for (const child of node.children)
            if (threeInstanceSources.get(child)?.host === node)
              this.#intersect(child, ray, out);
        } else this.#intersect(node, ray, out);
      }
      if (eligible && !custom && node instanceof LOD) {
        const distance = ray.origin.distanceTo(
          new Vector3().setFromMatrixPosition(resolveWorldTransform(node)),
        );
        const level = node.selectForView(this.camera ?? node, distance);
        if (level) visit(level);
        return;
      }
      if (recursive)
        for (const child of node.children) {
          if (threeInstanceSources.get(child)?.host !== node) visit(child);
        }
    };
    for (const object of objects) visit(object);
    return out.sort((a, b) => a.distance - b.distance);
  }
  #intersect(node: Node, ray: Ray, out: SceneRayHit[]): void {
    if (!(node instanceof Renderable)) return;
    let world = resolveWorldTransform(node);
    const facing = node as Node & {
      worldMatrixForView?(camera: Node, world: Matrix4): Matrix4;
    };
    if (facing.worldMatrixForView) {
      if (!this.camera)
        throw new Error("Billboard raycasting requires a camera.");
      world = facing.worldMatrixForView(this.camera, world);
    }
    const mat = node.material as Material | readonly Material[];
    if (node instanceof BatchedMesh) {
      node.visitInstances(
        (
          id: number,
          g: BufferGeometry,
          m: Matrix4,
          start: number,
          count: number,
        ) => {
          this.#geometry(
            node,
            g,
            mat,
            new Matrix4().multiplyMatrices(world, m),
            ray,
            out,
            id,
            start,
            count,
          );
        },
      );
      return;
    }
    const geometry =
      node instanceof Mesh
        ? node.updateCpuGeometry(resolveWorldTransform, undefined, true)
        : node.geometry;
    this.#geometry(node, geometry, mat, world, ray, out);
  }
  #geometry(
    node: Node,
    geometry: BufferGeometry,
    materials: Material | readonly Material[],
    world: Matrix4,
    ray: Ray,
    out: SceneRayHit[],
    batchId?: number,
    start = 0,
    count = Infinity,
  ): void {
    if (geometry.mode !== "triangles") {
      const original = threePrimitiveSources.get(geometry);
      const points = geometry.mode === "points";
      const primitive = new PrimitivePickGeometry(
        original?.kind ?? (points ? "points" : "line-segments"),
        original?.geometry ?? geometry,
        {
          start: original?.start ?? start,
          count: original?.count ?? count,
          near: this.near,
          far: this.far,
          threshold: points ? this.pointThreshold : this.lineThreshold,
        },
      );
      const hits: PickHit[] = [];
      const bounds = geometry.computeBounds();
      primitive.intersect(
        { node, boundsMin: bounds.min, boundsMax: bounds.max },
        world,
        ray.origin,
        ray.direction,
        hits,
        0,
      );
      for (const h of hits)
        out.push({
          object: node,
          distance: h.distance,
          point: h.point,
          index: h.primitive!.index,
          ...(points && { distanceToRay: h.primitive!.distanceToRay }),
          ...(batchId !== undefined && { batchId }),
        });
      return;
    }
    if (world.determinant() === 0) return;
    const local = ray.clone().applyMatrix4(new Matrix4().copy(world).invert());
    const bounds = geometry.computeBounds();
    if (!local.intersectBox(bounds, new Vector3())) return;
    const groups = Array.isArray(materials) ? geometry.groups : [undefined];
    const scratch = new TrianglePickSurface();
    const identity = threeInstanceSources.get(node);
    const instance = identity?.host === node.parent ? identity : undefined;
    for (const group of groups) {
      const slot = group?.materialIndex ?? 0;
      const material: Material = Array.isArray(materials)
        ? (materials as readonly Material[])[slot]
        : (materials as Material);
      if (!material || material.disposed) continue;
      const span = geometryPrimitiveRange(geometry, group);
      const stop = Math.min(span.start + span.count, start + count);
      for (
        let corner = Math.max(span.start, start);
        corner + 2 < stop;
        corner += 3
      ) {
        const d = triangleParameter(
          geometry,
          corner,
          local.origin,
          local.direction,
          scratch,
          Infinity,
          node instanceof Sprite ? "double" : material.side,
        );
        if (d < 0 || d < this.near || d > this.far) continue;
        const coords = (stream: Float32Array, width: number) => {
          const data = new Array<number>(width);
          samplePickAttribute(scratch, stream, width, data);
          return data;
        };
        const hit: SceneRayHit = {
          object: instance?.host ?? node,
          distance: d,
          point: ray.at(d, new Vector3()),
        };
        if (node instanceof Sprite) {
          const p = local.at(d, new Vector3());
          hit.uv = new Vector2(
            p.x / node.width + node.anchor.x,
            p.y / node.height + node.anchor.y,
          );
          out.push(hit);
          return;
        }
        if (geometry.uvs)
          hit.uv = new Vector2().fromArray(coords(geometry.uvs, 2));
        if (geometry.uvs1)
          hit.uv1 = new Vector2().fromArray(coords(geometry.uvs1, 2));
        if (geometry.normals) {
          hit.normal = new Vector3().fromArray(coords(geometry.normals, 3));
          if (hit.normal.dot(local.direction) > 0) hit.normal.negate();
        }
        const { a, b, c } = scratch;
        const vertex = (i: number) =>
          new Vector3().fromArray(geometry.positions, 3 * i);
        const va = vertex(a);
        hit.face = {
          a,
          b,
          c,
          normal: vertex(b).sub(va).cross(vertex(c).sub(va)).normalize(),
          materialIndex: slot,
        };
        hit.faceIndex = scratch.faceIndex;
        hit.barycoord = new Vector3(
          scratch.weightA,
          scratch.weightB,
          scratch.weightC,
        );
        if (instance) hit.instanceId = instance.index;
        if (batchId !== undefined) hit.batchId = batchId;
        out.push(hit);
      }
    }
  }
}
