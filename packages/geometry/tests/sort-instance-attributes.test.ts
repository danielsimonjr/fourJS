import {
  BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
} from "three";
import { sortInstancedMesh } from "three/addons/utils/SceneUtils.js";
import { expect, it } from "vitest";
import { sortInstanceAttributes, type VertexArray } from "../src/index.js";
it("sorts full transform, tint and custom ID tuples stably and preserves source bits", () => {
  const transforms = Float32Array.from({ length: 64 }, (_, i) => i);
  const ids = Uint32Array.of(0xffffffff, 17, 305, 4);
  const bits = Uint32Array.of(0x7fc00001, 0x80000000, 0xffc00001, 0x3f800000);
  const attrs = new Map<string, VertexArray>([
    ["matrix", transforms],
    ["id", ids],
    ["value", new Float32Array(bits.buffer)],
  ]);
  const ranks = [2, -1, 2, 1];
  const result = sortInstanceAttributes(
    { count: 4, attributes: attrs },
    (a, b) => ranks[a] - ranks[b],
  );
  expect([...result.order]).toEqual([1, 3, 0, 2]);
  expect(result.attributes.get("id")).toEqual(
    Uint32Array.of(17, 4, 0xffffffff, 305),
  );
  const matrix = result.attributes.get("matrix")!;
  for (let i = 0; i < 4; i++)
    expect(matrix.slice(i * 16, (i + 1) * 16)).toEqual(
      transforms.slice(result.order[i] * 16, (result.order[i] + 1) * 16),
    );
  expect(new Uint32Array(result.attributes.get("value")!.buffer)).toEqual(
    Uint32Array.of(bits[1], bits[3], bits[0], bits[2]),
  );
  expect(ids[0]).toBe(0xffffffff);
});
it("supports empty instance sets and rejects mismatched records before sorting", () => {
  const run = (count: number, length: number) =>
    sortInstanceAttributes(
      { count, attributes: new Map([["id", new Uint16Array(length)]]) },
      () => 0,
    );
  expect(run(0, 0).attributes.get("id")).toEqual(new Uint16Array());
  for (const [count, length] of [
    [0, 1],
    [-1, 1],
    [1, 17],
    [3, 4],
    [2, 0],
  ])
    expect(() => run(count, length)).toThrow(RangeError);
});

it.each([0, 1, 3, 5])(
  "matches r187 instance sorting with %i active slots in preallocated streams",
  (count) => {
    const geometry = new BufferGeometry();
    const mesh = new InstancedMesh(geometry, new MeshBasicMaterial(), 5);
    mesh.count = count;
    const ranks = [2, 0, 0, -4, 1];
    const ids = Uint16Array.from([10, 11, 20, 21, 30, 31, 40, 41, 50, 51]);
    geometry.setAttribute("id", new InstancedBufferAttribute(ids, 2));
    for (let i = 0; i < 5; i++) {
      mesh.setMatrixAt(i, new Matrix4().makeTranslation(i, -i, i * 2));
      mesh.setColorAt(i, new Color(i / 5, 0.2, 1));
    }
    const attrs = new Map<string, VertexArray>([
      ["matrix", mesh.instanceMatrix.array.slice()],
      ["color", mesh.instanceColor!.array.slice()],
      ["id", ids.slice()],
    ]);
    const compare = (a: number, b: number) => ranks[a] - ranks[b];
    sortInstancedMesh(mesh, compare);
    const result = sortInstanceAttributes(
      { count, capacity: 5, attributes: attrs },
      compare,
    );
    expect(result.attributes.get("matrix")).toEqual(mesh.instanceMatrix.array);
    expect(result.attributes.get("color")).toEqual(mesh.instanceColor!.array);
    expect(result.attributes.get("id")).toEqual(ids);
    expect(result.order.length).toBe(count);
    mesh.material.dispose();
    geometry.dispose();
  },
);
it("rejects capacities smaller than the draw or incompatible with the streams", () => {
  const attributes = new Map([["id", new Uint16Array(5)]]);
  for (const capacity of [1, 3, NaN, 2.5])
    expect(() =>
      sortInstanceAttributes({ count: 2, capacity, attributes }, () => 0),
    ).toThrow(RangeError);
});
