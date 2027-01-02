import { describe, expect, it, vi } from "vitest";
import { Collider, RigidBody } from "@fourjs/physics";
import { HTMLTexture } from "@fourjs/render";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  SphericalHarmonics3,
  Vector3,
} from "../src/compat/three.js";
import { InteractionManager } from "../src/compat/addons/interaction/InteractionManager.js";
import { LightProbeGrid } from "../src/compat/addons/lighting/LightProbeGrid.js";
import { LightProbeGridWebGL } from "../src/compat/addons/lighting/LightProbeGridWebGL.js";
import {
  replaceSunLights,
  restoreSunLights,
} from "../src/compat/addons/lighting/LightProbeGridUtils.js";
import { LightProbeGridHelper } from "../src/compat/addons/helpers/LightProbeGridHelper.js";
import { LightProbeGridHelperWebGL } from "../src/compat/addons/helpers/LightProbeGridHelperWebGL.js";
import { RectAreaLightUniformsLib } from "../src/compat/addons/lights/RectAreaLightUniformsLib.js";
import { RectAreaLightTexturesLib } from "../src/compat/addons/lights/RectAreaLightTexturesLib.js";
import { SunLight } from "../src/compat/addons/lights/SunLight.js";
import { SunLightShadow } from "../src/compat/addons/lights/SunLightShadow.js";
import { RapierPhysics } from "../src/compat/addons/physics/RapierPhysics.js";
import { RapierHelper } from "../src/compat/addons/helpers/RapierHelper.js";

/** Distance from y = 10 down to the first collider below `(x, z)`. */
function dropDistance(physics, x, z) {
  const hits = physics.world.raycast({
    origin: { x, y: 10, z },
    direction: { x: 0, y: -1, z: 0 },
    maxDistance: 20,
  });
  return hits[0]?.distance;
}

describe("compat lighting, physics, and interaction add-ons", () => {
  it("keeps sun-light children and sibling order during a bake and restore", () => {
    const scene = new Scene();
    const before = new Mesh();
    const after = new Mesh();
    const sun = new SunLight();
    const child = new Mesh();
    sun.position.set(2, 3, 4);
    child.position.set(1, 1, 1);
    sun.add(child);
    scene.add(before, sun, after);
    const entries = replaceSunLights(scene);
    const replacement = entries[0].directionalLight;
    try {
      expect(scene.children).toEqual([before, replacement, after]);
      expect(replacement.children).toEqual([child]);
      expect(child.getWorldPosition(new Vector3()).toArray()).toEqual([
        3, 4, 5,
      ]);
    } finally {
      restoreSunLights(entries);
    }
    expect(scene.children).toEqual([before, sun, after]);
    expect(sun.children).toEqual([child]);
    sun.dispose();
  });

  it("projects HTMLTexture meshes onto CSS viewport via InteractionManager", () => {
    const element = {
      offsetWidth: 200,
      offsetHeight: 100,
      parentElement: {
        width: 800,
        height: 400,
        requestPaint() {},
        captureElementImage() {},
        getElementImageDefaultSize() {
          return { width: 200, height: 100 };
        },
        addEventListener() {},
        removeEventListener() {},
      },
      style: {
        position: "",
        left: "",
        top: "",
        transform: "",
        transformOrigin: "",
      },
    };
    const texture = new HTMLTexture(element);
    const mesh = new Mesh(new BoxGeometry(2, 1, 0.2), new MeshBasicMaterial());
    mesh.native.material.map = texture;
    mesh.position.set(0, 0, -4);

    const camera = new PerspectiveCamera(60, 2, 0.1, 100);
    const canvas = { clientWidth: 800, clientHeight: 400 };

    const manager = new InteractionManager();
    expect(manager.add(mesh)).toBe(manager);
    expect(manager.connect(canvas, camera)).toBe(manager);
    manager.update();

    expect(element.style.position).toBe("absolute");
    expect(element.style.transformOrigin).toBe("0 0");
    expect(element.style.transform).toMatch(/^matrix3d\(/);

    const beforeRemove = element.style.transform;
    mesh.position.set(1, 0, -4);
    expect(manager.remove(mesh)).toBe(manager);
    manager.update();
    expect(element.style.transform).toBe(beforeRemove);

    manager.disconnect();
    mesh.dispose();
    texture.dispose();
  });

  it("creates LightProbeGrid, LightProbeGridWebGL, and helpers backed by native SH grids", async () => {
    const grid = new LightProbeGrid(4, 2, 6, 2, 2, 3);
    expect(grid.isLightProbeGrid).toBe(true);
    expect(grid.width).toBe(4);
    expect(grid.height).toBe(2);
    expect(grid.depth).toBe(6);
    expect(grid.resolution).toEqual({ x: 2, y: 2, z: 3 });
    grid.intensity = 1.5;
    expect(grid.intensity).toBe(1.5);
    grid.priority = 2;
    expect(grid.priority).toBe(2);
    expect(grid.coefficients.length).toBe(2 * 2 * 3 * 27);
    await grid.bake({}, new Scene(), { count: 0 });

    grid.position.set(10, 0, 0);
    grid.updateBoundingBox();
    expect(grid.boundingBox.min.x).toBeCloseTo(8, 5);
    expect(grid.boundingBox.max.x).toBeCloseTo(12, 5);
    expect(grid.boundingBox.min.y).toBeCloseTo(-1, 5);
    expect(grid.boundingBox.max.y).toBeCloseTo(1, 5);
    expect(grid.boundingBox.min.z).toBeCloseTo(-3, 5);
    expect(grid.boundingBox.max.z).toBeCloseTo(3, 5);

    const pos = grid.getProbePosition(0, 0, 0, new Vector3());
    expect(pos.x).toBeCloseTo(9, 5);
    expect(pos.y).toBeCloseTo(-0.5, 5);
    expect(pos.z).toBeCloseTo(-2, 5);

    const sh = new SphericalHarmonics3();
    sh.coefficients[0].set(1, 0.5, 0.25);
    grid.native.setProbe(0, 0, 0, sh);

    const helper = new LightProbeGridHelper(grid, 0.1);
    expect(helper.grid).toBe(grid);
    expect(helper.radius).toBe(0.1);
    expect(helper.update()).toBe(helper);
    expect(helper.native.geometry.positions.length).toBe(2 * 2 * 3 * 18);
    expect(helper.native.geometry.colors.length).toBe(2 * 2 * 3 * 24);
    helper.dispose();

    const webglGrid = new LightProbeGridWebGL(2, 2, 2, 1, 1, 1);
    expect(webglGrid.isLightProbeGrid).toBe(true);
    const webglHelper = new LightProbeGridHelperWebGL(webglGrid, 0.2);
    expect(webglHelper.update()).toBe(webglHelper);
    webglHelper.dispose();
    webglGrid.dispose();
    grid.dispose();
  });

  it("constructs SunLight, SunLightShadow, and replaces/restores sun lights cleanly", () => {
    const sun = new SunLight(0xfff4d6, 2.5);
    expect(sun.isSunLight).toBe(true);
    expect(sun.type).toBe("SunLight");
    expect(sun.intensity).toBeCloseTo(2.5, 5);
    expect(sun.shadow).toBeInstanceOf(SunLightShadow);

    sun.position.set(10, 20, 5);
    sun.target.position.set(0, 0, 0);
    sun.shadow.updateMatrices(sun);
    const cam = sun.shadow.getCamera();
    const frustum = sun.shadow.getFrustum();
    const matrix = sun.shadow.getMatrix();
    expect(cam.isOrthographicCamera).toBe(true);
    expect(frustum.planes.length).toBe(6);
    expect(matrix.elements.every(Number.isFinite)).toBe(true);

    const copy = new SunLight().copy(sun);
    expect(copy.intensity).toBeCloseTo(2.5, 5);
    expect(copy.color.getHex()).toBe(new Color(0xfff4d6).getHex());
    expect(copy.toJSON().object.type).toBe("SunLight");

    const scene = new Scene();
    scene.add(sun);
    scene.add(sun.target);
    const replaced = replaceSunLights(scene);
    expect(replaced.length).toBe(1);
    expect(scene.children.includes(sun)).toBe(false);
    const replacement = scene.children.find(
      (child) => child instanceof DirectionalLight && !("isSunLight" in child),
    );
    expect(replacement).toBeDefined();
    expect(replacement.intensity).toBeCloseTo(2.5, 5);

    restoreSunLights(replaced);
    expect(scene.children.includes(sun)).toBe(true);
    expect(scene.children.includes(replacement)).toBe(false);

    copy.dispose();
    sun.dispose();
  });

  it("accepts the area-light setup calls and refuses to hand out LTC tables", () => {
    expect(RectAreaLightUniformsLib.init()).toBeUndefined();
    const textures = RectAreaLightTexturesLib.init();
    expect(textures).toBe(RectAreaLightTexturesLib);
    for (const name of [
      "LTC_HALF_1",
      "LTC_HALF_2",
      "LTC_FLOAT_1",
      "LTC_FLOAT_2",
    ])
      expect(() => textures[name]).toThrow(`${name} is not available`);
  });

  it("dispatches dispose from a probe grid and leaves it attached", () => {
    const scene = new Scene();
    const grid = new LightProbeGrid(1, 1, 1, 1, 1, 1);
    scene.add(grid);
    let disposed = 0;
    grid.addEventListener("dispose", () => disposed++);
    grid.dispose();
    expect(disposed).toBe(1);
    expect(grid.parent).toBe(scene);
    expect(grid.coefficients.length).toBe(27);
  });

  it("collides with the exact triangles of a BufferGeometry", async () => {
    const physics = await RapierPhysics();
    // One triangle, far from the origin, covering half of its bounds.
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([10, 1, 0, 10, 1, 4, 14, 1, 0]), 3),
    );
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    mesh.scale.set(2, 1, 1);
    physics.addMesh(mesh);
    physics.step(1 / 60);
    const distance = dropDistance(physics, 21, 1);
    expect(distance).toBeCloseTo(9, 4);
    // Inside the bounds but outside the triangle.
    expect(dropDistance(physics, 27, 3.5)).toBeUndefined();
    physics.dispose();
  });

  it("reports an unsupported geometry and adds no body", async () => {
    const physics = await RapierPhysics();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const plane = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
    physics.addMesh(plane, 1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("Unsupported geometry type: PlaneGeometry"),
    );
    expect(physics.bodies.size).toBe(0);
    expect(plane.native.transformAuthority).not.toBe("physics");
    error.mockRestore();
    physics.dispose();
  });

  it("uses the capsule height and the r187 height-field axis order", async () => {
    const physics = await RapierPhysics();
    const capsule = new Mesh(
      new CapsuleGeometry(0.5, 4, 4, 8),
      new MeshBasicMaterial(),
    );
    capsule.position.set(20, 0, 0);
    physics.addMesh(capsule);
    const terrain = new Mesh(new PlaneGeometry(4, 4), new MeshBasicMaterial());
    // width 2, depth 1: three samples along Z for each of two X columns.
    physics.addHeightfield(
      terrain,
      2,
      1,
      [0, 1, 2, 0, 1, 2],
      new Vector3(4, 1, 4),
    );
    physics.step(1 / 60);
    // Half height 2 plus radius 0.5.
    expect(dropDistance(physics, 20, 0)).toBeCloseTo(7.5, 4);
    for (const x of [-1, 1])
      expect(dropDistance(physics, x, 1)).toBeCloseTo(8.5, 4);
    physics.dispose();
  });

  it("keeps zero sizes, moves static meshes, sends events and refuses foreign bodies", async () => {
    const physics = await RapierPhysics();
    const other = await RapierPhysics();
    const add = (geometry, mass) => {
      const mesh = new Mesh(geometry, new MeshBasicMaterial());
      mesh.position.x = 50;
      physics.addMesh(mesh, mass);
      return mesh.native.getComponent(Collider).shape;
    };
    expect(add(new CylinderGeometry(0, 0.2, 1))).toMatchObject({ radius: 0.2 });
    expect(add(new CapsuleGeometry(0.5, 0))).toMatchObject({ type: "sphere" });

    const floor = new Mesh(new BoxGeometry(4, 1, 4), new MeshBasicMaterial());
    const ball = new Mesh(new SphereGeometry(0.5), new MeshBasicMaterial());
    ball.position.y = 1.5;
    physics.addMesh(floor);
    physics.addMesh(ball, 1);
    const started = vi.fn();
    ball.native.getComponent(RigidBody).on("collisionstart", started);
    for (let i = 0; i < 60; i++) physics.step(1 / 60);
    expect(started).toHaveBeenCalled();
    physics.setMeshPosition(floor, new Vector3(0, -3, 0));
    expect(floor.position.y).toBe(-3);

    expect(() => other.addMesh(ball, 1)).toThrow(/does not own/);
    const group = new Scene();
    const nested = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    group.add(nested);
    other.addMesh(nested, 1);
    group.position.x = 10;
    expect(() => other.addMesh(nested, 1)).toThrow(/transformed parent/);
    expect(other.bodies.size).toBe(1);
    physics.dispose();
    other.dispose();
  });

  it("releases its components on dispose, so another world can use the mesh", async () => {
    const first = await RapierPhysics();
    const ball = new Mesh(new SphereGeometry(0.5), new MeshBasicMaterial());
    const replaced = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial(),
    );
    ball.position.y = 5;
    first.addMesh(ball, 1);
    first.addMesh(replaced);
    // The application puts its own collider in place of the one of the controller.
    const ownCollider = new Collider({ shape: { type: "sphere", radius: 2 } });
    replaced.native.removeComponent(replaced.native.getComponent(Collider));
    replaced.native.addComponent(ownCollider);

    first.dispose();
    first.dispose();
    expect(ball.native.getComponent(RigidBody)).toBeUndefined();
    expect(ball.native.getComponent(Collider)).toBeUndefined();
    expect(replaced.native.getComponent(RigidBody)).toBeUndefined();
    expect(replaced.native.getComponent(Collider)).toBe(ownCollider);

    const second = await RapierPhysics();
    second.addMesh(ball, 1);
    for (let i = 0; i < 10; i++) second.step(1 / 60);
    expect(ball.position.y).toBeLessThan(5);
    expect(() => second.addMesh(replaced)).toThrow(/does not own/);
    second.dispose();
  });

  it("clears velocity on a teleport and rejects instance indices", async () => {
    const physics = await RapierPhysics();
    const ball = new Mesh(new SphereGeometry(0.5), new MeshBasicMaterial());
    physics.addMesh(ball, 1);
    physics.setMeshVelocity(ball, new Vector3(30, 0, 0));
    physics.step(1 / 60);
    expect(ball.position.x).toBeGreaterThan(0.4);
    physics.setMeshPosition(ball, new Vector3(5, 0, 0));
    physics.step(1 / 60);
    expect(ball.position.x).toBeCloseTo(5, 5);
    expect(() => physics.setMeshPosition(ball, new Vector3(), 1)).toThrow(
      RangeError,
    );
    expect(() => physics.setMeshVelocity(ball, new Vector3(), 2)).toThrow(
      RangeError,
    );
    physics.dispose();
  });

  it("simulates rigid bodies with native RapierPhysics and renders wireframes via RapierHelper", async () => {
    const physics = await RapierPhysics();
    const scene = new Scene();

    const floor = new Mesh(new BoxGeometry(10, 1, 10), new MeshBasicMaterial());
    floor.position.set(0, -0.5, 0);
    floor.userData.physics = { mass: 0 };

    const ball = new Mesh(
      new SphereGeometry(0.5, 12, 8),
      new MeshBasicMaterial(),
    );
    ball.position.set(0, 4, 0);
    ball.userData.physics = { mass: 1, restitution: 0.4 };

    scene.add(floor, ball);
    physics.addScene(scene);

    const helper = new RapierHelper(physics);
    helper.update();
    expect(helper.native.geometry.positions.length).toBeGreaterThan(0);

    const startY = ball.position.y;
    for (let i = 0; i < 30; i++) {
      physics.step(1 / 60);
    }
    expect(ball.position.y).toBeLessThan(startY - 0.5);

    physics.setMeshPosition(ball, new Vector3(1, 3, -2));
    physics.setMeshVelocity(ball, new Vector3(0, 0, 0));
    physics.step(1 / 60);
    expect(ball.position.x).toBeCloseTo(1, 1);
    expect(ball.position.z).toBeCloseTo(-2, 1);

    const cyl = new Mesh(
      new CylinderGeometry(0.4, 0.4, 1, 8),
      new MeshBasicMaterial(),
    );
    const cap = new Mesh(
      new CapsuleGeometry(0.3, 0.6, 4, 8),
      new MeshBasicMaterial(),
    );
    const cone = new Mesh(new ConeGeometry(0.4, 1, 8), new MeshBasicMaterial());
    const terrain = new Mesh(new PlaneGeometry(4, 4), new MeshBasicMaterial());
    physics.addMesh(cyl, 1, 0.2);
    physics.addMesh(cap, 1, 0.2);
    physics.addMesh(cone, 1, 0.2);
    physics.addHeightfield(
      terrain,
      1,
      1,
      [0, 0.2, 0.1, 0.3],
      new Vector3(4, 1, 4),
    );
    // Re-adding replaces previous body/collider cleanly.
    physics.addMesh(ball, 1, 0.4);

    const sceneHelper = new RapierHelper(scene);
    sceneHelper.update();
    expect(sceneHelper.native.geometry.positions.length).toBeGreaterThan(0);
    sceneHelper.dispose();

    helper.update();
    expect(helper.native.geometry.positions.length).toBeGreaterThan(0);
    helper.dispose();
    physics.dispose();
    physics.dispose();
  });

  it("refuses to register again over a replaced collider and keeps it", async () => {
    const physics = await RapierPhysics();
    try {
      const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
      physics.addMesh(mesh, 1);
      const node = mesh.native;
      const replacement = new Collider({
        shape: { type: "sphere", radius: 2 },
      });
      node.removeComponent(node.getComponent(Collider));
      node.addComponent(replacement);
      expect(() => physics.addMesh(mesh, 2)).toThrow(/does not own/);
      expect(node.getComponent(Collider)).toBe(replacement);
      expect(node.getComponent(RigidBody)).toBeDefined();
      expect(node.transformAuthority).toBe("physics");
    } finally {
      physics.dispose();
    }
  });
});
