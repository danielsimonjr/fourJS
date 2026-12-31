import { parametricGeometry } from "@fourjs/geometry";
import { reserve } from "../../../three-primitive-surface.js";
import { Vector3 } from "../../math.js";
import { GeneratedGeometry } from "./generated.js";

/** Write the sampled position into target. The target is reused across calls. */
export type ParametricFunction = (
  u: number,
  v: number,
  target: Vector3,
) => void;
const wave: ParametricFunction = (u, v, out) =>
  out.set(u, v, Math.cos(u) * Math.sin(v));

/** Evaluate a parametric surface and its one-sided normal derivatives. */
export class ParametricGeometry extends GeneratedGeometry<{
  func: ParametricFunction;
  slices: number;
  stacks: number;
}> {
  constructor(func: ParametricFunction = wave, slices = 8, stacks = 8) {
    reserve((slices + 1) * (stacks + 1));
    const point = new Vector3();
    super(
      parametricGeometry(
        (u, v, out) => {
          func(u, v, point);
          out.copy(point);
        },
        slices,
        stacks,
      ),
      "ParametricGeometry",
      { func, slices, stacks },
    );
  }
}
