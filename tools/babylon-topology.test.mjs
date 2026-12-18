import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CreateRibbonVertexData,
  ExtrudeShape,
  Mesh,
  NullEngine,
  Scene,
  Vector3,
} from "@babylonjs/core";
import {
  loftGeometry,
  extrudeGeometry,
} from "../packages/geometry/dist/index.js";

const profile = [
  [0, 0],
  [3, 0],
  [3, 2],
  [0, 2],
].map(([x, y]) => new Vector3(x, y, 0));

test("ribbon profile and array closure independently preserve vertex order and oriented faces", () => {
  const sections = [0, 2, 5].map((z) =>
    profile.map((p) => new Vector3(p.x + z * z, p.y, z)),
  );
  for (const closePath of [false, true])
    for (const closeArray of [false, true]) {
      const ref = CreateRibbonVertexData({
        pathArray: sections,
        closePath,
        closeArray,
      });
      const g = loftGeometry(
        closeArray ? [...sections, sections[0]] : sections,
        { closed: closePath },
      );
      try {
        assert.deepEqual(g.positions, Float32Array.from(ref.positions));
        assert.equal(
          g.indices.length,
          6 * (2 + Number(closeArray)) * (3 + Number(closePath)),
        );
        assert.equal(g.indices.length, ref.indices.length);
        for (let k = 0; k < g.indices.length; k += 6) {
          // Reverse both reference triangles and rotate the second to its native start.
          const [a, d, b, c, e, f] = ref.indices.slice(k, k + 6);
          assert.deepEqual([...g.indices.slice(k, k + 6)], [a, b, d, e, c, f]);
        }
      } finally {
        g.dispose();
      }
    }
});

// Weld coincident vertices and ignore collapsed triangles in Babylon's cap fans.
// Different triangulations must enclose the same area and expose the same edges.
function surface(positions, indices) {
  const edges = new Map();
  let area = 0;
  for (let k = 0; k < indices.length; k += 3) {
    const points = Array.from(indices.slice(k, k + 3), (i) =>
      Vector3.FromArray(positions, 3 * i),
    );
    const [a, b, c] = points;
    const twice = Vector3.Cross(b.subtract(a), c.subtract(a)).length();
    if (!twice) continue;
    area += twice / 2;
    for (let i = 0; i < 3; i++) {
      const key = [points[i], points[(i + 1) % 3]]
        .map((p) => p.asArray().join(","))
        .sort((a, b) => a.localeCompare(b))
        .join("|");
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  const boundary = [];
  for (const [key, count] of edges) {
    assert.ok(count <= 2);
    if (count === 1) boundary.push(key);
  }
  return { area, boundary: boundary.sort((a, b) => a.localeCompare(b)) };
}

test("straight closed-profile extrusions with and without end caps", (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  for (const capped of [false, true]) {
    const ref = ExtrudeShape(
      "reference",
      {
        shape: profile,
        path: [Vector3.Zero(), new Vector3(0, 0, 4)],
        firstNormal: new Vector3(1, 0, 0),
        closeShape: true,
        cap: capped ? Mesh.CAP_ALL : Mesh.NO_CAP,
      },
      scene,
    );
    const g = extrudeGeometry({
      shape: profile,
      depthOrigin: "start",
      depth: 4,
      capped,
    });
    try {
      const native = surface(g.positions, g.indices);
      assert.equal(native.area, capped ? 52 : 40);
      assert.equal(native.boundary.length, capped ? 0 : 8);
      assert.deepEqual(
        native,
        surface(ref.getVerticesData("position"), ref.getIndices()),
      );
    } finally {
      ref.dispose();
      g.dispose();
    }
  }
});
