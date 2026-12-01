import {
  collectAppliedForces,
  collectJointAnchors,
  DebugDrawBuffer,
  debugDrawStreams,
} from "@fourjs/diagnostics";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  Collider,
  HingeJoint,
  PhysicsWorld,
  RigidBody,
  type PhysicsWorldAdapter,
} from "@fourjs/physics";
import { Box2dAdapter } from "@fourjs/physics-box2d";
import { PhysJSAdapter2D, PhysJSAdapter3D } from "@fourjs/physics-physjs";
import { Rapier2dAdapter, Rapier3dAdapter } from "@fourjs/physics-rapier";
import { Group } from "@fourjs/scene";
import { expect, it, vi } from "vitest";

const adapters: readonly [string, "2d" | "3d", () => PhysicsWorldAdapter][] = [
  ["Rapier 2D", "2d", () => new Rapier2dAdapter()],
  ["Rapier 3D", "3d", () => new Rapier3dAdapter()],
  ["Box2D", "2d", () => new Box2dAdapter()],
  ["PhysJS 2D", "2d", () => new PhysJSAdapter2D()],
  ["PhysJS 3D", "3d", () => new PhysJSAdapter3D()],
];

function addBody(
  world: PhysicsWorld,
  dimension: "2d" | "3d",
  x: number,
  type: "static" | "dynamic",
) {
  const node = new Group();
  node.transform.position.set(x, 0, 0);
  const body = new RigidBody({ type });
  node.addComponent(body);
  node.addComponent(
    new Collider({
      shape: { type: dimension === "2d" ? "circle" : "sphere", radius: 0.5 },
    }),
  );
  world.addBody(node);
  return { node, body };
}
function vectors(values: Float32Array): number[][] {
  const rows: number[][] = [];
  for (let i = 0; i < values.length; i += 3)
    rows.push(
      [...values.slice(i, i + 3)].map(
        (v) => Math.round(v * 10000) / 10000 || 0,
      ),
    );
  return rows;
}
it.each(adapters)(
  "%s generates joint and force line streams from the live world",
  async (_name, dimension, adapter) => {
    const world = new PhysicsWorld({
      adapter: adapter(),
      dimension,
      gravity: new Vector3(),
    });
    await world.initialize();
    try {
      const buffer = new DebugDrawBuffer();
      const a = addBody(world, dimension, 1, "static"),
        b = addBody(world, dimension, 5, "dynamic");
      const joint = new HingeJoint({
        bodyA: a.body,
        bodyB: b.body,
        anchorA: new Vector3(2, 0, 0),
        anchorB: new Vector3(5, 2, 0),
        axis: new Vector3(0, 0, 1),
      });
      world.addJoint(joint);
      const z = dimension === "2d" ? 0 : 3;
      world.teleport(
        a.node,
        new Vector3(1, 1, 0),
        new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2),
      );
      world.teleport(
        b.node,
        new Vector3(6, 0, z),
        new Quaternion().setFromAxisAngle(
          dimension === "2d" ? new Vector3(0, 0, -1) : new Vector3(1, 0, 0),
          Math.PI / 2,
        ),
      );
      expect(collectJointAnchors(world, buffer)).toBe(9);
      const expectedB = dimension === "2d" ? [8, 0, 0] : [6, 0, 5];
      expect(vectors(debugDrawStreams(buffer).positions).slice(-6)).toEqual([
        [1, 2, 0],
        expectedB,
        [1, 1, 0],
        [1, 2, 0],
        [6, 0, z],
        expectedB,
      ]);
      joint.setAnchors(undefined, undefined);
      buffer.clear();
      expect(collectJointAnchors(world, buffer)).toBe(9);
      world.step(1 / 60);
      const frames: number[][] = [];
      world.forEachJointAnchor((oa, pa, ob, pb) => {
        frames.push(
          [oa.x - pa.x, oa.y - pa.y, oa.z - pa.z],
          [ob.x - pb.x, ob.y - pb.y, ob.z - pb.z],
        );
      });
      expect(frames).toEqual([
        [0, 0, 0],
        [0, 0, 0],
      ]);
      world.removeJoint(joint);
      buffer.clear();
      expect(collectJointAnchors(world, buffer)).toBe(0);

      const center = new Vector3();
      expect(world.captureAppliedForces).toBe(false);
      b.body.applyForce(new Vector3(2, 0, 0));
      world.step(1 / 60);
      expect(collectAppliedForces(world, buffer)).toBe(0);
      world.captureAppliedForces = true;
      world.adapter.getBodyCenterOfMass(world.getBodyHandle(b.node)!, center);
      b.body.applyForce(new Vector3(2, -1, z));
      b.body.applyForce(new Vector3(3, 3, 0));
      b.body.applyForceAtPoint(new Vector3(-2, 1, z), new Vector3(4, 7, z));
      b.body.applyForceAtPoint(new Vector3(0, 0, 0), new Vector3(10, 7, z));
      b.body.applyImpulse(new Vector3(3, 4, z));
      expect(collectAppliedForces(world, buffer)).toBe(0);
      world.step(1 / 60);
      expect(collectAppliedForces(world, buffer, { scale: 2 })).toBe(2);
      const streams = debugDrawStreams(buffer);
      expect(streams.positions).toEqual(
        new Float32Array([
          center.x,
          center.y,
          center.z,
          center.x + 10,
          center.y + 4,
          center.z + 2 * z,
          4,
          7,
          z,
          0,
          9,
          3 * z,
        ]),
      );
      buffer.clear();
      world.step(1 / 60);
      expect(collectAppliedForces(world, buffer)).toBe(0);
      b.body.applyForce(new Vector3(3, 0, 0));
      world.step(1 / 60);
      world.removeBody(b.node);
      expect(collectAppliedForces(world, buffer)).toBe(0);
      world.captureAppliedForces = false;
      expect(world.captureAppliedForces).toBe(false);
    } finally {
      world.dispose();
    }
  },
);

it("clears force capture on rejected steps, restore and disable", async () => {
  const world = new PhysicsWorld({
    adapter: new Rapier3dAdapter(),
    dimension: "3d",
    gravity: new Vector3(),
  });
  await world.initialize();
  try {
    const { body } = addBody(world, "3d", 0, "dynamic");
    const buffer = new DebugDrawBuffer();
    const force = () => body.applyForce(new Vector3(1, 0, 0));
    const draw = () => {
      buffer.clear();
      return collectAppliedForces(world, buffer);
    };
    world.captureAppliedForces = true;
    const snapshot = world.createSnapshot();
    force();
    world.step(1 / 60);
    expect(draw()).toBe(1);
    world.restoreSnapshot(snapshot);
    expect(draw()).toBe(0);
    force();
    vi.spyOn(world.adapter, "step").mockImplementationOnce(() => {
      throw new Error("failed step");
    });
    expect(() => world.step(1 / 60)).toThrow("failed step");
    expect(draw()).toBe(0);
    force();
    world.step(1 / 60);
    world.captureAppliedForces = false;
    expect(draw()).toBe(0);
  } finally {
    world.dispose();
  }
});
