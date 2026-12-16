import { animate } from "fourJS/animation";
import { boxGeometry, icosahedronGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { ParticleEmitter, ParticleRenderable } from "fourJS/particles";
import { Collider, PhysicsWorld, RigidBody } from "fourJS/physics";

import { Renderable } from "fourJS/render";
import { Group, type Scene } from "fourJS/scene";

const tick = 1 / 120;
const up = new Vector3(0, 1, 0);

/** Run four autonomous freighters on two elliptical routes through the aperture.
 * The controller applies forces. Only the solver writes the craft positions.
 */
export async function buildFleet(scene: Scene, useRapier: boolean) {
  const adapter = useRapier
    ? new (await import("fourJS/physics-rapier")).Rapier3dAdapter()
    : new (await import("fourJS/physics-physjs")).PhysJSAdapter3D();
  const world = new PhysicsWorld({
    dimension: "3d",
    gravity: new Vector3(),
    adapter,
  });
  await world.initialize();
  const box = boxGeometry();
  const rock = icosahedronGeometry({ radius: 0.18 });
  const ceramic = new LitMaterial({ color: [0.87, 0.88, 0.84, 1] });
  const hull = new LitMaterial({ color: [0.13, 0.2, 0.29, 1] });
  const amber = new LitMaterial({ color: [1, 0.32, 0.035, 1] });
  const teal = new LitMaterial({ color: [0.03, 0.55, 0.58, 1] });
  const glass = new UnlitMaterial({ color: [0.17, 0.84, 1, 1] });
  const beacon = new UnlitMaterial({ color: [1, 0.13, 0.025, 1] });
  const roots: Group[] = [];
  function bodyAt(x: number, y: number, z: number, fixed: boolean) {
    const node = new Group();
    node.position.set(x, y, z);
    if (!fixed) node.transformAuthority = "physics";
    node.addComponent(
      new RigidBody(fixed ? { type: "static" } : { type: "dynamic", mass: 1 }),
    );
    node.addComponent(
      new Collider({
        shape: { type: "sphere", radius: fixed ? 0.18 : 0.22 },
        restitution: 0.4,
        friction: 0,
      }),
    );
    scene.add(node);
    roots.push(node);
    const body = world.addBody(node);
    return { node, body };
  }
  // A pair of rocks graze the outside return lanes. The flight controller
  // corrects the deflection after the solver resolves contact.
  for (const side of [-1, 1]) {
    const { node } = bodyAt(side * 4.31, side * 0.41, 0, true);
    node.add(new Renderable(rock, hull));
  }
  const ships = Array.from({ length: 4 }, (_, i) => {
    const side = i < 2 ? 1 : -1;
    const phase = Math.PI * ((i % 2) + 0.94) + 0.3 * (i - 1.5);
    const { node, body } = bodyAt(
      side * (2.48 + 1.54 * Math.cos(phase)),
      side * 0.41,
      3.7 * Math.sin(phase),
      false,
    );
    const craft = new Group();
    node.add(craft);
    function panel(
      material: LitMaterial | UnlitMaterial,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
    ) {
      const part = new Renderable(box, material);
      part.position.set(x, y, z);
      part.scale.set(w, h, d);
      craft.add(part);
      return part;
    }
    panel(hull, 0, 0, 0, 0.19, 0.095, 0.49);
    panel(ceramic, 0, 0.023, 0.155, 0.18, 0.13, 0.16);
    panel(glass, 0, 0.064, 0.227, 0.15, 0.043, 0.03);
    panel(ceramic, 0, -0.012, -0.085, 0.39, 0.036, 0.11);
    for (const sign of [-1, 1]) {
      panel(
        i % 2 ? amber : teal,
        0,
        0.061,
        sign * 0.068 - 0.065,
        0.155,
        0.085,
        0.117,
      );
      panel(ceramic, sign * 0.175, 0, -0.092, 0.067, 0.081, 0.23);
      panel(hull, sign * 0.175, 0, -0.21, 0.059, 0.061, 0.056);
      panel(glass, sign * 0.175, 0, -0.246, 0.046, 0.046, 0.017);
    }
    const light = panel(beacon, 0, 0.117, -0.12, 0.024, 0.024, 0.024);
    light.transformAuthority = "animation";
    const flash = animate(light)
      .to({ "transform.scale.y": 0.065 }, 0.36)
      .yoyo()
      .repeat(Infinity)
      .play();
    const emitter = new ParticleEmitter({
      maxParticles: 64,
      seed: 760 + i,
      position: new Vector3(0, 0, -0.25),
      direction: new Vector3(0, 0, -1),
      spreadAngle: 0.13,
      emissionRate: 85,
      lifetime: { min: 0.16, max: 0.38 },
      initialSpeed: { min: 0.62, max: 1.2 },
      size: { start: 0.06, end: 0.004 },
      color: {
        start: { r: 0.5, g: 1, b: 1, a: 1 },
        end: { r: 0.05, g: 0.3, b: 1, a: 0 },
      },
    });
    craft.add(new ParticleRenderable(emitter));
    return { node, body, craft, flash, emitter, side, phase };
  });
  const initial = world.createSnapshot();
  let elapsed = 0,
    angle = 0,
    burst = 0,
    remainder = 0,
    speed = 0;
  const force = new Vector3();
  function guide(rate: number) {
    for (const ship of ships) {
      const { side, phase, craft, node, body } = ship;
      const a = phase + angle;
      const x = side * 1.54 * Math.cos(a),
        z = 3.7 * Math.sin(a);
      const dx = -side * 1.54 * Math.sin(a),
        dz = 3.7 * Math.cos(a);
      craft.rotation.setFromAxisAngle(up, Math.atan2(dx, dz));
      ship.flash.seek(elapsed + 0.19 * phase);
      if (rate === 0) continue;
      // PD guidance with centripetal feed-forward, in metres and seconds.
      const p = node.position,
        v = body.linearVelocity;
      force.set(
        64 * (side * 2.48 + x - p.x) + 16 * (dx * rate - v.x) - x * rate * rate,
        64 * (side * 0.41 - p.y) - 16 * v.y,
        64 * (z - p.z) + 16 * (dz * rate - v.z) - z * rate * rate,
      );
      body.applyForce(force);
    }
  }
  function reset() {
    world.restoreSnapshot(initial);
    // Restore marks poses pending. Publish the resting bodies before guidance reads them.
    world.step(tick);
    world.dispatchEvents();
    elapsed = angle = burst = remainder = speed = 0;
    for (const ship of ships) ship.emitter.reset();
    guide(0);
  }
  reset();
  return {
    count: ships.length,
    craft: ships.map((ship) => ship.craft),
    pick(origin: Vector3, direction: Vector3) {
      const hit = world.raycast({ origin, direction, mode: "first" })[0];
      return hit ? ships.findIndex((ship) => ship.body === hit.body) : -1;
    },
    get speed() {
      return speed;
    },
    reset,
    pulse() {
      burst = 1;
    },
    step(dt: number, power: number) {
      remainder += dt;
      while (remainder >= tick) {
        const rate = 0.22 + 0.47 * power + 0.66 * burst;
        guide(rate);
        world.step(tick);
        world.dispatchEvents();
        speed = 0;
        for (const ship of ships) {
          speed += ship.body.linearVelocity.length() / ships.length;
          if (burst > 0.75) ship.emitter.emit(1);
          ship.emitter.step(tick, elapsed);
        }
        elapsed += tick;
        angle += rate * tick;
        burst = Math.max(0, burst - tick * 0.7);
        remainder -= tick;
      }
    },
    dispose() {
      world.dispose();
      scene.remove(...roots);
      for (const resource of [
        box,
        rock,
        ceramic,
        hull,
        amber,
        teal,
        glass,
        beacon,
      ])
        resource.dispose();
    },
  };
}
