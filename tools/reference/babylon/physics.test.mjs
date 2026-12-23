import { test } from "node:test";
import assert from "node:assert/strict";
import { math, physicsRapier, motion } from "fourJS";
import { recorded } from "../recorded.mjs";
import { fixture } from "./scene.mjs";

// Babylon.js 9.40.0 Physics V2 with @babylonjs/havok 1.3.14.
const reference = recorded(import.meta.url);

test("Physics V2 segment queries and swept waypoint clearance", async (t) => {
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
  const origin = new math.Vector3(x, y + 4, z),
    direction = new math.Vector3(0, -1, 0);
  for (let frame = 0; frame < 3; frame++) {
    adapter.step(dt);
    for (const [mask, sensors, count] of [
      [7, true, 3],
      [7, false, 2],
      [4, false, 1],
      [8, true, 0],
    ]) {
      const refs = reference(`ray hits mask=${mask} sensors=${sensors}`);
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
        assert.ok(Math.abs(refs[i].distance - hit.distance) < 1e-4);
        for (const [k, value] of hit.normal.toArray().entries())
          assert.ok(Math.abs(refs[i].normal[k] - value) < 1e-4);
      }
    }
    const [cast] = adapter.shapeCast({
      shape: { type: "sphere", radius: 0.1 },
      position: origin,
      direction,
      maxDistance: 8,
    });
    assert.ok(
      Math.abs(reference("sphere cast fraction") * 8 - cast.distance) < 0.002,
    );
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
  // Cross the upper sensor in isolation at constant speed.
  const body = adapter.createBody({
    type: "dynamic",
    position: new math.Vector3(x - 2, y + 2, z),
    linearVelocity: new math.Vector3(3, 0, 0),
  });
  adapter.createCollider({ body, shape: { type: "sphere", radius: 0.1 } });
  const actual = [];
  const xs = reference("ball x");
  assert.equal(xs.length, 90);
  for (let tick = 0; tick < 90; tick++) {
    adapter.step(dt);
    for (const event of adapter.drainEvents())
      if (event.type.startsWith("trigger")) actual.push(event.type);
    const pos = new math.Vector3();
    adapter.getBodyTransform(body, pos, new math.Quaternion());
    assert.ok(Math.abs(pos.x - xs[tick]) < 0.0001);
  }
  // The Havok observable reports TRIGGER_ENTERED, then TRIGGER_EXITED.
  assert.deepEqual(actual, ["triggerenter", "triggerexit"]);
});
