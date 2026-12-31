import { roundedBoxGeometry } from "@fourjs/geometry";
import {
  reserve,
  segments as subdivisions,
} from "../../../three-primitive-surface.js";
import { BoxGeometry, BufferAttribute } from "../../geometry.js";
import { bakedJSON } from "./generated.js";

type Parameters = {
  width: number;
  height: number;
  depth: number;
  segments: number;
  radius: number;
};

/** A non-indexed rounded box with six material groups and arc-length UVs. */
export class RoundedBoxGeometry extends BoxGeometry {
  declare parameters: Parameters;
  constructor(width = 1, height = 1, depth = 1, segments = 2, radius = 0.1) {
    const n = subdivisions({ segments }, "segments", 2, 0);
    reserve(36 * (2 * n + 1) ** 2);
    if (
      !Number.isFinite(radius) ||
      radius < 0 ||
      Math.min(width, height, depth) <= 0
    )
      throw new RangeError(
        "Expected positive box dimensions and nonnegative radius.",
      );
    super(width, height, depth);
    this.type = "RoundedBoxGeometry";
    this.parameters = {
      width,
      height,
      depth,
      segments: n,
      radius: Math.min(radius, width / 2, height / 2, depth / 2),
    };
    if (!n || !radius) return;
    const rounded = roundedBoxGeometry({
      ...this.parameters,
      uvMode: "rounded",
    });
    // Reorder the native chart ranges into material order while expanding.
    const index = rounded.indices!;
    const { positions: source, normals: directions, uvs: chart } = rounded;
    const positions = new Float32Array(index.length * 3);
    const normals = new Float32Array(index.length * 3);
    const uvs = new Float32Array(index.length * 2);
    this.setIndex(null);
    this.clearGroups();
    let next = 0;
    for (const { start, count, materialIndex } of rounded.groups) {
      this.addGroup(next, count, materialIndex);
      for (let i = start; i < start + count; i++, next++) {
        const k = index[i];
        for (let component = 0; component < 3; component++) {
          positions[3 * next + component] = source[3 * k + component];
          normals[3 * next + component] = directions![3 * k + component];
        }
        uvs[2 * next] = chart![2 * k];
        uvs[2 * next + 1] = chart![2 * k + 1];
      }
    }
    rounded.dispose();
    this.setAttribute("position", new BufferAttribute(positions, 3));
    this.setAttribute("normal", new BufferAttribute(normals, 3));
    this.setAttribute("uv", new BufferAttribute(uvs, 2));
  }
  override toJSON() {
    return bakedJSON(this);
  }
  static override fromJSON(data: Record<string, unknown>) {
    const { width, height, depth, segments, radius } =
      data as Partial<Parameters>;
    return new RoundedBoxGeometry(width, height, depth, segments, radius);
  }
}
