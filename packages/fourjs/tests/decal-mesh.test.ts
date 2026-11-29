import { BufferGeometry, decalGeometry } from "@fourjs/geometry";
import { pick } from "@fourjs/input";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  Group,
  OrthographicCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { expect, it } from "vitest";

it("projects onto a parented mesh and picks the world-space decal at its resolved surface", () => {
  const parent = new Group();
  parent.transform.position.set(0.75, -0.25, -6);
  parent.transform.scale.set(2, 1.5, 0.6);
  const material = new UnlitMaterial();
  const mesh = new Mesh(
    new BufferGeometry({
      positions: new Float32Array([-2, -2, 0, 2, -2, 0, 0, 2, 0]),
    }),
    material,
  );
  mesh.transform.position.set(0.25, 0.5, 1);
  parent.add(mesh);
  const geometry = decalGeometry(mesh.geometry, {
    worldMatrix: resolveWorldTransform(mesh),
    position: { x: 1.25, y: 0.5, z: -5.4 },
    size: { x: 1, y: 0.5, z: 0.3 },
  });
  const decal = new Mesh(geometry, material),
    bounds = geometry.computeBounds();
  const camera = new OrthographicCamera({
    left: -4,
    right: 4,
    top: 4,
    bottom: -4,
    near: 1,
    far: 20,
  });
  const candidate = {
    node: decal,
    boundsMin: bounds.min,
    boundsMax: bounds.max,
    triangles: { positions: geometry.positions },
  };
  const hits = pick(camera, 1.25 / 4, 0.5 / 4, [candidate]);
  expect(hits).toHaveLength(1);
  expect(hits[0].point.z).toBeCloseTo(-5.4);
  expect(hits[0].distance).toBeCloseTo(4.4);
  expect(pick(camera, 2 / 4, 0.5 / 4, [candidate])).toHaveLength(0);
});
