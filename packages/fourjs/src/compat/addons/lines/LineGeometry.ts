import { LineSegmentsGeometry } from "./LineSegmentsGeometry.js";
import { checkedLength, vertices, type Tuples } from "./line-data.js";
import type { BufferGeometry } from "../../geometry.js";

function pairs(input: Tuples) {
  const n = checkedLength(input, true);
  if (
    n === 3 &&
    ![input[0], input[1], input[2]].every((v) =>
      Number.isFinite(Math.fround(v)),
    )
  )
    throw new RangeError("Expected a finite point.");
  const data = new Float32Array(Math.max(0, n - 3) * 2);
  for (let i = 0; i < data.length; i += 6)
    for (let j = 0; j < 6; j++) data[i + j] = input[i / 2 + j];
  return data;
}

/** Connect consecutive XYZ positions into independent, jointly shaded segments. */
export class LineGeometry extends LineSegmentsGeometry {
  readonly isLineGeometry = true;
  override type = "LineGeometry";
  override setPositions(values: Tuples): this {
    return super.setPositions(pairs(values));
  }
  override setColors(values: Tuples): this {
    return super.setColors(pairs(values));
  }
  override setFromPoints(
    points: readonly { x: number; y: number; z?: number }[],
  ): this {
    if (points.length > 1048577)
      throw new RangeError("Too many connected line points.");
    const data = new Float32Array(points.length * 3);
    points.forEach(({ x, y, z }, i) => {
      data[3 * i] = x;
      data[3 * i + 1] = y;
      data[3 * i + 2] = z ?? 0;
    });
    return this.setPositions(data);
  }
  fromLine(source: { geometry: BufferGeometry }) {
    return this.setPositions(vertices(source.geometry));
  }
}
