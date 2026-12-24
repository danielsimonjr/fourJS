import { expect, it } from "vitest";
import { splitMeshPolygon } from "../src/mesh-polygon.js";
import { createObjLoader } from "../src/obj.js";

const response = (text: string) =>
  ({
    ok: true,
    status: 200,
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  }) as never;
const rejected = { code: "UNTRUSTED_INPUT_REJECTED" };
/** Each case is refused or read in well under this; the old code needed far longer. */
const SOON = 180_000;

/** A 512-corner comb: nearly every convex corner has other corners to test. */
function comb(): Float32Array {
  const n = 512,
    xyz = new Float32Array(n * 3);
  for (let i = 0; i < n / 2; i++) {
    xyz[i * 3] = i;
    xyz[i * 3 + 1] = i % 2 ? 10 : 0.1;
  }
  for (let i = n / 2; i < n; i++) {
    xyz[i * 3] = n - i;
    xyz[i * 3 + 1] = -1 - (i % 2 ? 0 : 0.5);
  }
  return xyz;
}

it("reports the corner tests of a concave polygon so that callers can bound them", () => {
  const xyz = comb(),
    ids = Array.from({ length: 512 }, (_, i) => i);
  const fail = (reason: string): never => {
    throw new Error(reason);
  };
  let triangles = 0,
    work = 0;
  splitMeshPolygon(
    ids,
    xyz,
    (face) => (triangles += face.length - 2),
    () => undefined,
    fail,
    ids,
    (corners) => (work += corners),
  );
  expect(triangles).toBe(510);
  expect(work).toBeGreaterThan(50_000);
  // Without a separate counter the tests are charged to the byte reservation.
  let reserved = 0;
  splitMeshPolygon(
    ids,
    xyz,
    () => undefined,
    (bytes) => (reserved += bytes),
    fail,
  );
  expect(reserved).toBe(work + 512 * 8 + 510 * 72);
  expect(() =>
    splitMeshPolygon(
      ids,
      xyz,
      () => undefined,
      () => undefined,
      fail,
      ids,
      (corners) => {
        if ((work -= corners) < 0) fail("too much work");
      },
    ),
  ).not.toThrow();
});

it(
  "refuses an OBJ file whose concave polygons need more corner tests than its byte budget",
  async () => {
    const xyz = comb();
    let text = "";
    for (let i = 0; i < 512; i++)
      text += `v ${xyz[i * 3]} ${xyz[i * 3 + 1]} 0\n`;
    const face =
      "f " + Array.from({ length: 512 }, (_, i) => i + 1).join(" ") + "\n";
    const loader = createObjLoader({ maximumDecodedBytes: 16 * 1024 * 1024 });
    // Each face decodes to under 40 kB, so 300 of them fit the byte budget.
    const one = await loader.load(response(text + face), "a.obj");
    expect(one.positions).toHaveLength(510 * 9);
    await expect(
      loader.load(response(text + face.repeat(300)), "a.obj"),
    ).rejects.toMatchObject({
      ...rejected,
      message: "OBJ polygons exceed maximumDecodedBytes.",
    });
  },
  SOON,
);
