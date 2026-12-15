import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("../src/world.ts", import.meta.url),
  "utf8",
);
// Limit checks to the public PhysicsWorldInit.solver documentation.
const field = source.indexOf("solver?: SolverSelection;");
const docs = source.slice(source.lastIndexOf("/**", field), field);

describe("PhysicsWorldInit.solver documentation", () => {
  it.each([
    ["rapier", "registerRapierSolver"],
    ["box2d", "registerBox2dSolver"],
    ["physjs", "registerPhysJSSolver"],
  ])("shows the public registration for %s", (name, register) => {
    expect(docs).toContain(`fourJS/physics-${name}`);
    expect(docs).toContain(`${register}()`);
  });

  it("distinguishes the soft-body system from solver registrations", () => {
    expect(docs).toContain("SoftBodySystem");
    expect(docs).toContain("fourJS/physics-soft");
    expect(docs).toContain("docs/COMPATIBILITY.md");
    expect(docs).not.toMatch(
      /reserved\s+stubs|only .*ships an implementation/i,
    );
  });

  it("explains the cost of loading unused solvers and awaits initialization", () => {
    expect(docs).toContain("WebAssembly");
    expect(docs).toContain("await world.initialize()");
  });
});
