import { boxGeometry, sphereGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Collider, HingeJoint, PhysicsWorld, RigidBody } from "fourJS/physics";
import { Box2dAdapter } from "fourJS/physics-box2d";
import { Renderable } from "fourJS/render";
import { Group, type Scene } from "fourJS/scene";

/** Twin sensor booms pivot in the station plane and recoil under each pulse. */
export async function buildBooms(scene: Scene) {
  const plane = new PhysicsWorld({
    dimension: "2d",
    adapter: new Box2dAdapter(),
    gravity: new Vector3(),
    sleeping: { enabled: false },
  });
  await plane.initialize();
  const bar = boxGeometry({ width: 0.064, height: 0.9, depth: 0.064 });
  const ball = sphereGeometry({
    radius: 0.074,
    widthSegments: 16,
    heightSegments: 8,
  });
  const metal = new LitMaterial({ color: [0.79, 0.87, 0.95, 1] });
  const orange = new UnlitMaterial({ color: [1, 0.37, 0.06, 1] });
  const nodes: Group[] = [];
  function mount(x: number, y: number, fixed: boolean) {
    const node = new Group();
    node.position.set(x, y, 0);
    if (!fixed) node.transformAuthority = "physics";
    node.addComponent(
      new RigidBody(
        fixed
          ? { type: "static" }
          : { type: "dynamic", mass: 1, angularDamping: 1.4 },
      ),
    );
    if (!fixed)
      node.addComponent(
        new Collider({ shape: { type: "circle", radius: 0.08 } }),
      );
    scene.add(node);
    nodes.push(node);
    return { node, body: plane.addBody(node) };
  }
  const arms = [-1, 1].map((side) => {
    const x = side * 1.42,
      y = 2.08;
    const anchor = mount(x, y, true);
    const arm = mount(x, y + 0.45, false);
    const head = new Renderable(ball, orange);
    head.position.y = 0.45;
    arm.node.add(new Renderable(bar, metal), head);
    anchor.node.add(new Renderable(ball, metal));
    plane.addJoint(
      new HingeJoint({
        bodyA: anchor.body,
        bodyB: arm.body,
        anchor: new Vector3(x, y, 0),
        limits: { min: -0.48, max: 0.48 },
      }),
    );
    return { arm, side, x };
  });
  const initial = plane.createSnapshot();
  const force = new Vector3();
  return {
    step(dt: number) {
      for (const { arm, x } of arms) {
        arm.body.applyForce(
          force.set(
            (x - arm.node.position.x) * 18 - arm.body.linearVelocity.x * 1.3,
            0,
            0,
          ),
        );
      }
      plane.step(dt);
      plane.dispatchEvents();
    },
    pulse() {
      for (const { arm, side } of arms)
        arm.body.applyImpulse(new Vector3(1.4 * side, 0, 0));
    },
    reset() {
      plane.restoreSnapshot(initial);
      plane.step(1 / 60);
      plane.dispatchEvents();
    },
    dispose() {
      plane.dispose();
      scene.remove(...nodes);
      for (const resource of [bar, ball, orange, metal]) resource.dispose();
    },
  };
}
