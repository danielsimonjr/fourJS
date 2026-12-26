/**
 * §40 `PhysicsWorldOptions.units` — authored numbers convert into SI for the
 * solver and back out. Omitted units is today's identity path.
 */

import { Vector2, Vector3 } from "@fourjs/math";
import { Group, PoseTarget } from "@fourjs/scene";
import { describe, expect, it } from "vitest";

import { Collider } from "../src/collider.js";
import { DEFAULT_GRAVITY_Y } from "../src/descriptors.js";
import { PhysicsWorld } from "../src/world.js";
import { RigidBody } from "../src/rigid-body.js";
import { DistanceJoint } from "../src/projected-joints.js";
import { FakeSolverAdapter, FakeTuningSolverAdapter } from "./fake-adapter.js";

const CM = { scale: { lengthToMeters: 0.01, massToKilograms: 1 } };

async function ready(overrides: ConstructorParameters<typeof PhysicsWorld>[0]) {
  const adapter = new FakeSolverAdapter();
  const world = new PhysicsWorld({ ...overrides, adapter });
  await world.initialize();
  return { adapter, world };
}

describe("PhysicsWorldOptions.units (§40)", () => {
  it("is identity when omitted — gravity matches the baseline bit-for-bit", async () => {
    const baseline = await ready({ dimension: "2d" });
    const also = await ready({ dimension: "2d" });

    expect(baseline.world.units).toBeUndefined();
    expect(Object.is(baseline.world.gravity.y, DEFAULT_GRAVITY_Y)).toBe(true);
    expect(Object.is(also.world.gravity.y, baseline.world.gravity.y)).toBe(
      true,
    );
    expect(Object.is(baseline.adapter.gravity.y, DEFAULT_GRAVITY_Y)).toBe(true);
    expect(baseline.world.toSiLength(2)).toBe(2);
    expect(baseline.world.fromSiLength(2)).toBe(2);
    expect(baseline.world.toSiMass(3)).toBe(3);

    baseline.world.dispose();
    also.world.dispose();
  });

  it("converts authored centimetre gravity into SI for the solver", async () => {
    const { adapter, world } = await ready({
      dimension: "2d",
      gravity: new Vector2(0, -981),
      units: CM,
    });

    expect(world.units?.scale.lengthToMeters).toBe(0.01);
    expect(world.gravity.y).toBeCloseTo(-9.81, 12);
    expect(adapter.gravity.y).toBeCloseTo(-9.81, 12);
    expect(world.toSiLength(100)).toBeCloseTo(1, 12);
    expect(world.fromSiLength(1)).toBeCloseTo(100, 12);
    expect(world.toSiMass(2)).toBe(2);
    expect(world.fromSiMass(2)).toBe(2);

    world.dispose();
  });

  it("leaves Appendix A's default gravity in SI when only a scale is set", async () => {
    const { world } = await ready({ dimension: "2d", units: CM });
    expect(Object.is(world.gravity.y, DEFAULT_GRAVITY_Y)).toBe(true);
    world.dispose();
  });

  it("converts an authored pose and mass at addBody, and publishes back", async () => {
    const { adapter, world } = await ready({
      dimension: "2d",
      gravity: new Vector2(0, 0),
      units: CM,
    });

    const node = new Group();
    node.transformAuthority = "physics";
    node.transform.position.set(100, 200, 0);
    node.addComponent(new RigidBody({ type: "dynamic", mass: 2 }));
    node.addComponent(new Collider({ shape: { type: "circle", radius: 0.5 } }));
    world.addBody(node);

    // Solver sees metres and kilograms.
    const fake = adapter.body(1);
    expect(fake.position.x).toBeCloseTo(1, 12);
    expect(fake.position.y).toBeCloseTo(2, 12);
    expect(fake.mass).toBeCloseTo(2, 12);

    // Node stays in authored centimetres until the publish pass.
    expect(node.transform.position.x).toBe(100);
    world.step(1 / 60);
    expect(node.transform.position.x).toBeCloseTo(100, 8);

    world.dispose();
  });

  async function mappedBody(angularVelocity = 0) {
    const { adapter, world } = await ready({
      dimension: "3d",
      gravity: new Vector3(),
      units: CM,
      localPlane: {
        origin: new Vector3(100, 200, 300),
        normal: new Vector3(0, 1, 0),
        xAxis: new Vector3(1, 0, 0),
      },
    });
    const node = new Group();
    node.transformAuthority = "physics";
    node.addComponent(
      new RigidBody({
        type: "dynamic",
        mass: 2,
        space: "local-plane",
        angularVelocity,
      }),
    );
    node.addComponent(new Collider({ shape: { type: "sphere", radius: 0.5 } }));
    const body = world.addBody(node);
    return { world, node, body, solver: adapter.body(1) };
  }

  it("maps teleports through the authored plane and scale, retaining an omitted rotation", async () => {
    const { world, node, solver } = await mappedBody();
    const position = new Vector2(50, 100);
    world.teleport(node, position, Math.PI / 2);
    expect(position.x).toBe(50);
    expect(solver.position.equalsApprox(new Vector3(1.5, 2, 2), 1e-12)).toBe(
      true,
    );
    const rotation = solver.rotation.clone();
    world.step(1 / 60);
    expect(
      node.transform.position.equalsApprox(new Vector3(50, 100, 0), 1e-9),
    ).toBe(true);
    expect(node.transform.rotation.z).toBeCloseTo(Math.SQRT1_2, 10);
    world.teleport(node, new Vector3(-100, 200, 0), undefined, false);
    expect(solver.position.equalsApprox(new Vector3(0, 2, 1), 1e-12)).toBe(
      true,
    );
    expect(solver.rotation).toEqual(rotation);
    world.dispose();
  });

  it("maps initial spin to the plane normal without scaling radians", async () => {
    const { world, body, solver } = await mappedBody(2);
    expect(
      solver.angularVelocity.equalsApprox(new Vector3(0, 2, 0), 1e-12),
    ).toBe(true);
    world.step(1 / 60);
    expect(body.angularVelocity.equalsApprox(new Vector3(0, 0, 2), 1e-12)).toBe(
      true,
    );
    world.dispose();
  });

  it.each(["dynamic", "kinematic-velocity"] as const)(
    "maps inherited motion to solver units for %s and back on publish",
    async (type) => {
      const { world, node, body, solver } = await mappedBody();
      world.setBodyControlMode(node, "kinematic-position");
      const target = new PoseTarget();
      target.position.set(50, 100, 0);
      target.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.5);
      world.setBodyControlMode(node, type, {
        inheritVelocityFrom: target,
        fixedDeltaSeconds: 0.5,
      });
      expect(
        solver.linearVelocity.equalsApprox(new Vector3(1, 0, -2), 1e-12),
      ).toBe(true);
      expect(
        solver.angularVelocity.equalsApprox(new Vector3(0, 1, 0), 1e-12),
      ).toBe(true);
      world.step(0.5);
      expect(
        body.linearVelocity.equalsApprox(new Vector3(100, 200, 0), 1e-10),
      ).toBe(true);
      expect(
        body.angularVelocity.equalsApprox(new Vector3(0, 0, 1), 1e-10),
      ).toBe(true);
      world.dispose();
    },
  );

  it("converts authored mass when the mass scale is not 1", async () => {
    const { world } = await ready({
      dimension: "2d",
      units: { scale: { lengthToMeters: 1, massToKilograms: 0.001 } },
    });
    expect(world.toSiMass(2000)).toBeCloseTo(2, 12);
    expect(world.fromSiMass(2)).toBeCloseTo(2000, 12);
    world.dispose();
  });
});

const GRAMS = { scale: { lengthToMeters: 1, massToKilograms: 0.001 } };

function attach(world: PhysicsWorld, mass?: number) {
  const node = new Group();
  node.transformAuthority = "physics";
  const body = new RigidBody({
    type: "dynamic",
    ...(mass === undefined ? {} : { mass }),
  });
  node.addComponent(body);
  node.addComponent(
    new Collider({ shape: { type: "circle", radius: 0.5 }, density: 1 }),
  );
  world.addBody(node);
  return { node, body };
}

it("keeps authored and collider-derived masses in grams while projecting by inverse mass", async () => {
  const adapter = new FakeTuningSolverAdapter();
  const world = new PhysicsWorld({ dimension: "2d", units: GRAMS, adapter });
  await world.initialize();
  try {
    const a = attach(world, 2000),
      b = attach(world);
    expect(adapter.body(1).mass).toBe(2);
    expect(adapter.body(2).mass).toBe(1);
    expect(b.body.mass).toBe(1000);
    expect(b.body.massAuthored).toBe(false);
    a.body.mass = 3000;
    world.addProjectedJoint(
      new DistanceJoint({ bodyA: a.body, bodyB: b.body, length: 4 }),
    );
    world.step(1 / 60);
    expect(adapter.body(1).mass).toBe(3);
    expect(a.node.position.x).toBeCloseTo(-1);
    expect(b.node.position.x).toBeCloseTo(3);
    const extra = new Collider({
      shape: { type: "circle", radius: 1 },
      density: 1,
    });
    const child = new Group();
    b.node.add(child);
    child.addComponent(extra);
    world.addCollider(extra);
    expect(b.body.mass).toBe(2000);
    world.removeCollider(extra);
    expect(b.body.mass).toBe(1000);
  } finally {
    world.dispose();
  }
});

it.each([GRAMS, CM])(
  "checks scale metadata before any solver restore for %j",
  async (units) => {
    const source = await ready({ dimension: "2d", units });
    const target = await ready({
      dimension: "2d",
      units: { scale: { lengthToMeters: 1, massToKilograms: 1 } },
    });
    try {
      attach(source.world, 100);
      attach(target.world, 100);
      const snapshot = source.world.createSnapshot();
      expect(snapshot.configuration?.unitScale).toEqual(units.scale);
      source.world.restoreSnapshot(snapshot);
      const si = target.world.createSnapshot();
      expect(si.configuration).not.toHaveProperty("unitScale");
      expect(() => target.world.restoreSnapshot(snapshot)).toThrow(/unitScale/);
      expect(
        target.adapter.calls.some((c) => c.method === "restoreSnapshot"),
      ).toBe(false);
      expect(() => source.world.restoreSnapshot(si)).toThrow(/unitScale/);
      const legacy = {
        adapterName: si.adapterName,
        adapterVersion: si.adapterVersion,
        data: si.data,
      };
      expect(() => source.world.restoreSnapshot(legacy)).toThrow(/unitScale/);
      target.world.restoreSnapshot(legacy);
    } finally {
      source.world.dispose();
      target.world.dispose();
    }
  },
);
