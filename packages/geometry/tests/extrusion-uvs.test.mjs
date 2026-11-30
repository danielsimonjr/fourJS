import { expect, it } from "vitest";
import { extrudeGeometry, applyExtrusionUVs } from "../src/index.js";
it.each([true, false])(
  "maps caps and walls per triangle on a beveled extrusion, capped=%s",
  (capped) => {
    const input = extrudeGeometry({
      shape: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
        { x: 0, y: 3 },
      ],
      capped,
      bevelEnabled: true,
    });
    const snapshot = input.uvs.slice();
    let calls = 0;
    const output = applyExtrusionUVs(input, (surface, a, b, c) =>
      [a, b, c].map((p) => ({ x: ++calls, y: surface === "cap" ? p.x : p.z })),
    );
    expect(calls).toBe(input.drawCount);
    expect(output.groups).toEqual(input.groups);
    for (const group of output.groups)
      for (let i = group.start; i < group.start + group.count; i++) {
        expect(output.uvs[2 * i + 1]).toBe(
          output.positions[3 * i + (group.materialIndex === 0 ? 0 : 2)],
        );
      }
    expect(new Set(output.uvs.filter((_, i) => i % 2 === 0)).size).toBe(
      output.vertexCount,
    );
    expect(() =>
      applyExtrusionUVs(input, () => Array(3).fill({ x: 1e90, y: 0 })),
    ).toThrow(/Float32/);
    expect(input.uvs).toEqual(snapshot);
  },
);
