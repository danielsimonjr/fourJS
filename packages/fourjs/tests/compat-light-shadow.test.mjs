import { expect, it } from "vitest";
import { collectSceneLights, createSceneLights } from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { LightShadow as WebGPUShadow } from "../src/compat/webgpu.js";

const views = recorded(
  new URL("./r187-shadow-views.test.mjs", import.meta.url),
);
const frames = recorded(
  new URL("./r187-shadow-node-frames.test.mjs", import.meta.url),
);
const roll = recorded(
  new URL("./shadow-camera-up-reference.test.mjs", import.meta.url),
);

function close(actual, expected) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 5));
}

function projection(camera) {
  return new F.Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  ).elements;
}

it("tracks a moving spotlight with a live projection, frustum and receiver coordinates", () => {
  const spot = new F.SpotLight(0xffffff, 1, 20, 0.6);
  const { shadow } = spot;
  expect(shadow).toBeInstanceOf(F.LightShadow);
  expect(shadow.isLightShadow).toBe(true);
  expect(shadow.isSpotLightShadow).toBe(true);
  expect(shadow.getViewportCount()).toBe(1);
  expect(shadow.getViewport(0).toArray()).toEqual([0, 0, 1, 1]);
  expect(shadow.getFrameExtents().toArray()).toEqual([1, 1]);
  expect(shadow.getCamera()).toBe(shadow.camera);
  const frustum = shadow.getFrustum();
  for (const x of [2, -4]) {
    spot.position.set(x, 1, 3);
    spot.target.position.set(x, 1, 0);
    shadow.updateMatrices(spot);
    close(projection(shadow.camera), views(`view projection at ${x}`));
    for (const [p, inside] of [
      [[x, 1, 1], true],
      [[x + 20, 1, 0], false],
      [[x, 1, -23], false],
    ])
      expect(frustum.containsPoint(new F.Vector3(...p))).toBe(inside);
  }
  for (const system of [F.WebGLCoordinateSystem, F.WebGPUCoordinateSystem]) {
    shadow.camera.coordinateSystem = system;
    for (const x of [-1, 2]) {
      spot.position.set(x, 1, 4);
      spot.target.position.set(x, 1, 0);
      shadow.updateMatrices(spot);
      const coordinates = frames(`spot coordinates at ${x}`);
      for (const [i, p] of [
        [0.25, 0.5, 0.4],
        [x, 1, 1],
        [x + 4, 2, 3],
      ].entries()) {
        close(
          new F.Vector3(...p).applyMatrix4(shadow.matrix).toArray(),
          coordinates[i],
        );
      }
    }
  }
});

it.each(["DirectionalLight", "SpotLight"])(
  "matches recorded and rendered %s tiles under parent transforms, camera roll and target edits",
  (type) => {
    const source = roll(type);
    const scene = new F.ObjectLoader().parse(source.document);
    const light = scene.getObjectByProperty("type", type);
    const { shadow } = light;
    expect(light.target.uuid).toBe(source.target);
    expect(shadow.camera.up.toArray()).toEqual([0.25, -0.5, 2]);
    for (const [i, p] of [
      [-1.25, 1.8, -3],
      [3.75, -1, 1],
      [1, 2, 3],
    ].entries()) {
      light.target.position.set(...p);
      shadow.updateMatrices(light);
      const packet = collectSceneLights(scene.native, createSceneLights());
      expect(packet.shadowTileCount).toBe(1);
      close(projection(shadow.camera), source.tiles[i]);
      close(packet.shadowTileMatrices[0].elements, source.tiles[i]);
    }
    if (shadow.isDirectionalLightShadow) {
      shadow.camera.left = -9;
      shadow.camera.zoom = 2;
      shadow.camera.setViewOffset(200, 200, 20, 30, 100, 150);
    } else {
      shadow.mapSize.set(1024, 512);
      shadow.aspect = 1.25;
      shadow.focus = 0.8;
    }
    shadow.updateMatrices(light);
    const packet = collectSceneLights(scene.native, createSceneLights());
    close(projection(shadow.camera), packet.shadowTileMatrices[0].elements);
  },
);

it("selects each native point face and supports WebGPU cubemap order", () => {
  const light = new F.PointLight(0xffffff, 1, 15),
    { shadow } = light;
  const root = new F.Scene().add(light);
  light.castShadow = true;
  light.position.set(1, 2, 3);
  shadow.mapSize.set(64, 64);
  expect(shadow.getViewportCount()).toBe(6);
  expect(shadow.getFrameExtents().toArray()).toEqual([3, 2]);
  const passes = frames("point shadow faces");
  for (const [i, pass] of passes.entries()) {
    shadow.camera.coordinateSystem = F.WebGPUCoordinateSystem;
    shadow.updateMatrices(light, i);
    const camera = shadow.getCamera(i);
    const direction = camera.getWorldDirection(new F.Vector3());
    close(direction.toArray(), pass.direction);
    close(camera.up.toArray(), pass.up);
    expect(camera.far).toBe(pass.far);
    expect(shadow.mapSize.x).toBe(pass.width);
    const inside = light.position.clone().add(direction);
    expect(shadow.getFrustum(i).containsPoint(inside)).toBe(true);
    close(inside.applyMatrix4(shadow.matrix).toArray(), pass.direction);
    shadow.camera.coordinateSystem = F.WebGLCoordinateSystem;
    shadow.updateMatrices(light, i);
    const packet = collectSceneLights(root.native, createSceneLights());
    close(projection(camera), packet.shadowTileMatrices[i].elements);
    expect(shadow.getViewport(i).toArray()).toEqual([
      i % 3,
      Math.floor(i / 3),
      1,
      1,
    ]);
  }
  for (const index of [-1, 6, 0.4]) {
    expect(() => shadow.updateMatrices(light, index)).toThrow(RangeError);
    expect(() => shadow.getViewport(index)).toThrow(RangeError);
  }
  const parent = new F.Group();
  parent.position.set(8, 3, 1);
  parent.add(shadow.camera);
  shadow.camera.fov = 20;
  shadow.camera.aspect = 2;
  shadow.updateMatrices(light, 1);
  expect(shadow.camera.fov).toBeCloseTo(90);
  expect(shadow.camera.aspect).toBe(1);
  close(
    light.position.clone().applyMatrix4(shadow.matrix).toArray(),
    [0, 0, 0],
  );
});

it("keeps standalone projections, clones and application-owned maps independent", () => {
  expect(WebGPUShadow).toBe(F.LightShadow);
  const camera = new F.PerspectiveCamera(37, 2, 0.1, 50);
  camera.add(new F.Object3D());
  const shadow = new F.LightShadow(camera);
  expect(shadow.copy(shadow)).toBe(shadow);
  expect(shadow).toMatchObject({
    intensity: 1,
    bias: 0,
    normalBias: 0,
    autoUpdate: true,
    needsUpdate: false,
  });
  const spot = new F.SpotLight(0xffffff, 1, 12);
  shadow.updateMatrices(spot);
  expect(camera.fov).toBeCloseTo(37);
  expect(camera.aspect).toBe(2);
  expect(camera.far).toBe(50);
  const calls = [];
  shadow.map = { dispose: () => calls.push("map") };
  shadow.mapPass = { dispose: () => calls.push("pass") };
  shadow.autoUpdate = false;
  shadow.needsUpdate = true;
  const clone = shadow.clone();
  expect(clone.camera).not.toBe(camera);
  expect(clone.camera.children).toHaveLength(1);
  expect(clone.autoUpdate).toBe(false);
  expect(clone.needsUpdate).toBe(true);
  expect(clone.map).toBeNull();
  expect(clone.mapPass).toBeNull();
  expect(clone.matrix).not.toBe(shadow.matrix);
  close(clone.matrix.elements, shadow.matrix.elements);
  clone.dispose();
  expect(calls).toEqual([]);
  shadow.dispose();
  expect(calls).toEqual(["map", "pass"]);
  expect(() => shadow.copy(new F.DirectionalLight().shadow)).toThrow(
    /types differ/,
  );
  const parent = new F.Group();
  parent.position.set(-3, 5, 2);
  parent.rotation.y = 0.6;
  parent.add(camera);
  spot.position.set(3, 4, 7);
  shadow.updateMatrices(spot);
  close(
    camera.getWorldPosition(new F.Vector3()).toArray(),
    spot.position.toArray(),
  );
  close(
    camera.getWorldDirection(new F.Vector3()).toArray(),
    spot.position.clone().normalize().negate().toArray(),
  );
  const manual = new F.LightShadow(new F.Camera());
  manual.updateMatrices(new F.DirectionalLight());
  expect(manual.getCamera().projectionMatrix.elements).toEqual(
    new F.Matrix4().elements,
  );
});

it("checks map and lens edits before changing either native or authored settings", () => {
  const spot = new F.SpotLight();
  const s = spot.shadow;
  for (const bad of [0, 1.5, 16385, NaN]) {
    expect(() => s.mapSize.set(1024, bad)).toThrow(RangeError);
    expect(() => (s.mapSize.x = bad)).toThrow(RangeError);
  }
  expect(s.mapSize.toArray()).toEqual([512, 512]);
  expect(spot.native.shadow.mapSize).toBe(512);
  expect(() => (s.aspect = 0)).toThrow(RangeError);
  expect(() => (s.focus = NaN)).toThrow(RangeError);
  expect(s.aspect).toBe(1);
  expect(s.focus).toBe(1);
  expect(spot.native.shadowProjection).toEqual({ focus: 1, aspect: 1 });
  s.mapSize.set(256, 512);
  s.camera.far = 1600;
  s.camera.near = 600;
  s.focus = 0.7;
  s.bias = -0.004;
  s.autoUpdate = false;
  s.needsUpdate = true;
  const imported = new F.ObjectLoader().parse(spot.toJSON());
  expect(imported.native.shadow.near).toBe(600);
  expect(imported.native.shadow.far).toBe(1600);
  const invalid = spot.toJSON();
  invalid.object.shadow.camera.far = 599;
  expect(() => new F.ObjectLoader().parse(invalid)).toThrow(RangeError);
  spot.distance = 10;
  s.focus = 3;
  s.updateMatrices(spot);
  expect(s.camera.far).toBe(1600);
  expect(s.camera.fov).toBeCloseTo(160);
  s.focus = 0.7;
  const clone = spot.clone();
  const copy = s.clone();
  expect(copy.isSpotLightShadow).toBe(true);
  for (const shadow of [copy, clone.shadow]) {
    expect(shadow.camera.near).toBe(600);
    expect(shadow.camera.far).toBe(1600);
    expect(shadow.focus).toBe(0.7);
    expect(shadow.bias).toBe(-0.004);
    shadow.mapSize.set(128, 128);
    expect(s.mapSize.toArray()).toEqual([256, 512]);
  }
  expect(clone.native.shadow.autoUpdate).toBe(false);
  expect(clone.native.shadow.needsUpdate).toBe(true);
});
