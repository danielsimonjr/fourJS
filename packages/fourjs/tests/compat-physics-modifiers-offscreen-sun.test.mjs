import { describe, expect, it, vi } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  BoxGeometry,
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
import {
  SunShadowNode,
  sunShadow,
} from "../src/compat/addons/lights/SunShadowNode.js";
import { CSMShadowNode } from "../src/compat/addons/csm/CSMShadowNode.js";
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

describe("three/addons/lights/SunLightNode & SunShadowNode", () => {
  it("compiles SunLightNode direct lighting and SunShadowNode shadow factors into WGSL/GLSL", () => {
    const light = new DirectionalLight(0xfff4d6, 2.5);
    light.position.set(10, 20, 10);
    light.castShadow = true;

    const shadowNode = sunShadow(light);
    expect(SunShadowNode.type).toBe("SunShadowNode");
    expect(shadowNode).toBeInstanceOf(SunShadowNode);

    const target = shadowNode.setupRenderTarget(light.shadow, 1024);
    expect(target.width).toBe(1024);
    expect(target.height).toBe(1024);

    const lightNode = new SunLightNode(light);
    expect(SunLightNode.type).toBe("SunLightNode");
    expect(lightNode.setupShadowNode()).toBeInstanceOf(SunShadowNode);

    const builder = new NodeMaterialBuilder();
    const direct = lightNode.setupDirect(builder);
    const shadow = shadowNode.setupShadow(builder);
    const blurred = shadowNode.vsmPass(shadow, 2);
    builder.output.color = builder.vec4(
      direct.build(builder).multiply(blurred.build(builder)),
      1,
    );
    const material = builder.build();
    expect(emitShaderGraphWgsl(material.graph).code).toContain("@fragment");
    expect(emitShaderGraphGlsl(material.graph).fragment).toContain("void main");

    shadowNode.renderShadow({ renderer: null });
    material.dispose();
    shadowNode.dispose();
  });
});

describe("three/addons/csm/CSMShadowNode", () => {
  it("computes practical/uniform/logarithmic cascade frustum splits and updates shadow cameras", () => {
    const light = new DirectionalLight(0xffffff, 1.5);
    light.position.set(5, 10, 5);
    const camera = new PerspectiveCamera(60, 16 / 9, 0.5, 200);
    camera.position.set(0, 2, 10);
    camera.updateMatrixWorld(true);

    const csm = new CSMShadowNode(light, {
      cascades: 4,
      maxFar: 120,
      mode: "practical",
      lightMargin: 20,
    });
    csm.camera = camera;
    csm.setup();
    expect(csm.breaks).toHaveLength(4);
    expect(csm.breaks[0]).toBeGreaterThan(0);
    expect(csm.breaks[3]).toBeCloseTo(1, 6);
    expect(csm.lights).toHaveLength(4);

    csm.mode = "uniform";
    csm.updateFrustums();
    expect(csm.breaks[0]).toBeCloseTo(0.25, 4);

    csm.mode = "logarithmic";
    csm.updateFrustums();
    expect(csm.breaks[0]).toBeLessThan(0.25);

    csm.mode = "custom";
    csm.customSplitsCallback = (n) =>
      Array.from({ length: n }, (_, i) => (i + 1) / n);
    csm.updateFrustums();
    expect(csm.breaks).toEqual([0.25, 0.5, 0.75, 1]);

    csm.updateBefore({ camera });
    const builder = new NodeMaterialBuilder();
    const factor = csm.build(builder);
    builder.output.color = builder.vec4(factor.build(builder), 0, 0, 1);
    const mat = builder.build();
    expect(emitShaderGraphWgsl(mat.graph).code).toContain("@fragment");
    expect(emitShaderGraphGlsl(mat.graph).fragment).toContain("void main");
    mat.dispose();
    csm.dispose();
    expect(csm.lights).toHaveLength(0);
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
      g.onmessage({ data: { width: 200, height: 100, pixelRatio: 1 } });
      g.onmessage({
        data: { width: 320, height: 180, pixelRatio: 2, path: "./" },
      });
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
});
