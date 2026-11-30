import { expect, it } from "vitest";
import {
  buildMeshletLODs,
  BufferGeometry,
  planeGeometry,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { PerspectiveCamera, OrthographicCamera, Group } from "@fourjs/scene";
import { MeshletDraw } from "../src/meshlet-draw.js";
it("submits visible clusters through a native indexed mesh, with independent camera draw state", () => {
  const data = buildMeshletLODs(
    new BufferGeometry({
      positions: new Float32Array([
        -1, -1, 0, 1, -1, 0, 0, 1, 0, 100, 0, 0, 101, 0, 0, 100, 1, 0,
      ]),
    }),
    { maxTriangles: 1 },
  );
  const material = new UnlitMaterial(),
    draw = new MeshletDraw(data, material),
    other = new MeshletDraw(data, material);
  const parent = new Group();
  parent.transform.position.set(0, 0, -8);
  parent.add(draw.mesh);
  const camera = new PerspectiveCamera();
  expect(draw.level).toBe(-1);
  draw.update(camera, 256, { cullBackfaces: true });
  expect(draw.visibleCount).toBe(1);
  expect(draw.mesh.geometry.drawCount).toBe(3);
  const indices = draw.mesh.geometry.indices;
  draw.update(camera, 256, { cullBackfaces: true });
  expect(draw.mesh.geometry.indices).toBe(indices);
  expect(other.mesh.geometry.drawCount).toBe(6);
  draw.mesh.transform.rotation.setFromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI);
  draw.update(camera, 256, { cullBackfaces: true });
  expect(draw.visibleCount).toBe(0);
  draw.mesh.transform.scale.set(-1, 1, 1);
  draw.update(camera, 256, { cullBackfaces: true });
  expect(draw.visibleCount).toBe(1);
  draw.mesh.transform.scale.set(0, 1, 1);
  draw.update(camera, 256);
  expect(draw.visibleCount).toBe(2);
  for (const height of [0, Infinity])
    expect(() => draw.update(camera, height)).toThrow();
  expect(() => draw.update(camera, 256, { maxPixelError: -1 })).toThrow();
  draw.dispose();
  expect(() => draw.update(camera, 256)).toThrow();
  expect(data.geometry.disposed).toBe(false);
});
it("changes the submitted index stream with projected geometric error in perspective and orthographic views", () => {
  const data = buildMeshletLODs(planeGeometry(), { ratios: [1, 0.5] });
  // An isolated quad protects its boundary; supply an explicit authored coarse level.
  const base = data.levels[0];
  const pair = { ...data, levels: [base, { ...base, error: 0.1 }] };
  const draw = new MeshletDraw(pair, new UnlitMaterial()),
    camera = new PerspectiveCamera();
  draw.mesh.transform.position.set(0, 0, -2);
  draw.update(camera, 512);
  expect(draw.level).toBe(0);
  draw.mesh.transform.position.set(0, 0, -200);
  draw.update(camera, 512);
  expect(draw.level).toBe(1);
  const ortho = new OrthographicCamera({
    top: 1,
    bottom: -1,
    left: -1,
    right: 1,
    far: 1000,
  });
  draw.update(ortho, 512);
  expect(draw.level).toBe(0);
  draw.update(ortho, 512, { maxPixelError: 30, depthRange: "zero-to-one" });
  expect(draw.level).toBe(1);
});
