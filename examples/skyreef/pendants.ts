import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Collider, HingeJoint, PhysicsWorld, RigidBody } from "fourJS/physics";
import { Box2dAdapter } from "fourJS/physics-box2d";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { Model } from "../model.js";

/** Solve pendulums in the whale's local XY plane. Each bob carries its own lamp. */
export async function buildPendants(parent: Group) {
  const world = new PhysicsWorld({
    dimension: "2d",
    adapter: new Box2dAdapter(),
    gravity: new Vector3(0, -9.81, 0),
    sleeping: { enabled: false },
  });
  await world.initialize();
  const brass = new LitMaterial({ color: [1, 0.52, 0.12, 1] });
  const light = new UnlitMaterial({ color: [1, 0.67, 0.18, 1] });
  const root = new Group();
  parent.add(root);
  const lamps = [1.48, 2.4, 3.2, 2.22, 1.45].map((length, i) => {
    const x = -6 + 2.25 * i;
    const y = -2.77 - 0.2 * Math.sin((i * Math.PI) / 4);
    const mount = new Group();
    mount.position.set(x, y, 0);
    mount.addComponent(new RigidBody({ type: "static" }));
    const bob = new Group();
    bob.position.set(x, y - length, 0);
    bob.transformAuthority = "physics";
    bob.addComponent(
      new RigidBody({
        type: "dynamic",
        mass: 1,
        angularDamping: 0.55,
        linearDamping: 0.4,
      }),
    );
    bob.addComponent(new Collider({ shape: { type: "circle", radius: 0.34 } }));
    root.add(mount, bob);
    const anchor = world.addBody(mount);
    const body = world.addBody(bob);
    world.addJoint(
      new HingeJoint({
        bodyA: anchor,
        bodyB: body,
        anchor: new Vector3(x, y, 0),
        limits: { min: -0.48, max: 0.48 },
      }),
    );
    const lamp = new Model();
    const at = (height: number) => new Vector3(0, height, 0);
    lamp.beam(brass, at(length), at(0.46), 0.028);
    lamp.cylinder(light, at(0.2), 0.2, 0.36, 0.4, 8);
    lamp.cylinder(light, at(-0.2), 0.36, 0.2, 0.4, 8);
    for (const side of [-1, 1]) {
      lamp.cylinder(brass, at(side * 0.42), 0.24, 0.24, 0.09, 8);
      lamp.ball(light, at(side * 0.6), 0.074);
    }
    lamp.cylinder(brass, at(0), 0.38, 0.38, 0.052, 8);
    lamp.beam(brass, at(-0.46), at(-0.88), 0.034);
    lamp.ball(light, at(-0.88), 0.075);
    lamp.finish(bob);
    return { body, phase: i * 0.37 };
  });
  const force = new Vector3();
  return {
    step(dt: number, seconds: number, charge: number) {
      light.setColor(1, 0.67 + 0.29 * charge, 0.18 + 0.59 * charge);
      for (const { body, phase } of lamps) {
        body.applyForce(
          force.set(1.35 * Math.sin(seconds * 1.21 + phase) + charge * 5, 0, 0),
        );
      }
      world.step(dt);
      world.dispatchEvents();
    },
    dispose() {
      world.dispose();
      parent.remove(root);
      root.traverse((n) => {
        if (n instanceof Renderable) n.geometry.dispose();
      });
      brass.dispose();
      light.dispose();
    },
  };
}
