import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import HavokPhysics from "@babylonjs/havok";
import * as B from "@babylonjs/core";
import { math, physicsRapier, motion } from "fourJS";
import { fixture } from "./babylon-scene.mjs";

test("Physics V2 segment queries and swept waypoint clearance", async (t) => {
  const wasmBinary = readFileSync(
    new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
  );
  const plugin = new B.HavokPlugin(true, await HavokPhysics({ wasmBinary }));
  plugin.setMaxQueryCollectorHits(8);
  const engine = new B.NullEngine();
  t.after(() => engine.dispose());
  const scene = new B.Scene(engine);
  scene.useRightHandedSystem = true;
  scene.enablePhysics(B.Vector3.Zero(), plugin);
  const physics = scene.getPhysicsEngine();
  const adapter = new physicsRapier.Rapier3dAdapter();
  await adapter.initialize({ dimension: "3d", gravity: new math.Vector3() });
  t.after(() => adapter.dispose());
  const [x, y, z] = fixture.parent.translation;
  const [w, h, d] = fixture.parent.scale;
  const dt = 1 / 60;
  for (const [offset, angle, group, sensor] of [
    [0, Math.PI / 6, 1, false],
    [2, 0, 2, true],
    [-2, 0, 4, false],
  ]) {
    const node = new B.TransformNode(String(group), scene);
    node.position.set(x, y + offset, z);
    node.rotationQuaternion = B.Quaternion.RotationAxis(B.Axis.Z, angle);
    const box = new B.PhysicsAggregate(
      node,
      B.PhysicsShapeType.BOX,
      { mass: 0, extents: new B.Vector3(w, h, d) },
      scene,
    );
    box.shape.filterMembershipMask = group;
    box.shape.isTrigger = sensor;
    const body = adapter.createBody({
      type: "static",
      position: new math.Vector3(x, y + offset, z),
      rotation: new math.Quaternion().setFromAxisAngle(
        new math.Vector3(0, 0, 1),
        angle,
      ),
    });
    adapter.createCollider({
      body,
      shape: {
        type: "box",
        halfExtents: new math.Vector3(w / 2, h / 2, d / 2),
      },
      collisionGroups: group,
      sensor,
    });
  }
  const sphere = new B.PhysicsShapeSphere(B.Vector3.Zero(), 0.1, scene);
  const start = new B.Vector3(x, y + 4, z),
    end = new B.Vector3(x, y - 4, z);
  const origin = new math.Vector3(x, y + 4, z),
    direction = new math.Vector3(0, -1, 0);
  for (let frame = 0; frame < 3; frame++) {
    adapter.step(dt);
    plugin.executeStep(dt, []);
    for (const [mask, sensors, count] of [
      [7, true, 3],
      [7, false, 2],
      [4, false, 1],
      [8, true, 0],
    ]) {
      const refs = physics
        .raycastMulti(start, end, {
          collideWith: mask,
          shouldHitTriggers: sensors,
        })
        .sort((a, b) => a.hitDistance - b.hitDistance);
      const hits = adapter.raycast({
        origin,
        direction,
        maxDistance: 8,
        sorted: true,
        collisionMask: mask,
        includeSensors: sensors,
      });
      assert.equal(refs.length, count);
      assert.equal(hits.length, count);
      for (const [i, hit] of hits.entries()) {
        assert.ok(Math.abs(refs[i].hitDistance - hit.distance) < 1e-4);
        for (const axis of ["x", "y", "z"])
          assert.ok(
            Math.abs(refs[i].hitNormalWorld[axis] - hit.normal[axis]) < 1e-4,
          );
      }
    }
    const result = new B.ShapeCastResult();
    plugin.shapeCast(
      {
        shape: sphere,
        rotation: B.Quaternion.Identity(),
        startPosition: start,
        endPosition: end,
        shouldHitTriggers: false,
      },
      new B.ShapeCastResult(),
      result,
    );
    const [cast] = adapter.shapeCast({
      shape: { type: "sphere", radius: 0.1 },
      position: origin,
      direction,
      maxDistance: 8,
    });
    assert.ok(result.hasHit);
    assert.ok(Math.abs(result.hitFraction * 8 - cast.distance) < 0.002);
    assert.ok(Math.abs(cast.normal.y - Math.cos(Math.PI / 6)) < 0.002);
  }
  const points = [
    [-2, 0],
    [-2, 1],
    [2, 1],
    [2, 0],
  ].map(([dx, dz]) => new math.Vector3(x + dx, y, z + dz));
  const planner = new motion.WaypointGraphPlanner();
  for (const point of points) planner.addNode(point);
  const blocked = (from, to) => {
    const delta = to.clone().sub(from);
    const maxDistance = delta.length();
    return (
      adapter.shapeCast({
        shape: { type: "sphere", radius: 0.1 },
        position: from,
        direction: delta.normalize(),
        maxDistance,
      }).length > 0
    );
  };
  assert.ok(blocked(points[0], points[3]));
  for (let i = 0; i < 3; i++) planner.addEdge(i, i + 1);
  const path = planner.plan({ start: points[0], goal: points[3] });
  assert.equal(path.waypoints.length, 4);
  for (let i = 1; i < path.waypoints.length; i++)
    assert.ok(!blocked(path.waypoints[i - 1], path.waypoints[i]));
  assert.equal(planner.plan({ start: points[3], goal: points[0] }), null);
  planner.dispose();
  sphere.dispose();
  // Cross the upper sensor in isolation at constant speed.
  const ball = new B.TransformNode("probe", scene);
  ball.position.set(x - 2, y + 2, z);
  const aggregate = new B.PhysicsAggregate(
    ball,
    B.PhysicsShapeType.SPHERE,
    { mass: 1, radius: 0.1 },
    scene,
  );
  aggregate.body.setLinearVelocity(new B.Vector3(3, 0, 0));
  const body = adapter.createBody({
    type: "dynamic",
    position: new math.Vector3(x - 2, y + 2, z),
    linearVelocity: new math.Vector3(3, 0, 0),
  });
  adapter.createCollider({ body, shape: { type: "sphere", radius: 0.1 } });
  const actual = [],
    expected = [];
  plugin.onTriggerCollisionObservable.add((event) => expected.push(event.type));
  for (let tick = 0; tick < 90; tick++) {
    plugin.executeStep(dt, [aggregate.body]);
    adapter.step(dt);
    for (const event of adapter.drainEvents())
      if (event.type.startsWith("trigger")) actual.push(event.type);
    const pos = new math.Vector3();
    adapter.getBodyTransform(body, pos, new math.Quaternion());
    assert.ok(Math.abs(pos.x - ball.position.x) < 0.0001);
  }
  assert.deepEqual(expected, ["TRIGGER_ENTERED", "TRIGGER_EXITED"]);
  assert.deepEqual(actual, ["triggerenter", "triggerexit"]);
});
