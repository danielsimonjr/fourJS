import { BufferGeometry, sphereGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { ParticleEmitter, ParticleRenderable } from "fourJS/particles";
import { Collider, PhysicsWorld, RigidBody } from "fourJS/physics";
import { Renderable, Texture } from "fourJS/render";
import { Group, type Scene } from "fourJS/scene";
import { Model } from "../model.js";

const vertical = new Vector3(0, 1, 0);
const rollAxis = new Vector3(0, 0, 1);

// Sweep a crescent from the shoulder to each wingtip. The gold and coral
// bands share the same curved edges, including when viewed from below.
function membrane(side: number, start: number, end: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const leading = -0.77 + 1.32 * t * t;
    const chord = 1.83 * (1 - t) ** 1.44;
    for (const s of [start, end]) {
      positions.push(
        side * (0.09 + 1.79 * t),
        0.2 * Math.sin(t * Math.PI) - 0.1 * t,
        leading + s * chord,
      );
    }
    if (i === 0) continue;
    const a = 2 * i;
    indices.push(
      a - 2,
      a - 1,
      a,
      a,
      a - 1,
      a + 1,
      a,
      a - 1,
      a - 2,
      a + 1,
      a - 1,
      a,
    );
  }
  return new BufferGeometry({
    positions: new Float32Array(positions),
    indices: new Uint16Array(indices),
    mode: "triangles",
  });
}

/** Independent physics bodies drive the flock. The visible groups face local -Z. */
export async function buildFlock(scene: Scene, useRapier: boolean) {
  const adapter = useRapier
    ? new (await import("fourJS/physics-rapier")).Rapier3dAdapter()
    : new (await import("fourJS/physics-physjs")).PhysJSAdapter3D();
  const world = new PhysicsWorld({
    dimension: "3d",
    gravity: new Vector3(),
    adapter,
  });
  await world.initialize();
  const coral = new UnlitMaterial({ color: [1, 0.19, 0.14, 1] });
  const gold = new UnlitMaterial({ color: [1, 0.7, 0.23, 1] });
  const copper = new LitMaterial({ color: [0.86, 0.22, 0.095, 1] });
  const ivory = new UnlitMaterial({ color: [1, 0.95, 0.66, 1] });
  const sphere = sphereGeometry({
    radius: 1,
    widthSegments: 16,
    heightSegments: 10,
  });
  const fins = [-1, 1].map((side) => ({
    side,
    rim: membrane(side, 0, 0.12),
    sail: membrane(side, 0.12, 0.83),
    fringe: membrane(side, 0.83, 1),
  }));
  const root = new Group();
  scene.add(root);
  const target = new Vector3();
  const velocity = new Vector3();

  // An inclined orbit clears the city on the far side and the belly on the near side.
  function route(phase: number, time: number, charge: number) {
    const angle = phase + time * 0.29;
    const x = Math.cos(angle),
      z = Math.sin(angle);
    const wave = 2 * angle + phase;
    const radius = 21 + charge * 4;
    target.set(
      radius * x,
      1.5 - 12 * z + 1.22 * Math.sin(wave) + charge * 5,
      8 * z + 1.5 * Math.cos(wave),
    );
    velocity
      .set(
        -radius * z,
        -12 * x + 2.44 * Math.cos(wave),
        8 * x - 3 * Math.sin(wave),
      )
      .scale(0.29);
  }

  const pixels = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < 1024; i++) {
    const r = Math.hypot((i % 32) - 15.5, Math.floor(i / 32) - 15.5) / 16;
    pixels.set([255, 255, 255, 255 * Math.max(0, 1 - r * r) ** 2], 4 * i);
  }
  const texture = new Texture({
    width: 32,
    height: 32,
    data: new Uint8Array(pixels.buffer),
    filter: "linear",
  });
  const flock = Array.from({ length: 7 }, (_, i) => {
    const phase = Math.PI + 0.19 + (i * 2 * Math.PI) / 7;
    route(phase, 0, 0);
    const proxy = new Group();
    proxy.position.copy(target);
    proxy.transformAuthority = "physics";
    proxy.addComponent(
      new RigidBody({
        type: "dynamic",
        mass: 1,
        linearVelocity: velocity.clone(),
      }),
    );
    proxy.addComponent(
      new Collider({ shape: { type: "sphere", radius: 0.39 } }),
    );
    root.add(proxy);
    const body = world.addBody(proxy);
    const ray = new Group();
    root.add(ray);
    ray.scale.setScalar(0.78 + 0.11 * (i % 3));
    const back = new Renderable(sphere, copper);
    back.scale.set(0.39, 0.22, 1);
    const belly = new Renderable(sphere, gold);
    belly.scale.set(0.38, 0.16, 0.89);
    belly.position.y = -0.105;
    ray.add(back, belly);
    const detail = new Model();
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    for (const side of [-1, 1]) {
      detail.ball(ivory, v(side * 0.258, 0.076, -0.64), 0.08);
      detail.beam(
        gold,
        v(side * 0.205, 0, -0.65),
        v(side * 0.37, 0.11, -1.24),
        0.059,
      );
    }
    detail.beam(gold, v(0, 0, 0.74), v(0, 0.08, 1.56), 0.046);
    detail.beam(ivory, v(0, 0.08, 1.56), v(0, 0.26, 2.21), 0.024);
    detail.ball(ivory, v(0, 0.26, 2.21), 0.062);
    detail.finish(ray);
    const wings = fins.map(({ side, rim, sail, fringe }) => {
      const wing = new Group();
      wing.add(
        new Renderable(rim, ivory),
        new Renderable(sail, coral),
        new Renderable(fringe, gold),
      );
      ray.add(wing);
      return { side, wing };
    });
    const emitter = new ParticleEmitter({
      maxParticles: 256,
      texture,
      seed: 613 + i,
      direction: new Vector3(0, 1, 0),
      spreadAngle: Math.PI,
      initialSpeed: { min: 0.08, max: 0.49 },
      lifetime: { min: 0.51, max: 1.27 },
      size: { start: 0.118, end: 0.012 },
      color: {
        start: { r: 1, g: 0.91, b: 0.51, a: 1 },
        end: { r: 1, g: 0.22, b: 0.14, a: 0 },
      },
    });
    root.add(new ParticleRenderable(emitter));
    return { phase, proxy, ray, body, wings, emitter };
  });
  const force = new Vector3();
  const trail = new Vector3();
  function update(seconds: number, charge: number) {
    coral.setColor(1, 0.19 + 0.37 * charge, 0.14 + 0.17 * charge);
    for (const { ray, proxy, body, wings, phase } of flock) {
      ray.position.copy(proxy.position);
      ray.rotation.setFromLookDirection(body.linearVelocity, vertical);
      const flap =
        0.12 + 0.53 * Math.sin(seconds * 3.7 + phase) + charge * 0.21;
      for (const { side, wing } of wings)
        wing.rotation.setFromAxisAngle(rollAxis, side * flap);
    }
  }
  update(0, 0);
  return {
    rays: flock.map((f) => f.ray),
    update,
    pick(origin: Vector3, direction: Vector3) {
      const hit = world.raycast({ origin, direction, mode: "first" })[0];
      return hit ? flock.findIndex((r) => r.body === hit.body) : -1;
    },
    step(dt: number, seconds: number, charge: number) {
      for (const { phase, proxy, body } of flock) {
        route(phase, seconds, charge);
        force
          .copy(target)
          .sub(proxy.position)
          .scale(21)
          .addScaledVector(velocity.sub(body.linearVelocity), 8);
        body.applyForce(force);
      }
      world.step(dt);
      world.dispatchEvents();
      for (const { emitter, proxy, body, ray } of flock) {
        emitter.step(dt, seconds);
        // Stamp newly allocated particles into world space so a turn leaves a curved wake.
        const { pool } = emitter;
        const start = pool.aliveCount;
        emitter.emit(1 + Math.round(2 * charge));
        trail
          .copy(body.linearVelocity)
          .normalize()
          .scale(-2.2 * ray.scale.x)
          .add(proxy.position);
        for (let i = start; i < pool.aliveCount; i++)
          pool.setPosition(i, trail.x, trail.y + 0.25, trail.z);
      }
    },
    dispose() {
      world.dispose();
      texture.dispose();
      scene.remove(root);
      const meshes = new Set<BufferGeometry>();
      root.traverse((node) => {
        if (node instanceof Renderable) meshes.add(node.geometry);
      });
      for (const mesh of meshes) mesh.dispose();
      for (const material of [gold, coral, copper, ivory]) material.dispose();
    },
  };
}
