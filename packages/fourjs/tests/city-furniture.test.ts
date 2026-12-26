import { expect, it } from "vitest";
import { streetTreeGeometry } from "../src/city-street-tree.js";
import {
  streetlightGeometry,
  trafficlightGeometry,
  trashcanGeometry,
  benchGeometry,
  hydrantGeometry,
} from "../src/city-furniture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([
  ["streetlight", streetlightGeometry],
  ["street tree", streetTreeGeometry],
  ["trafficlight", trafficlightGeometry],
  ["can", trashcanGeometry],
  ["bench", benchGeometry],
  ["hydrant", hydrantGeometry],
] as const)("matches r187 %s triangles and material regions", (name, make) => {
  const g = make();
  try {
    const ref = recording(name);
    const indices = g.indices!,
      upstream = ref.index;
    expect(indices.length).toBe(upstream.length);
    for (let i = 0; i < indices.length; i += 3) {
      // Equivalent cyclic corner orders preserve the winding of each ring triangle.
      const first = [indices[i], indices[i + 1], indices[i + 2]].indexOf(
        upstream[i],
      );
      if (
        first < 0 ||
        indices[i + ((first + 1) % 3)] !== upstream[i + 1] ||
        indices[i + ((first + 2) % 3)] !== upstream[i + 2]
      )
        throw new Error(
          "Triangle winding or vertex indices differ at " + String(i),
        );
    }
    expect(g.getAttribute("partId")!.array).toEqual(ref.partId);
    for (const [actual, expected] of [
      [g.positions, ref.position],
      [g.normals!, ref.normal],
      [g.uvs!, ref.uv],
    ] as const) {
      expect(actual.length).toBe(expected.length);
      let max = 0;
      for (let i = 0; i < actual.length; i++)
        max = Math.max(max, Math.abs(actual[i] - expected[i]));
      expect(max).toBeLessThan(0.000001);
    }
  } finally {
    g.dispose();
  }
});
it("validates the dimensions of each furniture family", () => {
  for (const build of [
    () => streetlightGeometry({ height: 0 }),
    () => trafficlightGeometry({ reach: NaN }),
    () => trashcanGeometry({ radius: -1 }),
    () => benchGeometry({ length: Infinity }),
    () => hydrantGeometry({ radius: -1 }),
  ])
    expect(build).toThrow();
});

function heights(g: ReturnType<typeof benchGeometry>, part: number) {
  const ids = g.getAttribute("partId")!.array;
  return g.positions.filter((_, i) => i % 3 === 1 && ids[(i - 1) / 3] === part);
}

it("keeps the street tree crown with the branches when changing trunk height", () => {
  const short = streetTreeGeometry({ trunkHeight: 1 });
  const tall = streetTreeGeometry({ trunkHeight: 6 });
  try {
    const low = heights(short, 1),
      high = heights(tall, 1);
    expect(Math.min(...low)).toBeLessThan(Math.max(...heights(short, 0)));
    expect(Math.max(...high) - Math.max(...low)).toBeCloseTo(5);
    expect(heights(short, 2)).toEqual(heights(tall, 2));
  } finally {
    short.dispose();
    tall.dispose();
  }
});

it("fits the back slats between the seat and the top of the rear posts", () => {
  for (const backHeight of [0.65, 1.1]) {
    const g = benchGeometry({ backHeight });
    try {
      const top = Math.max(...heights(g, 0));
      expect(top).toBeGreaterThan(backHeight);
      expect(top).toBeLessThan(backHeight + 0.05);
    } finally {
      g.dispose();
    }
  }
});

it("seats the hydrant bonnet and operating nut on the resized barrel", () => {
  for (const [height, radius] of [
    [0.4, 0.13],
    [0.7, 0.13],
    [0.55, 0.1],
    [0.55, 0.2],
  ]) {
    const g = hydrantGeometry({ height, radius });
    try {
      const body = heights(g, 0);
      expect(Math.max(...body)).toBeCloseTo(
        0.08 + height + 0.12 + radius * 0.65,
      );
      const caps = heights(g, 1);
      expect(Math.max(...caps) - Math.max(...body)).toBeCloseTo(0.0705, 6);
      expect(Math.min(...caps)).toBeCloseTo(
        0.08 + 0.32 * (height / 0.55) - 0.085,
      );
      expect(Math.min(...body)).toBeCloseTo(0);
    } finally {
      g.dispose();
    }
  }
});
