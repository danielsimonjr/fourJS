import { Matrix4 } from "@fourjs/math";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { WireframeGeometry2 } from "three/addons/lines/WireframeGeometry2.js";
import { Wireframe } from "three/addons/lines/Wireframe.js";
import { Wireframe as GpuWireframe } from "three/addons/lines/webgpu/Wireframe.js";
import { it, expect } from "vitest";
import { wideLineGeometry } from "../src/wide-lines.js";

it("matches both r187 wireframe dash distances including the shared diagonal", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0, 0, 0, 0.75, 0, 0, 0.75, 0.5, 0, 0, 0.5, 0],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  for (const Model of [Wireframe, GpuWireframe]) {
    const lines = new WireframeGeometry2(geometry);
    const model = new Model(lines);
    model.computeLineDistances();
    const {
      instanceStart: a,
      instanceEnd: b,
      instanceDistanceStart: start,
      instanceDistanceEnd: end,
    } = lines.attributes;
    expect(a.count).toBe(5);
    const pairs = Array.from({ length: a.count }, (_, i) =>
      [a, b].map((v) => ({ x: v.getX(i), y: v.getY(i), z: v.getZ(i) })),
    ).flat();
    const stroke = wideLineGeometry(pairs, {
      segments: true,
      width: 4,
      clipFromLocal: new Matrix4(),
      viewportWidth: 120,
      viewportHeight: 80,
      pathUvs: true,
      cap: "butt",
    });
    expect(stroke.vertexCount).toBe(30);
    for (let i = 0; i < a.count; i++) {
      // r187 accumulates in a Float32Array, native distances round when written.
      expect(stroke.uvs[i * 12]).toBeCloseTo(start.getX(i), 6);
      expect(stroke.uvs[i * 12 + 4]).toBeCloseTo(end.getX(i), 6);
    }
    stroke.dispose();
    model.material.dispose();
    lines.dispose();
  }
  geometry.dispose();
});
