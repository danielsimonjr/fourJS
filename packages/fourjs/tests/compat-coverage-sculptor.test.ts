import { describe, expect, it, vi } from "vitest";
import { MeshStandardMaterial } from "../src/compat/standard.js";
import { PerspectiveCamera } from "../src/compat/cameras.js";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
} from "../src/compat/geometry.js";
import { Mesh } from "../src/compat/mesh.js";
import { Sculptor } from "../src/compat/addons/misc/Sculptor.js";
import { SculptorMesh } from "../src/compat/addons/misc/SculptorMesh.js";
import {
  decimationPass,
  getFrontVertices,
  subdivisionPass,
  toolSmooth,
} from "../src/compat/addons/misc/SculptorTools.js";
import {
  getMemory,
  intersectionRayTriangle,
  removeElement,
  replaceElement,
} from "../src/compat/addons/misc/SculptorUtils.js";

const fromArrays = (positions: number[], indices: number[]) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setIndex(indices);
  return new SculptorMesh().initFromGeometry(geometry);
};

describe("Sculptor mesh edges", () => {
  it("keeps a zero normal on a flat sliver and survives a zero ray", () => {
    const mesh = fromArrays([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 1, 2]);
    expect([...mesh.getNormals()].every((n) => n === 0)).toBe(true);
    expect(mesh.intersectRay([0, 0, 1], [0, 0, 0])).toBeNull();
  });

  it("does not move a vertex that has no neighbours", () => {
    const mesh = fromArrays([0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5], [0, 1, 2]);
    const lone = [...mesh.getVertices()].indexOf(5) / 3;
    const before = [...mesh.getVertices()];
    toolSmooth(mesh, [Math.floor(lone)], [5, 5, 5], 1, 1);
    expect([...mesh.getVertices()]).toEqual(before);
  });

  it("selects every vertex in range without an eye normal", () => {
    const mesh = new SculptorMesh().initFromGeometry(new BoxGeometry(1, 1, 1));
    const faces = Array.from({ length: mesh.getNbFaces() }, (_, i) => i);
    const all = getFrontVertices(mesh, faces, [0, 0, 0], 2);
    expect(all).toHaveLength(mesh.getNbVertices());
  });

  it("drops vertices that face away from the eye", () => {
    const mesh = new SculptorMesh().initFromGeometry(new BoxGeometry(1, 1, 1));
    const faces = Array.from({ length: mesh.getNbFaces() }, (_, i) => i);
    const front = getFrontVertices(mesh, faces, [0, 0, 0], 2, [0, 0, 1]);
    const depths = front.map((v) => mesh.getVertices()[v * 3 + 2]);
    expect(front.length).toBeGreaterThan(0);
    expect(depths.every((z) => z === 0.5)).toBe(true);
  });

  it("keeps the topology when no edge qualifies", () => {
    const mesh = new SculptorMesh().initFromGeometry(new BoxGeometry(1, 1, 1));
    const version = mesh.getTopologyVersion();
    subdivisionPass(mesh, [0, 0, 0], 2, 100);
    decimationPass(mesh, [0, 0, 0], 2, 1e-9);
    expect(mesh.getTopologyVersion()).toBe(version);
  });
});

describe("Sculptor utilities", () => {
  it("grows the scratch buffer", () => {
    expect(getMemory(20_000).byteLength).toBeGreaterThanOrEqual(20_000);
    expect(getMemory(8).byteLength).toBeGreaterThanOrEqual(20_000);
  });

  it("ignores a missing element", () => {
    expect(removeElement([1, 2], 3)).toEqual([1, 2]);
    expect(replaceElement([1, 2], 3, 4)).toEqual([1, 2]);
  });

  it("returns null for a ray that misses", () => {
    expect(
      intersectionRayTriangle(
        [5, 5, 1],
        [0, 0, -1],
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ),
    ).toBeNull();
  });
});

describe("Sculptor ray hits", () => {
  it("returns the distance to a hit", () => {
    expect(
      intersectionRayTriangle(
        [0.2, 0.2, 2],
        [0, 0, -1],
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ),
    ).toBeCloseTo(2);
  });
});

describe("Sculptor pointer surface", () => {
  it("connects the surface that a pick names", () => {
    const surface = () =>
      Object.assign(new EventTarget(), {
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          width: 10,
          height: 10,
        }),
        setPointerCapture: vi.fn(),
        releasePointerCapture: vi.fn(),
      });
    const sculptor = new Sculptor(
      new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()),
      new PerspectiveCamera(),
    );
    const other = surface();
    const connect = vi.spyOn(sculptor, "connect");
    sculptor.pickFromPointer(5, 5, other);
    expect(connect).toHaveBeenCalledWith(other);
    sculptor.dispose();
  });
});
