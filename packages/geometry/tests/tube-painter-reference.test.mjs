import { Color, Vector3 } from "three";
import { TubePainter } from "three/addons/misc/TubePainter.js";
import { expect, it } from "vitest";
import { TubeBrush } from "../src/index.js";

function measure(positions, indices, count) {
  let area = 0;
  let volume = 0;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    cross = new Vector3();
  for (let i = 0; i < count; i += 3) {
    a.fromArray(positions, 3 * (indices?.[i] ?? i));
    b.fromArray(positions, 3 * (indices?.[i + 1] ?? i + 1));
    c.fromArray(positions, 3 * (indices?.[i + 2] ?? i + 2));
    volume += a.dot(cross.crossVectors(b, c)) / 6;
    area += cross.crossVectors(b.sub(a), c.sub(a)).length() / 2;
  }
  return { area, volume };
}

it("matches r187 painted tube area and enclosed volume as independent strokes grow", () => {
  const brush = new TubeBrush();
  const ref = new TubePainter();
  try {
    for (const [origin, direction, size] of [
      [[0, 0, 0], [0, 0, 1], 12],
      [[3, 2, -2], [1, 2, 1], 30],
    ]) {
      const start = new Vector3(...origin);
      brush.radius = size * 0.01;
      ref.setSize(size);
      ref.setColor(new Color(0.25, 0.5, 0.75));
      brush.color = [0.25, 0.5, 0.75, 1];
      brush.moveTo(start);
      ref.moveTo(start);
      for (const t of [0.5, 1]) {
        const end = start.clone().addScaledVector(new Vector3(...direction), t);
        brush.lineTo(end);
        ref.lineTo(end);
        ref.update();
        const geometry = brush.buildGeometry();
        const reference = ref.mesh.geometry;
        const expected = measure(
          reference.attributes.position.array,
          null,
          reference.drawRange.count,
        );
        const actual = measure(
          geometry.positions,
          geometry.indices,
          geometry.drawCount,
        );
        expect(actual.area).toBeCloseTo(expected.area, 5);
        expect(actual.volume).toBeCloseTo(expected.volume, 5);
        expect(Array.from(geometry.colors.slice(-4))).toEqual([
          ...reference.attributes.color.array.slice(0, 3),
          1,
        ]);
        geometry.dispose();
      }
    }
  } finally {
    ref.mesh.geometry.dispose();
    ref.mesh.material.dispose();
  }
});
