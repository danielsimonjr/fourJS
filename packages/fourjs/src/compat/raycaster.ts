import type { BufferGeometry } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import type { Node } from "@fourjs/scene";
import type { Mesh } from "@fourjs/render";
import type { Vector3 as NativeVector } from "@fourjs/math";
import { SceneRaycaster, type SceneRayHit } from "../scene-raycaster.js";
import { Matrix4, Ray, Vector2, Vector3 } from "./math.js";
import type { Camera } from "./cameras.js";
import { Layers } from "./events.js";
import type { Object3D } from "./object3d.js";

/** World-space hit and source object returned by the raycaster. */
export interface Intersection extends Omit<
  SceneRayHit,
  "object" | "point" | "normal" | "barycoord" | "uv" | "uv1" | "face"
> {
  object: Object3D;
  pointOnLine?: Vector3;
  point: Vector3;
  normal?: Vector3;
  barycoord?: Vector3;
  uv?: Vector2;
  uv1?: Vector2;
  face?: {
    a: number;
    b: number;
    c: number;
    normal: Vector3;
    materialIndex: number;
  };
}

/** World-space picking with per-object dispatch and independent child layer masks. */
export class Raycaster {
  readonly ray: Ray;
  readonly layers = new Layers();
  camera: Camera | null = null;
  params = {
    Mesh: {},
    Line: { threshold: 1 },
    Line2: { threshold: 0 },
    LOD: {},
    Points: { threshold: 1 },
    Sprite: {},
  };
  readonly native = new SceneRaycaster();
  constructor(
    origin: NativeVector = new Vector3(),
    direction: NativeVector = new Vector3(0, 0, -1),
    public near = 0,
    public far = Infinity,
  ) {
    this.ray = new Ray(origin, direction);
  }
  set(origin: NativeVector, direction: NativeVector): void {
    this.ray.set(origin, direction);
  }
  setFromCamera(coords: { x: number; y: number }, camera: Camera): void {
    this.native.setFromCamera(coords, camera.native);
    this.ray.copy(this.native.ray);
    this.camera = camera;
  }
  setFromXRController(controller: { matrixWorld: Matrix4 }): this {
    const matrix = controller.matrixWorld;
    this.ray.origin.setFromMatrixPosition(matrix);
    this.ray.direction
      .set(0, 0, -1)
      .applyMatrix4(new Matrix4().extractRotation(matrix));
    return this;
  }
  intersectObject(
    object: Object3D,
    recursive = true,
    intersections: Intersection[] = [],
  ): Intersection[] {
    return this.intersectObjects([object], recursive, intersections);
  }
  intersectObjects(
    objects: readonly Object3D[],
    recursive = true,
    intersections: Intersection[] = [],
  ): Intersection[] {
    const visit = (node: Object3D) => {
      if (node.layers.test(this.layers)) {
        const propagate: unknown = node.raycast(this, intersections);
        if (propagate === false) return;
      }
      if (recursive) for (const child of node.children) visit(child);
    };
    for (const root of objects) visit(root);
    return intersections.sort((a, b) => a.distance - b.distance);
  }
}

type MeshView = Object3D & {
  readonly native: Mesh<Material>;
  readonly geometry: { readonly native: BufferGeometry };
  readonly material: { readonly native: Material; readonly wireframe: boolean };
};

/** Pick source triangles even when the draw pass uses a derived wireframe. */
export function raycastMesh(
  mesh: MeshView,
  raycaster: Raycaster,
  intersections: Intersection[],
  instances?: Node,
  source: BufferGeometry = mesh.geometry.native,
): void {
  const picker = raycaster.native;
  picker.ray.copy(raycaster.ray);
  picker.near = raycaster.near;
  picker.far = raycaster.far;
  picker.camera = raycaster.camera?.native ?? null;
  picker.layers = 0xffffffff;
  picker.pointThreshold = raycaster.params.Points.threshold;
  picker.lineThreshold = raycaster.params.Line.threshold;
  const node = mesh.native;
  const previous = node.bindGeometry;

  if (!instances && previous !== source) node.geometry = source;
  node.material = mesh.material.native;
  let hits: SceneRayHit[];
  try {
    hits = picker.intersectObject(instances ?? node, false);
  } finally {
    if (mesh.material.wireframe && previous !== source)
      node.geometry = previous;
  }
  for (const hit of hits) {
    const { point, normal, face, barycoord, uv, uv1, ...rest } = hit;
    intersections.push({
      ...rest,
      object: mesh,
      point: new Vector3().copy(point),
      ...(normal && { normal: new Vector3().copy(normal) }),
      ...(face && {
        face: { ...face, normal: new Vector3().copy(face.normal) },
      }),
      ...(barycoord && { barycoord: new Vector3().copy(barycoord) }),
      ...(uv && { uv: new Vector2().copy(uv) }),
      ...(uv1 && { uv1: new Vector2().copy(uv1) }),
    });
  }
}
