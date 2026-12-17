import {
  boxGeometry,
  cylinderGeometry,
  mergeGeometries,
  sphereGeometry,
  transformGeometry,
  type BufferGeometry,
} from "fourJS/geometry";
import type { Material } from "fourJS/materials";
import { Matrix4, Quaternion, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import type { Node } from "fourJS/scene";

const yAxis = new Vector3(0, 1, 0);
const identity = new Quaternion();
const unit = new Vector3(1, 1, 1);
const cube = boxGeometry();
const bulb = sphereGeometry({ radius: 1, widthSegments: 6, heightSegments: 4 });
const tubes = new Map<number, BufferGeometry>();

/** Bake the static parts of a moving assembly into one mesh per material. */
export class Model {
  private readonly batches = new Map<Material, BufferGeometry[]>();
  private add(
    material: Material,
    source: BufferGeometry,
    center: Vector3,
    rotation = identity,
    scale = unit,
  ) {
    let parts = this.batches.get(material);
    if (!parts) this.batches.set(material, (parts = []));
    parts.push(
      transformGeometry(source, new Matrix4().compose(center, rotation, scale)),
    );
  }

  /** Place a rectangular part by its center and local dimensions. */
  box(
    material: Material,
    center: Vector3,
    width: number,
    height: number,
    depth: number,
    rotation?: Quaternion,
  ) {
    this.add(
      material,
      cube,
      center,
      rotation,
      new Vector3(width, height, depth),
    );
  }

  /** Join two endpoints with a round strut. */
  beam(material: Material, a: Vector3, b: Vector3, radius: number, sides = 6) {
    const delta = b.clone().sub(a);
    const length = delta.length();
    if (length === 0) return;
    let tube = tubes.get(sides);
    if (!tube)
      tubes.set(sides, (tube = cylinderGeometry({ radialSegments: sides })));
    this.add(
      material,
      tube,
      a.clone().lerp(b, 0.5),
      new Quaternion().setFromUnitVectors(yAxis, delta.normalize()),
      new Vector3(radius, length, radius),
    );
  }

  /** Add a low polygon sphere for lamps and small decorations. */
  ball(material: Material, center: Vector3, radius: number) {
    this.add(
      material,
      bulb,
      center,
      identity,
      new Vector3(radius, radius, radius),
    );
  }

  /** Place a cylinder or tapered drum around its local Y axis. */
  cylinder(
    material: Material,
    center: Vector3,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments = 16,
    rotation?: Quaternion,
  ) {
    const part = cylinderGeometry({
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
    });
    this.add(material, part, center, rotation);
    part.dispose();
  }

  /** Attach all batches to the scene or a movable group. */
  finish(parent: Node) {
    for (const [material, parts] of this.batches) {
      const geometry = mergeGeometries(parts);
      parent.add(new Renderable(geometry, material));
      for (const part of parts) part.dispose();
    }
    this.batches.clear();
  }
}
