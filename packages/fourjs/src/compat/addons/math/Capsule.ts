import { Capsule as NativeCapsule } from "@fourjs/math";
import { Vector3 } from "../../math.js";

/** A swept segment exposing the mutable vectors of its native axis. */
export class Capsule extends NativeCapsule {
  constructor(start = new Vector3(), end = new Vector3(0, 1, 0), radius = 1) {
    super(start, end, radius);
  }
  get start() {
    return this.axis.start as Vector3;
  }
  set start(p: Vector3) {
    this.axis.start = p;
  }
  get end() {
    return this.axis.end as Vector3;
  }
  set end(p: Vector3) {
    this.axis.end = p;
  }
  override clone() {
    return new Capsule().copy(this);
  }
}
