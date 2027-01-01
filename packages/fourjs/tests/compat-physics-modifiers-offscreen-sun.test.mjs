import { describe, expect, it, vi } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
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
import { SunLightNode } from "../src/compat/addons/lights/SunLightNode.js";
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

describe("three/addons/lights/SunLightNode", () => {
  it("compiles the radiance of the light into WGSL and GLSL", () => {
    const light = new DirectionalLight(0xffffff, 2.5);
    const node = new SunLightNode(light);
    expect(SunLightNode.type).toBe("SunLightNode");
    const emit = () => {
      const builder = new NodeMaterialBuilder();
      const direct = node.setupDirect(builder);
      builder.output.color = builder.vec4(direct.build(builder), 1);
      const material = builder.build();
      const code = [
        emitShaderGraphWgsl(material.graph).code,
        emitShaderGraphGlsl(material.graph).fragment,
      ];
      material.dispose();
      return code;
    };
    const [wgsl, glsl] = emit();
    expect(wgsl).toContain("2.5");
    expect(glsl).toContain("2.5");
    light.intensity = 0.75;
    expect(emit()[0]).toContain("0.75");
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

      // A second init message replaces the first scene and its loop.
      globalThis.onmessage({ data: init });
      expect(dispose).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
