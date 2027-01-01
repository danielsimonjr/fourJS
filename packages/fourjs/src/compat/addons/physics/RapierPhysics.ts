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
import { Matrix4, type Vector3 } from "../../math.js";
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
  /**
   * Registers a mesh with the collider of its geometry and optional
   * mass/restitution. Box, sphere, icosahedron, cylinder, capsule and cone
   * geometries use the matching solid. A plain `BufferGeometry` uses its exact
   * triangles. For any other geometry type this method logs an error and adds
   * no body, as r187 does.
   *
   * Throws an `Error` for a mesh below a moved, rotated or scaled
   * parent, because the world simulates in scene space, and for a mesh that
   * another physics world or the application configured.
   */
  addMesh(mesh: PhysicsMesh, mass?: number, restitution?: number): void;
  /**
   * Registers a static height-field collider attached to `mesh`. As in r187,
   * `heights` holds `(width + 1) * (depth + 1)` samples and the first
   * `width + 1` of them run along local Z.
   */
  addHeightfield(
    mesh: PhysicsMesh,
    width: number,
    depth: number,
    heights: ArrayLike<number>,
    scale: { readonly x: number; readonly y: number; readonly z: number },
  ): void;
  /**
   * Teleports a registered mesh to `position` and clears its velocity. Throws a
   * `RangeError` for an `index` other than 0, because a mesh owns one body.
   */
  setMeshPosition(
    mesh: PhysicsMesh,
    position: { readonly x: number; readonly y: number; readonly z: number },
    index?: number,
  ): void;
  /**
   * Sets the linear velocity of a registered dynamic mesh. Throws a
   * `RangeError` for an `index` other than 0, because a mesh owns one body.
   */
  setMeshVelocity(
    mesh: PhysicsMesh,
    velocity: { readonly x: number; readonly y: number; readonly z: number },
    index?: number,
  ): void;
  /** Advances the Rapier world by `delta` seconds (default 1/60) and dispatches its events. */
  step(delta?: number): void;
  /**
   * Stops any internal timer and disposes the native physics world. Removes the components that
   * this controller added, so another world can use the meshes.
   */
  dispose(): void;
}

const IDENTITY = /* @__PURE__ */ new Matrix4();

function positive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/** A radius or height that can be zero, such as the tip of a cylinder. */
function nonnegative(value: unknown, fallback: number): number {
  return value === 0 ? 0 : positive(value, fallback);
}

function requireFirstInstance(index: number): void {
  if (index !== 0)
    throw new RangeError(
      `Instance ${String(index)} does not exist. Instanced physics bodies are not supported.`,
    );
}

/** The triangles of a mesh in its scaled local frame. */
function triangleMeshShape(mesh: PhysicsMesh): CollisionShape {
  const { positions, indices } = mesh.geometry.native;
  const vertices: NativeVector3[] = [];
  for (let i = 0; i + 2 < positions.length; i += 3)
    vertices.push(
      new NativeVector3(
        positions[i] * mesh.scale.x,
        positions[i + 1] * mesh.scale.y,
        positions[i + 2] * mesh.scale.z,
      ),
    );
  return {
    type: "triangle-mesh",
    vertices,
    indices: indices ? Array.from(indices) : vertices.map((_, i) => i),
  };
}

/** The collider of a mesh, or `null` for an unsupported geometry type. */
function inferCollisionShape(mesh: PhysicsMesh): CollisionShape | null {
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
    case "BufferGeometry":
      return triangleMeshShape(mesh);
    default:
      return null;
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
  /** The components that this controller added, so that dispose removes only these. */
  const installed = new Map<Node, readonly [RigidBody, Collider]>();
  let disposed = false;

  function registerBody(
    mesh: PhysicsMesh,
    shape: CollisionShape,
    mass = 0,
    restitution = 0,
  ): void {
    if (disposed) throw new Error("RapierPhysics world has been disposed.");
    const node = mesh.native;
    const parent = mesh.parent;
    parent?.updateWorldMatrix(true, false);
    if (parent && !parent.matrixWorld.equals(IDENTITY))
      throw new Error(
        "RapierPhysics: a mesh below a transformed parent is not supported. Move the mesh to the scene.",
      );
    if (
      !bodies.has(node) &&
      (node.getComponent(RigidBody) || node.getComponent(Collider))
    )
      throw new Error(
        "RapierPhysics: the mesh already has physics components that this world does not own.",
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
    installed.set(node, [body, collider]);
    world.addBody(node);
    bodies.add(node);
    meshes.add(mesh);
  }

  function addMesh(mesh: PhysicsMesh, mass = 0, restitution = 0): void {
    const shape = inferCollisionShape(mesh);
    if (shape === null) {
      console.error(
        `RapierPhysics: Unsupported geometry type: ${mesh.geometry.type}. No body was added. Use a BufferGeometry to collide with the exact triangles.`,
      );
      return;
    }
    registerBody(mesh, shape, mass, restitution);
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
        rows: width + 1,
        columns: depth + 1,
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
    addHeightfield,
    setMeshPosition,
    setMeshVelocity,
    step,
    dispose,
  };
}
