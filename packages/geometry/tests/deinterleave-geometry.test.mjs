import { expect, it } from "vitest";
import {
  BufferAttribute,
  BufferGeometry,
  InterleavedStream,
  deinterleaveGeometry,
} from "../src/index.js";

it("detaches interleaved fields in place, preserving shared fields and contiguous attributes like r187", () => {
  const data = new Int16Array([
    99, 20, 1000, 1, 88, 60, -450, 2, 77, 140, 250, 3,
  ]);
  const stream = new InterleavedStream(data, 4),
    uv = stream.field(1, 2, true),
    id = stream.field(3, 1),
    loose = new BufferAttribute(new Float32Array([1, 2, 3]), 1);
  uv.semantic = "LIGHTMAP";
  const positions = new Float32Array(9),
    geom = new BufferGeometry({ positions })
      .setAttribute("mapA", uv)
      .setAttribute("mapB", uv)
      .setAttribute("face", id)
      .setAttribute("temperature", loose);
  const other = new BufferGeometry({ positions }).setAttribute("mapA", uv);
  const bytes = geom.byteLength;
  expect(deinterleaveGeometry(geom)).toBe(geom);
  expect(geom.getAttribute("mapA")).toBe(geom.getAttribute("mapB"));
  // three r187 deinterleaveGeometry
  for (const [name, array, normalized] of [
    ["mapA", Int16Array.of(20, 1000, 60, -450, 140, 250), true],
    ["face", Int16Array.of(1, 2, 3), false],
  ]) {
    const a = geom.getAttribute(name);
    expect(a.array).toEqual(array);
    expect(a.normalized).toBe(normalized);
  }
  expect(geom.getAttribute("temperature")).toBe(loose);
  expect(geom.getAttribute("mapA").semantic).toBe("LIGHTMAP");
  expect(geom.byteLength).toBe(bytes);
  data[1] = 12345;
  stream.markDirty(0, 1);
  expect(other.getAttribute("mapA").array[0]).toBe(12345);
  expect(geom.getAttribute("mapA").array[0]).toBe(20);
  geom.getAttribute("face").setComponent(0, 0, 17);
  expect(data[3]).toBe(1);
  const version = geom.version;
  deinterleaveGeometry(geom);
  expect(geom.version).toBe(version);
});
it("detaches repeated instance records and leaves empty geometry alone", () => {
  const g = new BufferGeometry({
    mode: "points",
    positions: new Float32Array(3),
  });
  const version = g.version;
  deinterleaveGeometry(g);
  expect(g.version).toBe(version);
  const data = new Uint8Array([0, 7, 0, 9]),
    s = new InterleavedStream(data, 2, "instance", 3);
  g.setAttribute("slot", s.field(1, 1));
  deinterleaveGeometry(g);
  const a = g.getAttribute("slot");
  expect(a.rate).toBe("instance");
  expect([...a.array]).toEqual([7, 7, 7, 9, 9, 9]);
  s.markDirty();
  expect(a.version).toBe(0);
  g.dispose();
  expect(() => deinterleaveGeometry(g)).toThrow(/disposed/);
});
