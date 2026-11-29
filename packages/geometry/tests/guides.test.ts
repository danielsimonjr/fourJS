import {
  Matrix4,
  Vector4,
  WebGPUCoordinateSystem,
  WebGLCoordinateSystem,
} from "@fourjs/math";
import { CameraFrustumGeometry } from "../src/camera-frustum.js";
import { describe, expect, it } from "vitest";
import { axesGeometry, gridGeometry, polarGridGeometry } from "../src/index.js";

describe("native line guides", () => {
  it("gives each positive axis its own opaque color", () => {
    const axes = axesGeometry();
    expect(axes.mode).toBe("lines");
    expect([...axes.positions]).toEqual([
      0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1,
    ]);
    expect([...axes.colors!]).toEqual([
      1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1,
    ]);
  });

  it("spans the Cartesian grid and distinguishes both central lines", () => {
    const grid = gridGeometry({
      size: 4,
      divisions: 2,
      color: [1, 0, 0],
      centerColor: [0, 1, 0],
    });
    expect(grid.vertexCount).toBe(12);
    expect([...grid.positions.slice(12, 24)]).toEqual([
      -2, 0, 0, 2, 0, 0, 0, 0, -2, 0, 0, 2,
    ]);
    expect([...grid.colors!.slice(16, 24)]).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
    expect(gridGeometry().vertexCount).toBe(44);
  });

  it("closes every polar ring, supports a spoke-free grid and scales the radii", () => {
    const grid = polarGridGeometry({
      radius: 3,
      rings: 2,
      segments: 4,
      spokes: 0,
    });
    expect(grid.vertexCount).toBe(16);
    expect([...grid.positions.slice(0, 3)]).toEqual([1.5, 0, 0]);
    expect([...grid.positions.slice(21, 24)]).toEqual([1.5, 0, 0]);
    expect([...grid.positions.slice(-3)]).toEqual([3, 0, 0]);
    const full = polarGridGeometry({
      color: [1, 0, 0],
      alternateColor: [0, 1, 0],
    });
    expect(full.vertexCount).toBe(2 * (16 + 8 * 64));
    expect([...full.colors!.slice(8, 12)]).toEqual([0, 1, 0, 1]);
  });

  it("rejects invalid extents and subdivisions", () => {
    expect(() => axesGeometry(0)).toThrow(RangeError);
    expect(() => gridGeometry({ divisions: 1.5 })).toThrow(RangeError);
    expect(() => polarGridGeometry({ segments: 2 })).toThrow(RangeError);
  });
});

describe("camera frustum guide", () => {
  it("projects every corner back to the correct asymmetric clip volume on both backends", () => {
    for (const depthRange of ["zero-to-one", "negative-one-to-one"] as const) {
      const projection = new Matrix4().makePerspective(
        -0.7,
        1.1,
        0.6,
        -0.5,
        0.3,
        15,
        depthRange === "zero-to-one"
          ? WebGPUCoordinateSystem
          : WebGLCoordinateSystem,
      );
      const guide = new CameraFrustumGeometry(projection.clone().invert(), {
        depthRange,
      });
      expect(guide.mode).toBe("lines");
      expect(guide.indices?.length).toBe(30);
      for (let i = 0; i < 8; i++) {
        const p = guide.positions,
          clip = new Vector4(
            p[i * 3],
            p[i * 3 + 1],
            p[i * 3 + 2],
            1,
          ).applyMatrix4(projection);
        expect(Math.abs(clip.x / clip.w)).toBeCloseTo(1, 5);
        expect(Math.abs(clip.y / clip.w)).toBeCloseTo(1, 5);
        expect(clip.z / clip.w).toBeCloseTo(
          i >= 4 ? 1 : depthRange === "zero-to-one" ? 0 : -1,
          5,
        );
      }
      guide.dispose();
    }
  });
  it("refreshes orthographic and infinite perspective guides transactionally", () => {
    const ortho = new Matrix4().setOrthographic(-1, 3, -2, 2, 1, 10).invert();
    const guide = new CameraFrustumGeometry(ortho);
    const indices = guide.indices,
      version = guide.version;
    guide.updateProjection(ortho, { farDistance: 5 });
    expect(guide.positions[14]).toBe(-5);
    expect(guide.positions[0]).toBe(guide.positions[12]);
    expect(guide.indices).toBe(indices);
    expect(guide.version).toBeGreaterThan(version);
    const infinite = new Matrix4()
      .setPerspective(Math.PI / 2, 1, 1, Infinity)
      .invert();
    const original = guide.positions;
    expect(() => guide.updateProjection(infinite)).toThrow(RangeError);
    expect(guide.positions).toBe(original);
    guide.updateProjection(infinite, { farDistance: 20 });
    expect(guide.positions[12]).toBeCloseTo(-20);
    expect(guide.positions[14]).toBe(-20);
    for (const farDistance of [-1, 0.1, Infinity])
      expect(() => guide.updateProjection(ortho, { farDistance })).toThrow();
    const invalid = new Matrix4();
    invalid.elements[0] = Infinity;
    expect(() => guide.updateProjection(invalid)).toThrow();
    guide.dispose();
  });
});
