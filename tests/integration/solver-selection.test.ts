import { SolverRegistry, type SolverRejectionReport } from "@fourjs/physics";
import { Box2dAdapter, registerBox2dSolver } from "@fourjs/physics-box2d";
import {
  PhysJSAdapter2D,
  PhysJSAdapter3D,
  registerPhysJSSolver,
} from "@fourjs/physics-physjs";
import { expect, it } from "vitest";

it("keeps Box2D first for 2D and selects PhysJS for 3D in the same registry", () => {
  const registry = new SolverRegistry();
  registerBox2dSolver(registry);
  registerPhysJSSolver(registry);
  registerBox2dSolver(registry);
  expect(registry.solvers).toEqual(["box2d", "physjs"]);

  const skipped: SolverRejectionReport[] = [];
  const planar = registry.resolve("auto", {
    dimension: "2d",
    onReject: (r) => skipped.push(r),
  });
  const spatial = registry.resolve("auto", {
    dimension: "3d",
    onReject: (r) => skipped.push(r),
  });
  const named = registry.resolve("physjs", { dimension: "2d" });
  try {
    expect(planar).toBeInstanceOf(Box2dAdapter);
    expect(spatial).toBeInstanceOf(PhysJSAdapter3D);
    expect(named).toBeInstanceOf(PhysJSAdapter2D);
    expect(skipped).toEqual([{ name: "box2d", reason: "unsupported" }]);
    expect(() => registry.resolve("box2d", { dimension: "3d" })).toThrow();
  } finally {
    planar.dispose();
    spatial.dispose();
    named.dispose();
  }
});
