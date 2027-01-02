import { describe, expect, it, vi } from "vitest";
import { transformGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { Collider, RigidBody } from "@fourjs/physics";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
} from "../src/compat/three.js";
import { AmmoPhysics } from "../src/compat/addons/physics/AmmoPhysics.js";
import { JoltPhysics } from "../src/compat/addons/physics/JoltPhysics.js";
import { Flow } from "../src/compat/addons/modifiers/CurveModifierGPU.js";
import initJank from "../src/compat/addons/offscreen/jank.js";
import * as offscreenEntry from "../src/compat/addons/offscreen/offscreen.js";
import initOffscreenScene from "../src/compat/addons/offscreen/scene.js";

describe("three/addons physics (AmmoPhysics & JoltPhysics)", () => {
  it("steps falling spheres, teleports, and applies velocity via native @fourjs/physics", async () => {
    const ammo = await AmmoPhysics();
    const jolt = await JoltPhysics();

    try {
      const scene = new Scene();
      const floor = new Mesh(
        new BoxGeometry(20, 1, 20),
        new MeshBasicMaterial(),
      );
      floor.position.set(0, -1, 0);
      floor.userData.physics = { mass: 0, restitution: 0.4 };
      const ball = new Mesh(
        new SphereGeometry(0.5, 8, 8),
        new MeshBasicMaterial(),
      );
      ball.position.set(0, 5, 0);
      ball.userData.physics = { mass: 1, restitution: 0.5 };
      const pillar = new Mesh(
        new CylinderGeometry(0.4, 0.4, 2, 8),
        new MeshBasicMaterial(),
      );
      pillar.position.set(3, 1, 0);
      scene.add(floor, ball, pillar);

      ammo.addScene(scene);
      ammo.addMesh(pillar, 0);
      const cap = new Mesh(
        new CapsuleGeometry(0.3, 1, 4, 8),
        new MeshBasicMaterial(),
      );
      const cone = new Mesh(
        new ConeGeometry(0.5, 1, 8),
        new MeshBasicMaterial(),
      );
      const plane = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
      ammo.addMesh(cap, 0);
      ammo.addMesh(cone, 0);
      ammo.addMesh(plane, 0);
      expect(ammo.bodies.size).toBe(6);

      const startY = ball.position.y;
      for (let i = 0; i < 15; i++) ammo.step(1 / 60);
      expect(ball.position.y).toBeLessThan(startY - 0.1);

      ammo.setMeshPosition(ball, new Vector3(1, 8, -2));
      ammo.setMeshVelocity(ball, new Vector3(0, 2, 0));
      ammo.step(1 / 60);
      expect(ball.position.x).toBeCloseTo(1, 1);
      expect(ball.position.y).toBeGreaterThan(7.9);

      // Re-registering an existing mesh replaces its body cleanly.
      ammo.addMesh(ball, 2, 0.2);
      expect(ammo.bodies.size).toBe(6);

      // JoltPhysics shares the same native rigid-body contract.
      const joltBox = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshBasicMaterial(),
      );
      joltBox.position.set(0, 4, 0);
      jolt.addMesh(joltBox, 1, 0.3);
      for (let i = 0; i < 12; i++) jolt.step(1 / 60);
      expect(joltBox.position.y).toBeLessThan(3.9);
      jolt.setMeshPosition(joltBox, { x: 0, y: 10, z: 0 });
      jolt.setMeshVelocity(joltBox, { x: 1, y: 0, z: 0 });
      jolt.step(1 / 60);
      expect(joltBox.position.x).toBeGreaterThan(0);

      // Unknown meshes are ignored safely by position/velocity setters.
      const unregistered = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshBasicMaterial(),
      );
      jolt.setMeshPosition(unregistered, { x: 9, y: 9, z: 9 });
      jolt.setMeshVelocity(unregistered, { x: 9, y: 9, z: 9 });
    } finally {
      ammo.dispose();
      ammo.dispose();
      jolt.dispose();
    }

    expect(() =>
      ammo.addMesh(
        new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()),
        1,
      ),
    ).toThrow(/disposed/i);
  });
});

describe("native physics bridge colliders", () => {
  function slab() {
    // Spans x 2..4, y -0.5..0.5 and z -1..1, so its centre is (3, 0, 0).
    const geometry = new BufferGeometry();
    const corners = [];
    for (const x of [2, 4])
      for (const y of [-0.5, 0.5])
        for (const z of [-1, 1]) corners.push(x, y, z);
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(corners), 3),
    );
    geometry.setIndex([0, 1, 2, 5, 6, 7]);
    return new Mesh(geometry, new MeshBasicMaterial());
  }

  it("puts the collider at the centre of off-centre geometry", async () => {
    const physics = await AmmoPhysics();
    try {
      const mesh = slab();
      mesh.scale.set(2, 1, 1);
      physics.addMesh(mesh, 0);
      const drop = (x) => {
        const ball = new Mesh(
          new SphereGeometry(0.25, 8, 8),
          new MeshBasicMaterial(),
        );
        ball.position.set(x, 2, 0);
        physics.addMesh(ball, 1);
        return ball;
      };
      const over = drop(6); // the scaled slab spans x 4..8
      const beside = drop(0); // empty space at the mesh origin
      for (let i = 0; i < 120; i++) physics.step(1 / 60);
      expect(over.position.y).toBeCloseTo(0.75, 1);
      expect(beside.position.y).toBeLessThan(-5);
    } finally {
      physics.dispose();
    }
  });

  it("keeps zero radii and heights and reads the capsule height", async () => {
    const physics = await AmmoPhysics();
    try {
      const shape = (geometry) => {
        const mesh = new Mesh(geometry, new MeshBasicMaterial());
        physics.addMesh(mesh);
        return mesh.native.getComponent(Collider).shape;
      };
      expect(shape(new CylinderGeometry(0, 0.2, 1))).toMatchObject({
        type: "cylinder",
        radius: 0.2,
      });
      expect(shape(new CapsuleGeometry(0.5, 4))).toMatchObject({
        type: "capsule",
        halfHeight: 2,
      });
      expect(shape(new CapsuleGeometry(0.5, 0))).toMatchObject({
        type: "sphere",
        radius: 0.5,
      });
    } finally {
      physics.dispose();
    }
  });

  it("moves static meshes, clears velocity, sends events and rejects foreign bodies", async () => {
    const physics = await AmmoPhysics();
    const other = await JoltPhysics();
    try {
      const floor = new Mesh(new BoxGeometry(4, 1, 4), new MeshBasicMaterial());
      const ball = new Mesh(new SphereGeometry(0.5), new MeshBasicMaterial());
      ball.position.y = 1.5;
      physics.addMesh(floor);
      physics.addMesh(ball, 1);
      const hits = vi.fn();
      ball.native.getComponent(RigidBody).on("collisionstart", hits);
      for (let i = 0; i < 60; i++) physics.step(1 / 60);
      expect(hits).toHaveBeenCalled();

      physics.setMeshPosition(floor, { x: 0, y: -3, z: 0 });
      expect(floor.position.y).toBe(-3);
      physics.setMeshVelocity(ball, { x: 0, y: -50, z: 0 });
      physics.setMeshPosition(ball, { x: 0, y: 9, z: 0 });
      physics.step(1 / 60);
      expect(ball.position.y).toBeGreaterThan(8.9);

      expect(() => other.addMesh(ball, 1)).toThrow(/does not own/);
      const group = new Scene();
      const nested = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshBasicMaterial(),
      );
      group.add(nested);
      other.addMesh(nested, 1);
      group.position.x = 10;
      expect(() => other.addMesh(nested, 1)).toThrow(/transformed parent/);
      expect(other.bodies.size).toBe(1);
      expect(physics.bodies.has(ball.native)).toBe(true);
    } finally {
      physics.dispose();
      other.dispose();
    }
  });

  it("releases its components on dispose, so another world can use the mesh", async () => {
    const first = await AmmoPhysics();
    const ball = new Mesh(new SphereGeometry(0.5), new MeshBasicMaterial());
    const replaced = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial(),
    );
    ball.position.y = 5;
    first.addMesh(ball, 1);
    first.addMesh(replaced);
    // The application puts its own collider in place of the one of the bridge.
    const ownCollider = new Collider({ shape: { type: "sphere", radius: 2 } });
    replaced.native.removeComponent(replaced.native.getComponent(Collider));
    replaced.native.addComponent(ownCollider);

    first.dispose();
    first.dispose();
    expect(ball.native.getComponent(RigidBody)).toBeUndefined();
    expect(ball.native.getComponent(Collider)).toBeUndefined();
    expect(replaced.native.getComponent(RigidBody)).toBeUndefined();
    expect(replaced.native.getComponent(Collider)).toBe(ownCollider);

    const second = await JoltPhysics();
    second.addMesh(ball, 1);
    for (let i = 0; i < 10; i++) second.step(1 / 60);
    expect(ball.position.y).toBeLessThan(5);
    expect(() => second.addMesh(replaced)).toThrow(/does not own/);
    second.dispose();
  });

  it.each([
    ["body", RigidBody, () => new RigidBody({ type: "static" })],
    [
      "collider",
      Collider,
      () => new Collider({ shape: { type: "sphere", radius: 2 } }),
    ],
  ])(
    "preserves a replacement %s when mesh registration fails",
    async (_, Component, makeReplacement) => {
      const physics = await AmmoPhysics();
      try {
        const mesh = new Mesh(
          new BoxGeometry(1, 1, 1),
          new MeshBasicMaterial(),
        );
        physics.addMesh(mesh, 1);
        const node = mesh.native;
        const replacement = makeReplacement();
        node.removeComponent(node.getComponent(Component));
        node.addComponent(replacement);

        expect(() => physics.addMesh(mesh, 2)).toThrow(/does not own/);
        expect(node.getComponent(Component)).toBe(replacement);
        expect(physics.bodies.has(node)).toBe(true);
        expect(node.transformAuthority).toBe("physics");
      } finally {
        physics.dispose();
      }
    },
  );

  it("refuses an instance index that has no body", async () => {
    const physics = await JoltPhysics();
    try {
      const mesh = slab();
      physics.addMesh(mesh, 1);
      const at = { x: 1, y: 2, z: 3 };
      expect(() => physics.setMeshPosition(mesh, at, 1)).toThrow(RangeError);
      expect(() => physics.setMeshVelocity(mesh, at, 1)).toThrow(RangeError);
      physics.setMeshPosition(mesh, at, 0);
      physics.step(1 / 600);
      expect(mesh.position.x).toBeCloseTo(1, 3);
    } finally {
      physics.dispose();
    }
  });
});

describe("three/addons/modifiers/CurveModifierGPU", () => {
  it("bends a mesh along a CatmullRomCurve3 and advances with moveAlongCurve", () => {
    const source = new Mesh(
      new BoxGeometry(2, 0.5, 0.5, 8, 1, 1),
      new MeshStandardMaterial(),
    );
    const flow = new Flow(source, 2);
    expect(flow.object3D).not.toBe(source);

    const curve = new CatmullRomCurve3([
      new Vector3(0, 0, 0),
      new Vector3(4, 2, 0),
      new Vector3(8, 0, 4),
    ]);
    flow.updateCurve(0, curve);
    const first = Array.from(
      flow.object3D.geometry.getAttribute("position").array,
    );

    flow.moveAlongCurve(0.25);
    const moved = Array.from(
      flow.object3D.geometry.getAttribute("position").array,
    );
    expect(moved).not.toEqual(first);

    // Non-active curve index stores the curve without throwing.
    flow.updateCurve(1, curve);
    expect(() => flow.updateCurve(-1, curve)).toThrow(RangeError);
    flow.dispose();
  });
});

describe("CurveModifierGPU hierarchy and wrapping", () => {
  const ring = () =>
    new CatmullRomCurve3(
      [
        new Vector3(4, 0, 0),
        new Vector3(0, 0, 4),
        new Vector3(-4, 0, 0),
        new Vector3(0, 0, -4),
      ],
      true,
    );
  const positions = (mesh) =>
    Array.from(mesh.geometry.getAttribute("position").array);
  const expectClose = (actual, expected) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 4));
  };

  it("wraps in both directions and keeps one output geometry", () => {
    for (const curve of [
      ring(),
      new CatmullRomCurve3([
        new Vector3(0, 0, 0),
        new Vector3(3, 1, 0),
        new Vector3(6, 0, 2),
      ]),
    ]) {
      const flow = new Flow(
        new Mesh(new BoxGeometry(1, 0.2, 0.2, 4), new MeshBasicMaterial()),
      );
      flow.updateCurve(0, curve);
      const start = positions(flow.object3D);
      const { geometry } = flow.object3D;
      flow.moveAlongCurve(0.3);
      expect(positions(flow.object3D)).not.toEqual(start);
      flow.moveAlongCurve(0.7);
      expectClose(positions(flow.object3D), start);
      flow.moveAlongCurve(-1);
      expectClose(positions(flow.object3D), start);
      expect(flow.object3D.geometry).toBe(geometry);
      flow.object3D.syncResources();
      expect(flow.object3D.native.geometry).toBe(geometry.native);
      flow.dispose();
    }
  });

  it("moves every morph target, not only the first", () => {
    const morphed = () => {
      const box = new BoxGeometry(1, 0.2, 0.2, 4);
      const { native } = box;
      const raised = (dy) =>
        native.positions.map((v, i) => v + (i % 3 === 1 ? dy : 0));
      const tangents = new Float32Array(native.positions.length);
      for (let i = 0; i < tangents.length; i += 3) tangents[i] = 1;
      native.tangents = new Float32Array((tangents.length / 3) * 4).map(
        (_, i) => (i % 4 === 0 || i % 4 === 3 ? 1 : 0),
      );
      native.positions1 = raised(0.1);
      native.extraMorphTargets = [0.2, 0.3].map((dy) => ({
        positions: raised(dy),
        normals: native.normals.slice(),
        tangents: tangents.slice(),
      }));
      return new Flow(new Mesh(box, new MeshBasicMaterial()));
    };
    const extras = (flow) => flow.object3D.geometry.native.extraMorphTargets;
    const moved = morphed();
    moved.updateCurve(0, ring());
    const start = extras(moved).map((target) => target.positions.slice());
    moved.moveAlongCurve(0.3);

    // A flow that starts at the same offset gives the expected poses.
    const expected = morphed();
    expected.moveAlongCurve(0.3);
    expected.updateCurve(0, ring());
    expect(extras(moved)).toHaveLength(2);
    extras(moved).forEach((target, i) => {
      expect(target.positions).not.toEqual(start[i]);
      for (const key of ["positions", "normals", "tangents"])
        expectClose(
          Array.from(target[key]),
          Array.from(extras(expected)[i][key]),
        );
    });
    moved.dispose();
    expected.dispose();
  });

  it("deforms child meshes in the space of the root", () => {
    // The child offset puts its vertices where the vertices of `plain` are.
    const root = new Mesh(
      new BoxGeometry(1, 0.2, 0.2),
      new MeshBasicMaterial(),
    );
    const child = new Mesh(
      new BoxGeometry(1, 0.2, 0.2),
      new MeshBasicMaterial(),
    );
    child.position.set(2, 0.5, 0);
    child.scale.set(2, 1, 1);
    root.add(child);
    const moved = new BufferGeometry(
      transformGeometry(
        new BoxGeometry(2, 0.2, 0.2).native,
        new Matrix4().setPosition(2, 0.5, 0),
      ),
    );
    const plain = new Flow(new Mesh(moved, new MeshBasicMaterial()));
    const flow = new Flow(root);
    plain.updateCurve(0, ring());
    flow.updateCurve(0, ring());
    const bent = flow.object3D.children[0];
    bent.updateMatrix();
    const world = positions(bent);
    const point = new Vector3();
    for (let i = 0; i < world.length; i += 3) {
      point.fromArray(world, i).applyMatrix4(bent.matrix);
      point.toArray(world, i);
    }
    expectClose(world, positions(plain.object3D));
    flow.dispose();
    plain.dispose();
  });

  it("uses the vectors that a custom curve returns", () => {
    const line = {
      getLength: () => 10,
      getPointAt: (u) => new Vector3(0, 0, 10 * u),
      getTangentAt: () => new Vector3(0, 0, 1),
    };
    const flow = new Flow(
      new Mesh(new BoxGeometry(1, 0.2, 0.2), new MeshBasicMaterial()),
    );
    flow.updateCurve(0, line);
    flow.moveAlongCurve(0.5);
    const z = positions(flow.object3D).filter((_, i) => i % 3 === 2);
    expect(Math.min(...z)).toBeCloseTo(4.5, 4);
    expect(Math.max(...z)).toBeCloseTo(5.5, 4);
    flow.dispose();
  });
});

describe("three/addons/offscreen/*", () => {
  it("runs jank helper, wires worker offscreen entry, and initializes offscreen scene", async () => {
    expect(Object.keys(offscreenEntry)).toEqual([]);

    const handle = initJank({
      intervalMs: 50,
      iterations: 10,
      autoStart: true,
    });
    expect(typeof handle.step).toBe("function");
    expect(handle.step()).toBeTypeOf("number");
    handle.dispose();

    const g = globalThis;
    const prevOnMessage = g.onmessage;
    try {
      g.onmessage = null;
      vi.resetModules();
      await import("../src/compat/addons/offscreen/offscreen.js");
      expect(typeof g.onmessage).toBe("function");
      g.onmessage({ data: null });
      // A message without the transferred canvas is not an init message.
      g.onmessage({ data: { width: 200, height: 100, pixelRatio: 1 } });
    } finally {
      if (prevOnMessage === undefined) delete g.onmessage;
      else g.onmessage = prevOnMessage;
    }

    const sceneHandle = initOffscreenScene({
      canvas: null,
      width: 320,
      height: 180,
      pixelRatio: 2,
      path: "./",
    });
    expect(sceneHandle.renderer).toBeNull();
    expect(sceneHandle.scene).toBeInstanceOf(Scene);
    expect(sceneHandle.group).toBeInstanceOf(Group);
    expect(sceneHandle.camera).toBeInstanceOf(PerspectiveCamera);
    expect(sceneHandle.camera.aspect).toBeCloseTo(320 / 180, 5);
    sceneHandle.step(0.016);
    expect(sceneHandle.group.rotation.y).toBeGreaterThan(0);
    sceneHandle.resize(640, 360);
    expect(sceneHandle.camera.aspect).toBeCloseTo(640 / 360, 5);
    sceneHandle.dispose();
  });

  it("draws every animation frame to the canvas that the worker receives", async () => {
    const surface = { width: 1, height: 1, getContext: () => null };
    const frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("onmessage", null);
    // Stub only the device boundary of the modules that the worker loads.
    vi.resetModules();
    const { WebglRenderer } = await import("@fourjs/render-webgl");
    const device = WebglRenderer.prototype;
    const initialize = vi.spyOn(device, "initialize").mockResolvedValue();
    vi.spyOn(device, "initialized", "get").mockReturnValue(true);
    vi.spyOn(device, "capabilities", "get").mockReturnValue({});
    const resize = vi.spyOn(device, "resize").mockImplementation((w, h) => {
      surface.width = w;
      surface.height = h;
    });
    const draw = vi.spyOn(device, "render").mockImplementation(() => {});
    vi.spyOn(device, "renderEffect").mockImplementation(() => {});
    const dispose = vi.spyOn(device, "dispose").mockImplementation(() => {});
    try {
      await import("../src/compat/addons/offscreen/offscreen.js");
      const init = { drawingSurface: surface, width: 320, height: 180 };
      globalThis.onmessage({ data: { ...init, pixelRatio: 2, path: "./" } });
      expect(initialize.mock.calls[0][0].canvas).toBe(surface);
      expect(resize).toHaveBeenLastCalledWith(640, 360);

      const pose = () => {
        const root = draw.mock.lastCall[0];
        const spun = root.children.find((c) => c.children.length === 6);
        return spun.transform.rotation.clone();
      };
      frames.shift()(0);
      expect(draw).toHaveBeenCalledTimes(1);
      const first = pose();
      frames.shift()(500);
      expect(draw).toHaveBeenCalledTimes(2);
      expect(pose()).not.toEqual(first);

      // The r187 argument order reaches the same renderer.
      const { default: init187 } =
        await import("../src/compat/addons/offscreen/scene.js");
      const direct = init187(surface, 100, 50, 3, "./");
      expect(direct.renderer.domElement).toBe(surface);
      expect(direct.pixelRatio).toBe(3);
      expect(direct.camera.aspect).toBe(2);
      expect(resize).toHaveBeenLastCalledWith(300, 150);
      direct.dispose();
      dispose.mockClear();

      // A second init message replaces the first scene and its loop.
      globalThis.onmessage({ data: init });
      expect(dispose).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
