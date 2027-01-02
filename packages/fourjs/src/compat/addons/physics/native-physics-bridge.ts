import { Vector3 as NativeVector3 } from "@fourjs/math";
import {
  Collider,
  PhysicsWorld,
  RigidBody,
  type CollisionShape,
} from "@fourjs/physics";
import { Rapier3dAdapter } from "@fourjs/physics-rapier";
import { Transform, type Node } from "@fourjs/scene";
import type { BufferGeometry } from "../../geometry.js";
import { Matrix4, type Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** Any compatibility mesh accepted by {@link NativePhysicsController}. */
export type PhysicsMesh = Mesh<BufferGeometry, MeshSurface>;

/** User-data physics configuration read by {@link NativePhysicsController.addScene}. */
export interface MeshPhysicsUserData {
  readonly mass?: number;
  readonly restitution?: number;
}

/** Handle returned by native-backed physics compatibility helpers. */
export interface NativePhysicsController {
  /** Underlying native {@link PhysicsWorld}. */
  readonly world: PhysicsWorld;
  /** Native scene nodes currently registered as physics bodies. */
  readonly bodies: ReadonlySet<Node>;
  /** Registers every mesh in `scene` that declares `userData.physics`. */
  addScene(scene: Object3D): void;
  /**
   * Registers a mesh with an inferred collider shape and optional
   * mass/restitution. Throws an `Error` for a mesh below a moved, rotated or scaled
   * parent, because the world simulates in scene space, and for a mesh that
   * another physics world or the application configured.
   */
  addMesh(mesh: PhysicsMesh, mass?: number, restitution?: number): void;
  /**
   * Teleports a registered mesh to `position` and clears its velocity. Throws a
   * `RangeError` for an `index` other than 0, because a mesh owns one body.
   */
  setMeshPosition(
    mesh: PhysicsMesh,
    position:
      Vector3 | { readonly x: number; readonly y: number; readonly z: number },
    index?: number,
  ): void;
  /**
   * Sets the linear velocity of a registered dynamic mesh. Throws a
   * `RangeError` for an `index` other than 0, because a mesh owns one body.
   */
  setMeshVelocity(
    mesh: PhysicsMesh,
    velocity:
      Vector3 | { readonly x: number; readonly y: number; readonly z: number },
    index?: number,
  ): void;
  /** Advances the physics world by `delta` seconds (default 1/60) and dispatches its events. */
  step(delta?: number): void;
  /**
   * Stops simulation and disposes the native physics world. Removes the components that this
   * bridge added, so another world can use the meshes.
   */
  dispose(): void;
}

const IDENTITY = /* @__PURE__ */ new Matrix4();

function positive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/** A radius that can be zero, such as the tip of a cone-shaped cylinder. */
function nonnegative(value: unknown, fallback: number): number {
  return value === 0 ? 0 : positive(value, fallback);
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
      const rTop = nonnegative(params.radiusTop, 0.5);
      const rBottom = nonnegative(params.radiusBottom, 0.5);
      return {
        type: "cylinder",
        radius: Math.max(1e-3, rTop, rBottom) * Math.max(sx, sz),
        halfHeight: positive(params.height, 1) * 0.5 * sy,
      };
    }
    case "CapsuleGeometry": {
      const radius = positive(params.radius, 0.5) * Math.max(sx, sz);
      const halfHeight = nonnegative(params.height, 1) * 0.5 * sy;
      // A capsule without a straight section is a sphere.
      return halfHeight > 0
        ? { type: "capsule", radius, halfHeight }
        : { type: "sphere", radius };
    }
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
 * Centre of the bounds relative to the mesh origin, for the shapes that
 * {@link inferCollisionShape} fits to the bounds. Parametric solids are
 * centred on the origin.
 */
function inferColliderOffset(mesh: PhysicsMesh, shape: CollisionShape) {
  const offset = new Transform();
  if (shape.type !== "box" || mesh.geometry.type === "BoxGeometry")
    return offset;
  const { min, max } = mesh.geometry.native.bounds;
  offset.position.set(
    (min.x + max.x) * 0.5 * mesh.scale.x,
    (min.y + max.y) * 0.5 * mesh.scale.y,
    (min.z + max.z) * 0.5 * mesh.scale.z,
  );
  return offset;
}

/**
 * The physics components of a node. Throws when one of them is not the component
 * that the caller installed, so that a registration never removes a component of
 * the application.
 */
export function ownedPhysicsComponents(
  node: Node,
  owned: readonly [RigidBody, Collider] | undefined,
  label: string,
): readonly [RigidBody | undefined, Collider | undefined] {
  const body = node.getComponent(RigidBody);
  const collider = node.getComponent(Collider);
  if ((body && body !== owned?.[0]) || (collider && collider !== owned?.[1]))
    throw new Error(
      `${label}: the mesh already has physics components that this world does not own.`,
    );
  return [body, collider];
}

/** Each mesh owns one body, so only instance 0 exists. */
function requireFirstInstance(index: number): void {
  if (index !== 0)
    throw new RangeError(
      `Instance ${String(index)} does not exist. Instanced physics bodies are not supported.`,
    );
}

/**
 * Initializes a 3D physics controller backed natively by `@fourjs/physics`
 * {@link PhysicsWorld} and `@fourjs/physics-rapier` {@link Rapier3dAdapter}.
 */
export async function createNativePhysicsController(
  label: string,
): Promise<NativePhysicsController> {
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
  /** The components that this bridge added, so that dispose removes only these. */
  const installed = new Map<Node, readonly [RigidBody, Collider]>();
  let disposed = false;

  function addMesh(mesh: PhysicsMesh, mass = 0, restitution = 0): void {
    if (disposed) throw new Error(`${label} world has been disposed.`);
    const node = mesh.native;
    const parent = mesh.parent;
    parent?.updateWorldMatrix(true, false);
    if (parent && !parent.matrixWorld.equals(IDENTITY))
      throw new Error(
        `${label}: a mesh below a transformed parent is not supported. Move the mesh to the scene.`,
      );
    const [existingBody, existingCollider] = ownedPhysicsComponents(
      node,
      installed.get(node),
      label,
    );
    if (bodies.has(node)) {
      world.removeBody(node);
      bodies.delete(node);
      const prev = previousAuthority.get(node);
      if (prev !== undefined) {
        node.transformAuthority = prev;
        previousAuthority.delete(node);
      }
    }
    if (existingBody) node.removeComponent(existingBody);
    if (existingCollider) node.removeComponent(existingCollider);

    const isDynamic = Number.isFinite(mass) && mass > 0;
    if (isDynamic) {
      previousAuthority.set(node, node.transformAuthority);
      node.transformAuthority = "physics";
    }
    const body = new RigidBody(
      isDynamic ? { type: "dynamic", mass } : { type: "static" },
    );
    const shape = inferCollisionShape(mesh);
    const collider = new Collider({
      shape,
      offset: inferColliderOffset(mesh, shape),
      material: {
        friction: 0.5,
        restitution: Math.max(0, Math.min(1, restitution)),
        density: 1,
      },
    });
    node.addComponent(body);
    node.addComponent(collider);
    installed.set(node, [body, collider]);
    world.addBody(node);
    bodies.add(node);
    meshes.add(mesh);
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

  function setMeshPosition(
    mesh: PhysicsMesh,
    position:
      Vector3 | { readonly x: number; readonly y: number; readonly z: number },
    index = 0,
  ): void {
    requireFirstInstance(index);
    if (!bodies.has(mesh.native)) return;
    world.teleport(
      mesh.native,
      new NativeVector3(position.x, position.y, position.z),
    );
    if (previousAuthority.has(mesh.native)) {
      world.setLinearVelocity(mesh.native, new NativeVector3());
      world.setAngularVelocity(mesh.native, new NativeVector3());
    } else {
      // The world moves only dynamic meshes.
      mesh.position.set(position.x, position.y, position.z);
    }
  }

  function setMeshVelocity(
    mesh: PhysicsMesh,
    velocity:
      Vector3 | { readonly x: number; readonly y: number; readonly z: number },
    index = 0,
  ): void {
    requireFirstInstance(index);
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
    world.dispatchEvents();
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
    for (const [node, [body, collider]] of installed) {
      // The application can replace a component. Its own component stays.
      if (node.getComponent(RigidBody) === body) node.removeComponent(body);
      if (node.getComponent(Collider) === collider)
        node.removeComponent(collider);
    }
    installed.clear();
    previousAuthority.clear();
    bodies.clear();
    meshes.clear();
  }

  return {
    world,
    bodies,
    addScene,
    addMesh,
    setMeshPosition,
    setMeshVelocity,
    step,
    dispose,
  };
}
