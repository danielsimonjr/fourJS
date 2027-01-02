import { afterEach, describe, expect, it } from "vitest";
import { Collider, RigidBody } from "@fourjs/physics";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
} from "../src/compat/geometry.js";
import { Mesh } from "../src/compat/mesh.js";
import { Scene } from "../src/compat/object3d.js";
import { RapierPhysics } from "../src/compat/addons/physics/RapierPhysics.js";
import { createNativePhysicsController } from "../src/compat/addons/physics/native-physics-bridge.js";

const box = () => new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());

const controllers = [
  ["RapierPhysics", RapierPhysics],
  ["native bridge", () => createNativePhysicsController("test")],
] as const;

describe.each(controllers)("%s edge behavior", (_name, create) => {
  let physics: Awaited<ReturnType<typeof create>>;
  afterEach(() => physics.dispose());

  it("re-adds a static mesh and ignores an unknown one", async () => {
    physics = await create();
    const mesh = box();
    physics.addMesh(mesh);
    physics.addMesh(mesh);
    expect(physics.bodies.size).toBe(1);
    const other = box();
    physics.setMeshPosition(other, { x: 1, y: 2, z: 3 });
    physics.setMeshVelocity(other, { x: 1, y: 0, z: 0 });
    expect(other.position.toArray()).toEqual([0, 0, 0]);
  });

  it("reads defaults from scene physics data", async () => {
    physics = await create();
    const scene = new Scene();
    const mesh = box();
    mesh.userData["physics"] = {};
    Object.assign(mesh.geometry.parameters, { width: 0 });
    scene.add(mesh, box());
    physics.addScene(scene);
    expect(physics.bodies.size).toBe(1);
    expect(mesh.native.getComponent(RigidBody)?.type).toBe("static");
  });

  it("uses the default step for a bad delta and stops after dispose", async () => {
    physics = await create();
    const mesh = box();
    mesh.position.y = 5;
    physics.addMesh(mesh, 1);
    physics.step(Number.NaN);
    const fallen = mesh.position.y;
    expect(fallen).toBeLessThan(5);
    physics.dispose();
    physics.step();
    expect(mesh.position.y).toBe(fallen);
    expect(() => physics.addMesh(mesh)).toThrow("disposed");
  });

  it("keeps replaced components on dispose", async () => {
    physics = await create();
    const mesh = box();
    physics.addMesh(mesh);
    const node = mesh.native;
    const collider = node.getComponent(Collider);
    const body = node.getComponent(RigidBody);
    if (!collider || !body) throw new Error("expected components");
    node.removeComponent(collider);
    node.removeComponent(body);
    const ownBody = new RigidBody({ type: "static" });
    const ownCollider = new Collider({ shape: { type: "sphere", radius: 1 } });
    node.addComponent(ownBody);
    node.addComponent(ownCollider);
    physics.dispose();
    expect(node.getComponent(RigidBody)).toBe(ownBody);
    expect(node.getComponent(Collider)).toBe(ownCollider);
  });
});

describe("RapierPhysics triangle meshes", () => {
  it("collides with unindexed triangles", async () => {
    const physics = await RapierPhysics();
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-1, 0, -1, 0, 0, 1, 1, 0, -1]), 3),
    );
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    physics.addMesh(mesh);
    expect(mesh.native.getComponent(Collider)?.shape).toMatchObject({
      type: "triangle-mesh",
      indices: [0, 1, 2],
    });
    physics.dispose();
  });
});
