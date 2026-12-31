import { describe, expect, it } from "vitest";
import { HTMLTexture } from "@fourjs/render";
import {
  BoxGeometry,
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

describe("compat lighting, physics, and interaction add-ons", () => {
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

  it("initializes RectAreaLightUniformsLib and RectAreaLightTexturesLib idempotently", () => {
    const uniformsFirst = RectAreaLightUniformsLib.init();
    const uniformsSecond = RectAreaLightUniformsLib.init();
    expect(uniformsFirst).toBe(uniformsSecond);
    expect(uniformsFirst.LTC_FLOAT_1.width).toBe(64);
    expect(uniformsFirst.LTC_FLOAT_2.height).toBe(64);

    const texturesFirst = RectAreaLightTexturesLib.init();
    const texturesSecond = RectAreaLightTexturesLib.init();
    expect(texturesFirst).toBe(texturesSecond);
    expect(texturesFirst.LTC_1).toBeDefined();
    expect(texturesFirst.LTC_2).toBeDefined();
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
    const plane = new Mesh(new PlaneGeometry(2, 2), new MeshBasicMaterial());
    const terrain = new Mesh(new PlaneGeometry(4, 4), new MeshBasicMaterial());
    physics.addMesh(cyl, 1, 0.2);
    physics.addMesh(cap, 1, 0.2);
    physics.addMesh(cone, 1, 0.2);
    physics.addMesh(plane, 0);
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
});
