/**
 * §96 bounds on what one shape record of a scene document may demand: a few
 * bytes of JSON must not buy minutes of tessellation.
 */
import { isFourError } from "@fourjs/core";
import { UnlitMaterial } from "@fourjs/materials";
import type { Material } from "@fourjs/materials";
import type { Shape2D } from "@fourjs/render";
import { describe, expect, it } from "vitest";

import { registerSceneNodeTypes } from "../src/scene-serializers.js";

const material = new UnlitMaterial();
const io = registerSceneNodeTypes({
  materials: { keyOf: () => "m", get: () => material },
});
function build(type: string, data: Record<string, unknown>) {
  return io.read.nodeFactory({
    type,
    data: { material: "m", ...data } as never,
  }) as Shape2D<Material>;
}
function refused(type: string, data: Record<string, unknown>, field: string) {
  try {
    build(type, data);
  } catch (error) {
    expect(isFourError(error)).toBe(true);
    expect(String((error as Error).message)).toContain(field);
    return;
  }
  throw new Error("Expected the shape record to be refused.");
}

describe("scene document shape limits", () => {
  it("refuses side and point counts above the documented maximum", () => {
    refused(
      "render:regular-polygon",
      { sides: 50_000_000, radius: 1, startAngle: 0 },
      "sides",
    );
    refused(
      "render:star",
      { points: 50_000_000, innerRadius: 1, outerRadius: 2, startAngle: 0 },
      "points",
    );
    expect(
      build("render:regular-polygon", { sides: 4096, radius: 1 }).geometry
        .vertexCount,
    ).toBe(4096);
  });

  it("raises a tolerance too fine for the shape's extent", () => {
    const fine = build("render:circle", { radius: 1e30, tolerance: 1e-30 });
    expect(fine.tolerance).toBe(1e24);
    expect(fine.geometry.vertexCount).toBeLessThan(10_000);
    // The class default is as unbounded against a large radius.
    const large = build("render:ellipse", { radiusX: 1e9, radiusY: 1 });
    expect(large.tolerance).toBe(1e3);
    expect(large.geometry.vertexCount).toBeLessThan(10_000);
    const path = build("render:path", {
      tolerance: 1e-12,
      path: {
        fillRule: "nonzero",
        commands: [["M", 0, 0], ["C", 1e9, 1e9, -1e9, 1e9, 0, 0], ["Z"]],
      },
    });
    expect(path.tolerance).toBe(1e3);
  });

  it("keeps an authored tolerance the extent can carry", () => {
    expect(
      build("render:circle", { radius: 2, tolerance: 0.001 }).tolerance,
    ).toBe(0.001);
    expect(build("render:circle", { radius: 2 }).tolerance).toBe(0.01);
  });

  it("refuses a dash period far below the shape's extent", () => {
    refused(
      "render:line",
      {
        start: [0, 0],
        end: [1e12, 0],
        stroke: { width: 1, dash: [1e-6, 1e-6] },
      },
      "dash",
    );
    const dashed = build("render:line", {
      start: [0, 0],
      end: [100, 0],
      stroke: { width: 1, dash: [0.5, 0.5] },
    });
    expect(dashed.geometry.vertexCount).toBe(400);
  });
});

describe("scene document shape refusals", () => {
  it("reports a combination the shape class refuses as the reader's own error", () => {
    // An opaque material cannot carry an antialiasing fringe; the class
    // refuses the pair with a RangeError.
    let error: unknown;
    try {
      build("render:circle", { radius: 1, fringeWidth: 1 });
    } catch (caught) {
      error = caught;
    }
    expect(isFourError(error)).toBe(true);
    expect((error as { code: string }).code).toBe("INVALID_APPLICATION_STATE");
    expect((error as Error).message).toContain("render:circle");
    expect((error as Error).message).toContain("fringe");
    expect((error as Error).cause).toBeInstanceOf(RangeError);
    // The same record without the fringe still builds.
    expect(
      build("render:circle", { radius: 1 }).geometry.vertexCount,
    ).toBeGreaterThan(2);
  });
});
