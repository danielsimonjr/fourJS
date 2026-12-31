import { coneGeometry } from "@fourjs/geometry";
import type { Vector3 as NativeVector } from "@fourjs/math";
import { orientArrow } from "../arrow-guide.js";
import type { ColorRepresentation } from "./basic.js";
import { BufferGeometry } from "./geometry.js";
import { CompoundHelper } from "./helper-parts.js";
import { Vector3 } from "./math.js";
import { Mesh } from "./mesh.js";
import { Line } from "./primitives.js";

/** Local direction indicator with independently editable shaft and five-sided cone. */
export class ArrowHelper extends CompoundHelper {
  override type = "ArrowHelper";
  readonly line: Line;
  readonly cone: Mesh;
  constructor(
    direction: NativeVector = new Vector3(0, 0, 1),
    origin: NativeVector = new Vector3(),
    length = 1,
    color: ColorRepresentation = 0xffff00,
    headLength?: number,
    headWidth?: number,
  ) {
    super();
    if (![origin.x, origin.y, origin.z].every(Number.isFinite))
      throw new RangeError("Arrow origin must be finite.");
    this.position.copy(origin);
    this.setDirection(direction);
    this.line = this.own(
      new Line(
        new BufferGeometry().setFromPoints([
          new Vector3(),
          new Vector3(0, 1, 0),
        ]),
      ),
    );
    const head = coneGeometry({ radius: 0.5, height: 1, radialSegments: 5 });
    // The native cone is centered. Here the public cone origin is its tip.
    for (let i = 1; i < head.positions.length; i += 3) head.positions[i] -= 0.5;
    head.markDirty();
    this.cone = this.own(new Mesh(new BufferGeometry(head)));
    this.line.matrixAutoUpdate = this.cone.matrixAutoUpdate = false;
    this.setColor(color);
    this.setLength(length, headLength, headWidth);
  }
  /** Rotate the local +Y axis without moving the origin. */
  setDirection(direction: NativeVector): void {
    orientArrow(this.quaternion, direction);
  }
  /** Set the distance to the tip and the cone's length and diameter. */
  setLength(
    length: number,
    headLength = length * 0.2,
    headWidth = headLength * 0.2,
  ): void {
    if (
      ![length, headLength, headWidth].every(
        (n) => Number.isFinite(n) && n >= 0,
      )
    )
      throw new RangeError("Arrow dimensions must be finite and nonnegative.");
    this.line.scale.set(1, Math.max(0.0001, length - headLength), 1);
    this.cone.position.y = length;
    this.cone.scale.set(headWidth, headLength, headWidth);
    this.line.updateMatrix();
    this.cone.updateMatrix();
  }
  /** Tint the shaft and head together. */
  setColor(color: ColorRepresentation): void {
    this.line.material.color.set(color);
    this.cone.material.color.copy(this.line.material.color);
  }
}
