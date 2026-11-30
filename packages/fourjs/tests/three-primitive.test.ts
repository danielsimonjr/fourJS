import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { parseObjectGeometry } from "../src/three-primitive.js";
import { resolveWorldTransform } from "@fourjs/scene";

const examples = [
  new THREE.BoxGeometry(4, 2, 3, 2, 3, 4),
  new THREE.PlaneGeometry(3, 5, 4, 3),
  new THREE.CircleGeometry(2, 9, 0.2, 3),
  new THREE.SphereGeometry(2, 10, 6, 0.2, 4, 0.1, 1.9),
  new THREE.SphereGeometry(),
  new THREE.RingGeometry(0.2, 2, 7, 3, 0.2, 3),
  new THREE.CylinderGeometry(0.3, 1, 2, 7, 2, false, 0.2, 4),
  new THREE.CylinderGeometry(1, 0, 2, 7, 2, true),
  new THREE.ConeGeometry(1, 2, 7, 2),
  new THREE.TorusGeometry(2, 0.6, 5, 9, 3, 0.3, 4),
  new THREE.TorusKnotGeometry(2, 0.3, 20, 7, 3, 2),
  new THREE.CapsuleGeometry(1, 2, 3, 7, 2),
  new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, -1),
      new THREE.Vector2(0.6, 0),
      new THREE.Vector2(0.4, 1),
    ],
    9,
    0.4,
    4,
  ),
  new THREE.TetrahedronGeometry(),
  new THREE.OctahedronGeometry(2, 1),
  new THREE.DodecahedronGeometry(),
  new THREE.IcosahedronGeometry(2, 1),
  new THREE.PolyhedronGeometry([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 1, 2], 1, 1),
];
it.each(examples)(
  "imports $type from a transformed ObjectLoader scene",
  (geometry) => {
    const material = new THREE.MeshBasicMaterial(),
      mesh = new THREE.Mesh(
        geometry,
        Array(6).fill(material) as THREE.MeshBasicMaterial[],
      );
    mesh.position.set(2, 3, 4);
    mesh.rotation.z = 0.6;
    mesh.scale.set(1, 2, -1);
    geometry.name = "part";
    geometry.userData = { part: 3 };
    mesh.updateMatrixWorld(true);
    const json = JSON.parse(JSON.stringify(mesh.toJSON())),
      ref = new THREE.ObjectLoader().parse(json) as THREE.Mesh,
      asset = parseThreeObject(json);
    ref.updateMatrixWorld();
    const world = resolveWorldTransform(asset.root).elements;
    ref.matrixWorld.elements.forEach((value, i) =>
      expect(world[i]).toBeCloseTo(value, 6),
    );
    const native = asset.geometries.get(geometry.uuid)!;
    expect(native.name).toBe("part");
    expect(native.userData).toEqual({ part: 3 });
    expect(native.geometry.groups).toEqual(ref.geometry.groups);
    for (const [name, stream] of [
      ["position", native.geometry.positions],
      ["normal", native.geometry.normals],
      ["uv", native.geometry.uvs],
    ] as const) {
      const attr = ref.geometry.getAttribute(name);
      expect(stream?.length).toBe(attr.array.length);
      const error = Math.max(
        ...Array.from(attr.array, (v, i) => Math.abs(v - stream![i])),
      );
      expect(error, name).toBeLessThan(0.00001);
    }
    const actual = native.geometry.indices,
      expected = ref.geometry.index?.array;
    expect(actual?.length).toBe(expected?.length);
    if (actual && expected)
      for (let i = 0; i < actual.length; i += 3) {
        const tri = Array.from(actual.slice(i, i + 3));
        const first = tri.indexOf(expected[i]);
        expect([
          tri[first],
          tri[(first + 1) % 3],
          tri[(first + 2) % 3],
        ]).toEqual(Array.from(expected.slice(i, i + 3)));
      }
    asset.dispose();
  },
);
it("rejects invalid primitive data and excessive allocations", () => {
  for (const record of [
    { type: "BoxGeometry", width: NaN },
    { type: "SphereGeometry", widthSegments: 1e9 },
    { type: "LatheGeometry", points: [{}] },
    { type: "LatheGeometry", points: [null, 3] },
    { type: "PolyhedronGeometry" },
    { type: "CircleGeometry", userData: [] },
  ])
    expect(() => parseObjectGeometry(record)).toThrow();
});

it("applies omitted constructor defaults and promotes large grid indices", () => {
  for (const geometry of examples) {
    if (geometry.type === "PolyhedronGeometry") continue;
    const native = parseObjectGeometry({ type: geometry.type });
    expect(native.geometry.vertexCount).toBeGreaterThan(0);
    native.geometry.dispose();
  }
  const plane = parseObjectGeometry({
    type: "PlaneGeometry",
    widthSegments: 255,
    heightSegments: 255,
  });
  expect(plane.geometry.indices).toBeInstanceOf(Uint32Array);
  plane.geometry.dispose();
});
