# The engineering dashboard

§119 positions fourJS for engineering: mechanisms with motors, sensors,
controllers, and live instrumentation. This guide composes the shipped pieces
into that shape — a motorized joint under PID control, limit switches, and a
dashboard the outside world can read. `examples/mechanism` is the running
model; this guide adds the control loop.

## The parts and where they come from

| dashboard part   | engine feature                                                   |
| ---------------- | ---------------------------------------------------------------- |
| actuator         | §28 joint motors (`HingeJoint.setMotor`, rad/s)                  |
| controller       | `PIDController` (`fourJS/motion`), run per fixed step            |
| smooth setpoints | `SpringDamper` (`fourJS/motion`) — exact, unconditionally stable |
| limit switches   | position sampling per frame (see `examples/mechanism` for why)   |
| live readouts    | body/joint state mirrored onto DOM `data-*` attributes           |
| pause / replay   | §34 recording — see [the digital twin](digital-twin.md)          |

## PID speed and position control

`PIDController` is a scalar controller with conditional-integration
anti-windup and derivative-on-measurement by default (kick-free). Gains:
`kp`, `ki` (per second), `kd` (seconds); output clamped by `outputLimits`.
The canonical actuation cascade on a motorized hinge: **PID output becomes
the motor's `targetVelocity`; `maxTorque` stays fixed as the effort bound.**

```ts
import { PIDController } from "fourJS/motion";
import { HingeJoint } from "fourJS/physics";
import { Quaternion } from "fourJS/math";

// A crank position controller: drive the crank to a commanded ANGLE by
// commanding a shaft SPEED. Radians and seconds, as everywhere (§7a).
const pid = new PIDController({
  kp: 8,
  ki: 2, // per second
  kd: 0.4, // seconds; acts on the measurement, so no setpoint kick
  outputLimits: [-6, 6], // commanded speed bound, rad/s
});

let targetAngle = Math.PI / 2;

/** Signed rotation about +Z — every 2D rotation has this form (§21). */
function angleAboutZ(q: Quaternion): number {
  return 2 * Math.atan2(q.z, q.w);
}

app.on("fixedUpdate", (time) => {
  const measured = angleAboutZ(crank.node.transform.rotation);
  const speed = pid.update(targetAngle, measured, time.fixedDeltaTime);
  // §28 live reconfiguration: queued, drained into the solver next step.
  shaftHinge.setMotor({ enabled: true, targetVelocity: speed, maxTorque: 400 });
});
```

Two solver facts to hold while tuning (both measured, recorded in MEMORY and
the API docs):

- On Rapier 0.20.0, `maxTorque` is a force-based **gain**, not a torque
  ceiling — if you modulate it, it becomes part of your loop gain. Hold it
  fixed and command velocity.
- A velocity written after `world.addBody` reaches no solver; author initial
  velocities on the descriptor.

`PIDController.reset()` clears integral and derivative state — call it when
the operator changes mode, or the wound-up integral answers the new setpoint.
For setpoint shaping, run the operator's raw command through a
`SpringDamper` (exact zero-order-hold step, stable at any stiffness) and feed
the smoothed value to the PID.

## Limit switches and interlocks

A real limit switch is application logic over sampled positions — exactly
what an encoder-fed switch is. Sample per frame, latch on the open→closed
edge, and count edges, not frames (`examples/mechanism` implements this in
~20 lines: `sampleSwitches`). Wire interlocks the same way: a latched switch
sets `hinge.enableMotor(false)`, and the mechanism **coasts** — on Rapier a
disabled motor is measured bit-identical to one that never existed, so
release really is release, not braking.

## Publishing the dashboard

The examples' pattern: mirror every number a human (or a test) needs onto
one status element as `data-*` attributes, once per frame — the engine's own
numbers, not pixel inference:

```ts
function syncDashboard(): void {
  const data = status.dataset;
  data["target"] = targetAngle.toFixed(3);
  data["angle"] = angleAboutZ(crank.node.transform.rotation).toFixed(3);
  data["spin"] = crank.body.angularVelocity.z.toFixed(3);
  data["motor"] = motorEnabled ? "on" : "off";
  data["leftHits"] = String(leftHits);
}
```

## Waveforms and gauges

Use `Chart` for equally spaced measurements. Append once per fixed step.
The oldest sample leaves the ring when capacity is reached. A skin can
draw the returned number of x,y pairs as a polyline, using the same
buffer each time. Values outside the display range clip at the edge.
Use `Gauge.angle` to rotate a needle in radians. The default sweep runs
clockwise from π to zero. Both widgets pass pointers through by default.

```ts
import { Chart, Gauge } from "fourJS/ui";

const speed = new Chart({ capacity: 120, width: 320, height: 80 });
const dial = new Gauge({ min: -30, max: 30, width: 80, height: 80 });
const points = new Float32Array(2 * 120);
function recordSpeed(radiansPerSecond: number) {
  speed.append(radiansPerSecond);
  dial.value = radiansPerSecond;
}
function readDisplay() {
  const count = speed.writePoints(points, -30, 30);
  return { count, points, angle: dial.angle };
}
```

Use `resolveUnitSystem` from `fourJS/core` to choose display units.
Keep measured values in engine units and convert for the readout.
[Widget tests](../../packages/ui/tests/dashboard.test.ts) ·
[Unit conversion](units-and-numerical-stability.md)

For physics instrumentation, `fourJS/diagnostics` provides `solverStatistics` and `solverJointStatistics` for body and joint counts and sleep states. Use `collectCentersOfMass(world.adapter, buffer)` and `collectJointAnchors(world, buffer)` for current solver geometry. Set `world.captureAppliedForces = true` before stepping and use `collectAppliedForces(world, buffer)` to draw that step’s submitted linear loads in newtons. [Physics overlay guide](../../packages/diagnostics/README.md#joint-anchors-and-applied-forces)

## Solver limits

Check `reportsJointReactions` before requesting joint loads. The Rapier
bindings do not expose these reactions. A motor command is a setpoint
and cannot stand in for a measured torque.

## Cross-references

- §28 (motors, limits), §119 (the demonstration this builds toward), §84
  (diagnostics), §73–§75 (UI).
- `examples/mechanism` — motor, switches, live retuning;
  `examples/ui-demo` — the widget/skin seam for control panels.
