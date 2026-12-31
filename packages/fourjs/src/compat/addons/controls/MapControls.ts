import { createPickRay } from "@fourjs/input";
import { Vector3 } from "../../math.js";
import { MOUSE, TOUCH } from "../../constants.js";
import { OrbitControls } from "./OrbitControls.js";

/** Pan along the ground with the primary pointer and orbit with the secondary one. */
export class MapControls extends OrbitControls {
  override screenSpacePanning = false;
  override mouseButtons: OrbitControls["mouseButtons"] = {
    LEFT: MOUSE.PAN,
    MIDDLE: MOUSE.DOLLY,
    RIGHT: MOUSE.ROTATE,
  };
  override touches: OrbitControls["touches"] = {
    ONE: TOUCH.PAN,
    TWO: TOUCH.DOLLY_ROTATE,
  };

  #anchor?: Vector3;
  #intersection(x: number, y: number) {
    const r = this.domElement!.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const origin = new Vector3(),
      direction = new Vector3();
    const camera = this.object.native;
    createPickRay(
      camera,
      (2 * (x - r.left)) / r.width - 1,
      1 - (2 * (y - r.top)) / r.height,
      origin,
      direction,
      camera.projectionDepthRange,
    );
    const up = this.object.up;
    const denominator = direction.dot(up);
    if (Math.abs(denominator) < 1e-12) return;
    const t = (this.target.dot(up) - origin.dot(up)) / denominator;
    if (t >= 0) return origin.addScaledVector(direction, t);
  }
  protected override groundPan = (x: number, y: number, begin: boolean) => {
    const point = this.#intersection(x, y);
    if (begin) this.#anchor = point;
    else {
      if (point && this.#anchor) this.panOffset.subVectors(this.#anchor, point);
      this.update();
    }
  };
}
