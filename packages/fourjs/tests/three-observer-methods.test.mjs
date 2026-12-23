import { expect, it } from "vitest";
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  NodeMaterialObserver,
  StandardMaterial,
} from "@fourjs/materials";
import {
  RenderTarget,
  ShaderVelocityBindings,
  Texture,
  collectSceneLights,
  createSceneLights,
} from "@fourjs/render";
import { Scene, SpotLight } from "@fourjs/scene";
import { Color } from "../src/compat/basic.js";
import { Texture as ThreeTexture } from "../src/compat/texture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("detects active UV controls and ignores dormant transforms in either mode", () => {
  const texture = new ThreeTexture();
  const target = { map: texture };
  const observer = new NodeMaterialObserver();
  observer.observe(target);
  // Whether r187 refreshes after each edit
  const refreshes = reference.inOrder("texture transforms");
  for (const matrixAutoUpdate of [true, false]) {
    texture.matrixAutoUpdate = matrixAutoUpdate;

    for (const edit of [
      (texture) => (texture.offset.x += 0.1),
      (texture) => (texture.repeat.y += 0.1),
      (texture) => texture.center.set(0.5, 0.5),
      (texture) => (texture.rotation += 1),
      (texture) => (texture.matrix.elements[6] += 1),
    ]) {
      edit(texture);
      const refresh = refreshes("refresh");
      expect(observer.observe(target).refresh).toBe(refresh);
    }
  }
  texture.dispose();
});

it("tracks native texture uploads, albedo edits and disposal in the same passes as r187", () => {
  const observer = new NodeMaterialObserver();
  const actual = new StandardMaterial();
  const image = new Texture({ width: 1, height: 1 });
  actual.map = image;
  let pass = 1;
  function compare(changed) {
    const report = observer.observe(actual, pass);
    expect(report.changed).toEqual(changed);
    // Whether r187 refreshes in this pass, and the color it then holds
    const { refresh, color } = reference(`pass ${pass}`);
    expect(report.refresh).toBe(refresh);
    expect(actual.baseColor.slice(0, 3)).toEqual(color);
    pass++;
  }
  compare([]);

  actual.baseColor[0] = 0.4;
  compare(["color"]);

  image.markDirty();
  compare(["map"]);
  compare([]);

  image.dispose();
  compare(["map"]);

  actual.map = null;
  compare(["map"]);
  compare([]);
  actual.dispose();
});

it("tracks material refresh decisions on distinct frames, including removal and restoration", () => {
  const observer = new NodeMaterialObserver();
  const actual = { color: new Color(), opacity: 1 };
  expect(observer.observe(actual, 1).refresh).toBe(false);
  let frameId = 1;
  for (const edit of [
    (target) => (target.color.g = 0.5),
    (target) => delete target.opacity,
    () => {},
    (target) => (target.opacity = 0.5),
    () => {},
  ]) {
    edit(actual);
    const report = observer.observe(actual, ++frameId);
    // Whether r187 asks for a full refresh in this frame
    expect(report.refresh).toBe(reference(`full refresh in frame ${frameId}`));
  }
});

it("matches the observer's node and skin flags for a material with a color graph", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(1, 0, 0, 1);
  const material = b.build();
  // The flags of r187's observer for a skinned mesh with a color node
  const expected = reference("skinned color node");
  const observer = new NodeMaterialObserver({
    hasNode: material.kind === "node",
    isSkinnedMesh: true,
  });
  expect(expected.containsNode).toBe(observer.hasNode);
  expect(expected.hasNode).toBe(observer.hasNode);
  expect(expected.hasAnimation).toBe(observer.hasAnimation);
  expect(observer.refreshUniforms).toEqual(expected.refreshUniforms);
  material.dispose();
});

it("matches resource revisions when the active output target changes size or geometry is disposed", () => {
  // r187's versions of an attribute and an output target before and after a
  // change, and of the geometry after its disposal
  const versions = reference("resource versions");
  const nativeTarget = new RenderTarget({ width: 8, height: 8 });
  const nativeGeometry = new BufferGeometry({ positions: new Float32Array(9) });
  const nativeAttr = new BufferAttribute(new Float32Array(3), 1);
  nativeGeometry.setAttribute("heat", nativeAttr);
  const originalVersion = nativeGeometry.version;
  expect(nativeAttr.version).toBe(versions.heat[0]);
  expect(nativeTarget.version).toBe(versions.target[0]);
  nativeTarget.resize(16, 8);
  expect(nativeTarget.version).toBe(versions.target[1]);
  nativeAttr.markDirty();
  expect(nativeAttr.version).toBe(versions.heat[1]);
  nativeGeometry.dispose();
  expect(nativeGeometry.version - originalVersion).toBe(versions.geometry);
  nativeTarget.dispose();
});

it("selects only shadow casters and refreshes the spot shadow dimensions next frame", () => {
  const scene = new Scene();
  const native = new SpotLight({ castShadow: true });
  scene.add(native, new SpotLight());
  for (const size of [256, 512]) {
    native.shadow.mapSize = size;
    const atlas = collectSceneLights(scene, createSceneLights());
    // The shadow map sizes r187 tracks for one caster of two spot lights
    const snapshot = reference(`spot shadow ${size}`);
    expect(snapshot).toEqual([
      {
        shadowMapWidth: atlas.shadowMapSize,
        shadowMapHeight: atlas.shadowMapSize,
      },
    ]);
  }
});

it("distinguishes dynamic instance streams from static and stream upload hints", () => {
  // STATIC_DRAW, STREAM_DRAW and DYNAMIC_DRAW, as in r187's usage constants
  for (const hint of [0x88e4, 0x88e0, 0x88e8]) {
    const colors = new BufferAttribute(
      new Float32Array(6),
      3,
      false,
      "instance",
      hint,
    );
    expect(colors.rate === "instance" && colors.webglUsage === 0x88e8).toBe(
      reference(`dynamic instancing ${hint}`),
    );
    colors.markDirty();
    expect(colors.version).toBe(1);
  }
});

it("retains previous and current poses only when velocity is an active output", () => {
  for (const output of ["none", "color", "velocity"]) {
    const write = output === "velocity";
    const b = new NodeMaterialBuilder();
    const velocity = new ShaderVelocityBindings(b);
    const motion = velocity.read();
    b.output.color = write ? b.vec4(motion, 0, 1) : b.constant([1, 1, 1, 1]);
    const material = b.build();
    const matrices = material.reflection.uniforms.filter(
      (u) => u.type === "mat4",
    );
    expect(matrices.length).toBe(
      reference(`needs velocity with ${output} output`) ? 2 : 0,
    );
    material.dispose();
  }
});

it("invalidates vertex inputs when the owning geometry releases its attributes", () => {
  // Whether r187 finds a disposed attribute before and after the release
  const [before, after] = reference("disposed attributes");
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  geometry.setAttribute("weight", new BufferAttribute(new Float32Array(3), 1));
  expect(!geometry.getAttribute("weight")).toBe(before);
  geometry.dispose();
  expect(!geometry.getAttribute("weight")).toBe(after);
});
