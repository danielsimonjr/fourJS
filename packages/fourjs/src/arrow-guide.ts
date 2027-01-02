import { BufferGeometry, coneGeometry, type Point3D } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Vector3, type Quaternion } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** A local-space direction indicator. Head width is the diameter of its cone. */
export interface ArrowGuideOptions {
  readonly origin?: Point3D;
  readonly direction?: Point3D;
  readonly length?: number;
  readonly headLength?: number;
  readonly headWidth?: number;
  readonly color?: readonly [number, number, number, number];
}

/** Rotate +Y toward a direction, including antiparallel and very large vectors. */
export function orientArrow(rotation: Quaternion, { x, y, z }: Point3D): void {
  const magnitude = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (!Number.isFinite(magnitude) || magnitude === 0)
    throw new RangeError("Arrow direction must be finite and nonzero.");
  x /= magnitude;
  y /= magnitude;
  z /= magnitude;
  const radial = Math.hypot(x, z);
  const axis =
    radial === 0
      ? new Vector3(1, 0, 0)
      : new Vector3(z / radial, 0, -x / radial);
  rotation.setFromAxisAngle(axis, Math.atan2(radial, y));
}

/** A line shaft and solid cone which can be repositioned and resized without rebuilding geometry. */
export class ArrowGuide extends Group {
  readonly shaft: Mesh<UnlitMaterial>;
  readonly head: Mesh<UnlitMaterial>;
  readonly material: UnlitMaterial;
  constructor(options: ArrowGuideOptions = {}) {
    super();
    const { origin = { x: 0, y: 0, z: 0 }, direction = { x: 0, y: 0, z: 1 } } =
      options;
    if (![origin.x, origin.y, origin.z].every(Number.isFinite))
      throw new RangeError("Arrow origin must be finite.");
    this.transform.position.set(origin.x, origin.y, origin.z);
    this.setDirection(direction);
    this.material = new UnlitMaterial({ color: options.color ?? [1, 1, 0, 1] });
    this.shaft = new Mesh(
      new BufferGeometry({
        mode: "lines",
        positions: Float32Array.of(0, 0, 0, 0, 1, 0),
      }),
      this.material,
    );
    this.head = new Mesh(
      coneGeometry({ radius: 0.5, height: 1, radialSegments: 5 }),
      this.material,
    );
    this.setLength(options.length ?? 1, options.headLength, options.headWidth);
    this.add(this.shaft, this.head);
  }

  /** Rotates the guide's local +Y axis along a finite nonzero direction. */
  setDirection(direction: Point3D): this {
    orientArrow(this.rotation, direction);
    return this;
  }

  /** Sets the distance to the tip, head length and head diameter in local units. */
  setLength(
    length: number,
    headLength = length * 0.2,
    headWidth = headLength * 0.2,
  ): this {
    if (
      ![length, headLength, headWidth].every(
        (n) => Number.isFinite(n) && n >= 0,
      ) ||
      headLength > length
    )
      throw new RangeError(
        "Arrow dimensions must be finite and nonnegative and the head must fit the length.",
      );
    const shaftLength = length - headLength;
    this.shaft.visible = shaftLength > 0;
    this.shaft.transform.scale.set(1, shaftLength, 1);
    this.head.visible = headLength > 0 && headWidth > 0;
    this.head.transform.position.set(0, length - headLength / 2, 0);
    this.head.transform.scale.set(headWidth, headLength, headWidth);
    return this;
  }

  /** Copies the displayed arrow while keeping each guide's geometry and material independently disposable. */
  copy(source: ArrowGuide): this {
    this.position.copy(source.position);
    this.rotation.copy(source.rotation);
    this.scale.copy(source.scale);
    this.visible = source.visible;
    this.shaft.visible = source.shaft.visible;
    this.shaft.scale.copy(source.shaft.scale);
    this.head.visible = source.head.visible;
    this.head.position.copy(source.head.position);
    this.head.scale.copy(source.head.scale);
    this.material.setColor(...source.material.color);
    return this;
  }

  /** Releases the resources created for both parts of this guide. */
  dispose(): void {
    this.shaft.geometry.dispose();
    this.head.geometry.dispose();
    this.material.dispose();
    this.shaft.dispose();
    this.head.dispose();
  }
}
