# @fourjs/motion

Motion system — time, the fixed-step loop, kinematics, and controllers. Part of [fourJS](../../README.md).

Implements §9–§13, §38–§39, and the §111 advanced-motion tier (§99, Parts II & VI) of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped across Phases 1, 2, and 8. All times are seconds.

## What's here

- **Time (§9)** — `TimeState` / `Clock` (the same type; §9's public name is `Clock`, PH-22l) / `createTimeState` / `copyTimeState` distinguishing real, render, simulation, scaled, and unscaled time.
- **Scheduler (§10)** — the fixed-delta accumulator (`Scheduler`, `DEFAULT_FIXED_DELTA_TIME`, `DEFAULT_MAXIMUM_SUB_STEPS`, dropped-time surfacing, `interpolationAlpha`).
- **System registry (§39)** — `SystemRegistry`, `SimulationSystem`, and the `PRIORITY_*` step-order constants; nothing edits the scheduler directly.
- **Integrators (§38)** — `explicitEuler`, `semiImplicitEuler`, `rk2`, `rk4`, `velocityVerlet` (`INTEGRATORS`).
- **Kinematics** — `MotionComponent` / `MotionSystem` (velocity/acceleration) and `KinematicController` / `KinematicSystem` (per-channel move/rotate/path-follow commands under §42 transform authority).
- **Trajectories (§13)** — linear, parabolic, ballistic, circular, elliptical, quadratic and cubic Bézier, open or closed Catmull-Rom, damped spring, and parametric. `CubicBezierTrajectory.fromQuadratic` elevates quadratic control points exactly. `ArcLengthPath` joins trajectories and samples position or tangent by distance.
- **Controllers and steering (§111)** — `PIDController` (conditional-integration anti-windup), `SpringDamper` (exact ZOH matrix-exponential step, unconditionally stable), the Reynolds steering set (`seek`, `flee`, `pursue`, `evade`, `arrive`, `wander`, `wanderSpherical`) plus flocking (`separation`, `cohesion`, `alignment`) via `SteeringAgent`.
- **Camera rigs (§44)** — `OrbitRig`, `FollowRig` (follow target and spring arm), `CameraShake` (interpolated value-noise, trauma/impulse), `LookAtConstraint` + `ConstraintSystem` at §39 step 7 under §42's `"constraint"` authority; `CharacterController` / `FirstPersonLook` under `"kinematic"`.
- **Prediction and IK** — `predictLinear` / `predictBallistic`, intercept solving, analytic two-bone IK (`solveTwoBoneIK`; positions, not joint angles), and iterative `solveCCD` / `solveFABRIK` (per-joint hinge/ball limits, caller-owned chain, tolerance / `maxIterations` contract).

## Staged / not yet implemented

- Fly (two lines of application code over the shipped orbit/dolly surface), stereo/XR.
- Path-planning adapters (RFC) and robotic joint-command mapping (the PID → joint-motor cascade is demonstrated in tests instead). `SpatialHash` ships for radius neighbour queries (WP-8.2). Camera shake, spherical wander, and CCD/FABRIK shipped.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/motion`; publishes as `@danielsimonjr/fourjs-motion`.

`computePathFrames(path, segments, closed)` returns unit tangents, normals and
binormals at equal distances along a native path. Use these bases to orient
objects along a rail or sweep a cross-section. Pass `true` for a smooth closed
loop to distribute twist across the seam.

`NurbsTrajectory` samples weighted spatial B-splines over a nonuniform knot
vector. Supply the degree, control points (XYZ and optional W), knots, and
duration in seconds. It supplies analytic velocity and acceleration and works
with `ArcLengthPath` for distance-based traversal. At an internal knot it
uses the span to the right. Extrapolation continues the rational end span.

Use `new NurbsLattice([uAxis, vAxis], points)` for a rational surface or add a
third axis for a volume. Each axis has a degree and a knot vector. Store the
control points with the last axis varying fastest, then call
`getPoint([u, v], out)` or `getPoint([u, v, w], out)` with normalized coordinates.

`classicTrajectory(name, { duration, scale })` creates a path for the existing motion samplers and followers. Presets include the helix, heart, Viviani curve, granny knot, trefoil, cinquefoil, polynomial knots and decorated torus knots.

`cardinalSplineTrajectory({ points, duration, mode, tension, closed })` gives each waypoint interval equal time. Its uniform mode accepts cardinal tension, and its centripetal and chordal modes use neighboring distances to calculate tangents. Positions and their first two time derivatives are available through the native trajectory interface. The Object JSON tube and extrusion readers use this construction for r187 Catmull–Rom paths.

An `ArcLengthPath` can grow through `add(trajectory)` and close with a straight return through `closePath()`. Use `getCurveLengths()` for cumulative distances at section boundaries. `locateDistance(distance)` returns the section index and time in seconds, so authored position, velocity and acceleration can be evaluated at the same distance.
