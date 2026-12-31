import { Vector3 as NativeVector3 } from "@fourjs/math";
import {
  Collider,
  PhysicsWorld,
  RigidBody,
  type CollisionShape,
} from "@fourjs/physics";
import { Rapier3dAdapter } from "@fourjs/physics-rapier";
import type { Node } from "@fourjs/scene";
import type { BufferGeometry } from "../../geometry.js";
import type { Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** Any compatibility mesh accepted by {@link RapierPhysicsController}. */
export type PhysicsMesh = Mesh<BufferGeometry, MeshSurface>;

/** User-data physics configuration read by {@link RapierPhysicsController.addScene}. */
export interface MeshPhysicsUserData {
  readonly mass?: number;
  readonly restitution?: number;
}

/** Handle returned by {@link RapierPhysics} backed by native `@fourjs/physics` and `@fourjs/physics-rapier`. */
export interface RapierPhysicsController {
  /** Underlying native {@link PhysicsWorld}. */
  readonly world: PhysicsWorld;
  /** Native scene nodes currently registered as physics bodies. */
  readonly bodies: ReadonlySet<Node>;
  /** Registers every mesh in `scene` that declares `userData.physics`. */
  addScene(scene: Object3D): void;
  /** Registers a mesh with an inferred collider shape and optional mass/restitution. */
  addMesh(mesh: PhysicsMesh, mass?: number, restitution?: number): void;
  /** Registers a static height-field collider attached to `mesh`. */
  addHeightfield(
    mesh: PhysicsMesh,
    width: number,
    depth: number,
    heights: ArrayLike<number>,
    scale: { readonly x: number; readonly y: number; readonly z: number },
  ): void;
  /** Teleports a registered mesh to `position`. */
  setMeshPosition(
    mesh: PhysicsMesh,
    position: { readonly x: number; readonly y: number; readonly z: number },
    index?: number,
  ): void;
  /** Sets the linear velocity of a registered dynamic mesh. */
  setMeshVelocity(
    mesh: PhysicsMesh,
    velocity: { readonly x: number; readonly y: number; readonly z: number },
    index?: number,
  ): void;
  /** Advances the Rapier world by `delta` seconds (default 1/60). */
  step(delta?: number): void;
  /** Stops any internal timer and disposes the native physics world. */
  dispose(): void;
}

function positive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function inferCollisionShape(mesh: PhysicsMesh): CollisionShape {
  const geometry = mesh.geometry;
  const params = geometry.parameters;
  const sx = Math.max(1e-3, Math.abs(mesh.scale.x));
  const sy = Math.max(1e-3, Math.abs(mesh.scale.y));
  const sz = Math.max(1e-3, Math.abs(mesh.scale.z));

  switch (geometry.type) {
    case "BoxGeometry":
      return {
        type: "box",
        halfExtents: new NativeVector3(
          positive(params.width, 1) * 0.5 * sx,
          positive(params.height, 1) * 0.5 * sy,
          positive(params.depth, 1) * 0.5 * sz,
        ),
      };
    case "SphereGeometry":
    case "IcosahedronGeometry":
      return {
        type: "sphere",
        radius: positive(params.radius, 0.5) * Math.max(sx, sy, sz),
      };
    case "CylinderGeometry": {
      const rTop = positive(params.radiusTop, 0.5);
      const rBottom = positive(params.radiusBottom, 0.5);
      return {
        type: "cylinder",
        radius: Math.max(rTop, rBottom) * Math.max(sx, sz),
        halfHeight: positive(params.height, 1) * 0.5 * sy,
      };
    }
    case "CapsuleGeometry":
      return {
        type: "capsule",
        radius: positive(params.radius, 0.5) * Math.max(sx, sz),
        halfHeight: positive(params.length, 1) * 0.5 * sy,
      };
    case "ConeGeometry":
      return {
        type: "cone",
        radius: positive(params.radius, 0.5) * Math.max(sx, sz),
        halfHeight: positive(params.height, 1) * 0.5 * sy,
      };
    default: {
      const bounds = geometry.native.bounds;
      const hx = Math.max(1e-3, (bounds.max.x - bounds.min.x) * 0.5 * sx);
      const hy = Math.max(1e-3, (bounds.max.y - bounds.min.y) * 0.5 * sy);
      const hz = Math.max(1e-3, (bounds.max.z - bounds.min.z) * 0.5 * sz);
      return {
        type: "box",
        halfExtents: new NativeVector3(hx, hy, hz),
      };
    }
  }
}

/**
 * Initializes a 3D Rapier physics simulation backed natively by
 * `@fourjs/physics` {@link PhysicsWorld} and {@link Rapier3dAdapter}.
 */
export async function RapierPhysics(): Promise<RapierPhysicsController> {
  const adapter = new Rapier3dAdapter();
  const world = new PhysicsWorld({
    dimension: "3d",
    adapter,
    gravity: new NativeVector3(0, -9.81, 0),
  });
  await world.initialize();

  const bodies = new Set<Node>();
  const meshes = new Set<PhysicsMesh>();
  const previousAuthority = new Map<Node, Node["transformAuthority"]>();
  let disposed = false;

  function registerBody(
    mesh: PhysicsMesh,
    shape: CollisionShape,
    mass = 0,
    restitution = 0,
  ): void {
    if (disposed) throw new Error("RapierPhysics world has been disposed.");
    const node = mesh.native;
    if (bodies.has(node)) {
      world.removeBody(node);
      bodies.delete(node);
      const prev = previousAuthority.get(node);
      if (prev !== undefined) {
        node.transformAuthority = prev;
        previousAuthority.delete(node);
      }
    }
    const existingBody = node.getComponent(RigidBody);
    if (existingBody) node.removeComponent(existingBody);
    const existingCollider = node.getComponent(Collider);
    if (existingCollider) node.removeComponent(existingCollider);

    const isDynamic = Number.isFinite(mass) && mass > 0;
    if (isDynamic) {
      previousAuthority.set(node, node.transformAuthority);
      node.transformAuthority = "physics";
    }
    const body = new RigidBody(
      isDynamic ? { type: "dynamic", mass } : { type: "static" },
    );
    const collider = new Collider({
      shape,
      material: {
        friction: 0.5,
        restitution: Math.max(0, Math.min(1, restitution)),
        density: 1,
      },
    });
    node.addComponent(body);
    node.addComponent(collider);
    world.addBody(node);
    bodies.add(node);
    meshes.add(mesh);
  }

  function addMesh(mesh: PhysicsMesh, mass = 0, restitution = 0): void {
    registerBody(mesh, inferCollisionShape(mesh), mass, restitution);
  }

  function addScene(scene: Object3D): void {
    scene.traverse((child) => {
      if (child instanceof Mesh) {
        const physics = child.userData.physics as
          MeshPhysicsUserData | undefined;
        if (physics !== undefined) {
          addMesh(
            child as PhysicsMesh,
            physics.mass ?? 0,
            physics.restitution ?? 0,
          );
        }
      }
    });
  }

  function addHeightfield(
    mesh: PhysicsMesh,
    width: number,
    depth: number,
    heights: ArrayLike<number>,
    scale: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    registerBody(
      mesh,
      {
        type: "height-field",
        rows: depth + 1,
        columns: width + 1,
        heights: Array.from(heights),
        scale: new NativeVector3(scale.x, scale.y, scale.z),
      },
      0,
      0,
    );
  }

  function setMeshPosition(
    mesh: PhysicsMesh,
    position:
      Vector3 | { readonly x: number; readonly y: number; readonly z: number },
    _index?: number,
  ): void {
    if (!bodies.has(mesh.native)) return;
    world.teleport(
      mesh.native,
      new NativeVector3(position.x, position.y, position.z),
    );
  }

  function setMeshVelocity(
    mesh: PhysicsMesh,
    velocity:
      Vector3 | { readonly x: number; readonly y: number; readonly z: number },
    _index?: number,
  ): void {
    if (!bodies.has(mesh.native)) return;
    world.setLinearVelocity(
      mesh.native,
      new NativeVector3(velocity.x, velocity.y, velocity.z),
    );
  }

  function step(delta = 1 / 60): void {
    if (disposed) return;
    const dt = Number.isFinite(delta) && delta > 0 ? delta : 1 / 60;
    world.step(dt);
    for (const mesh of meshes) {
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    world.dispose();
    for (const [node, prev] of previousAuthority) {
      node.transformAuthority = prev;
    }
    previousAuthority.clear();
    bodies.clear();
    meshes.clear();
  }

  return {
    world,
    bodies,
    addScene,
    addMesh,
    addHeightfield,
    setMeshPosition,
    setMeshVelocity,
    step,
    dispose,
  };
}
