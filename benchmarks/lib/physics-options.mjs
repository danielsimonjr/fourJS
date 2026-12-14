/** One contract for direct scripts, suite selection and artifact names. */
export function physicsOptions(argument = undefined, env = process.env) {
  const solver = argument ?? env.PHYSICS_SOLVER ?? "rapier";
  if (!["rapier", "physjs", "box2d"].includes(solver))
    throw new Error("Expected PHYSICS_SOLVER=rapier, physjs or box2d");
  const tokens = (env.PHYSICS_BODY_COUNTS ?? "500,1000,2500,5000").split(",");
  const counts = tokens.map(Number);
  if (
    tokens.some((s) => !/^[1-9]\d*$/.test(s)) ||
    counts.some((n) => !Number.isSafeInteger(n)) ||
    new Set(counts).size !== counts.length
  )
    throw new Error(
      "PHYSICS_BODY_COUNTS must contain distinct positive integers",
    );
  return {
    solver,
    counts,
    dimension: solver === "box2d" ? "2d" : "3d",
    record: solver === "rapier" ? "physics-step" : "physics-step-" + solver,
  };
}
