import { expect, it, vi } from "vitest";
import {
  MAX_SHADER_GRAPH_NODES,
  SHADER_POSITIONAL_LIGHT_SLOTS,
  liveMaterialCount,
} from "@fourjs/materials";
import { beginShaderDrawUpdates, liveTextureCount } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";
import * as T from "../src/compat/tsl.js";

const counts = () => [liveMaterialCount(), liveTextureCount()];
const paint = () => new F.DataTexture(Uint8Array.of(150, 200, 255, 255), 1, 1);
const normal = T.vec3(0, 0, 1);
function check(surface) {
  const graph = surface.native.graph;
  expect(graph.nodes.length).toBeLessThanOrEqual(MAX_SHADER_GRAPH_NODES);
  expect(emitShaderGraphGlsl(graph).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(graph).code).toBeTruthy();
}
function lights(surface, count) {
  const members = (key) =>
    surface.native.graph.nodes.filter((node) => node.member === key);
  expect(members("punctualPosition")).toHaveLength(count);
  expect(members("punctualDirection")).toHaveLength(count + 3);
  expect(members("directionalDirection")).toHaveLength(1);
  expect(surface.native.reflection.directionalShadow).toBe(true);
}
function draw(surface) {
  const { native: scene } = new F.Scene();
  const { native: camera } = new F.PerspectiveCamera();
  beginShaderDrawUpdates({}, scene).beforeDraw(
    { material: surface.native },
    { camera },
    0,
  );
}

it.each([
  [F.NodeMaterial],
  [F.MeshBasicNodeMaterial],
  [F.MeshNormalNodeMaterial],
  [F.MeshMatcapNodeMaterial],
  [F.MeshLambertNodeMaterial, SHADER_POSITIONAL_LIGHT_SLOTS],
  [F.MeshToonNodeMaterial, SHADER_POSITIONAL_LIGHT_SLOTS],
  [F.MeshPhongNodeMaterial, SHADER_POSITIONAL_LIGHT_SLOTS],
  [F.MeshStandardNodeMaterial, 4],
  [F.MeshPhysicalNodeMaterial, 4],
])("builds and clones %s without sharing the compiled graph", (Type, count) => {
  const before = counts();
  const rgb = T.vec3(0.1, 0.2, 0.3);
  const options = {
    colorNode: rgb,
    normalNode: normal,
    positionNode: T.positionLocal,
    transparent: true,
    opacityNode: T.float(0.5),
    flatShading: true,
  };
  const material = new Type(options);
  expect(material).toBeInstanceOf(F.NodeMaterial);
  expect(material.type).toBe(Type.name);
  expect(material["is" + Type.name]).toBe(true);
  const first = material.native;
  expect(first.opacity).toBe(1);
  expect(material.native).toBe(first);
  if (count) lights(material, count);
  const clone = material.clone();
  expect(clone).toBeInstanceOf(Type);
  expect(clone.colorNode).toBe(rgb);
  expect(clone.positionNode).toBe(options.positionNode);
  expect(clone.native).not.toBe(first);
  check(clone);
  expect(() => clone.toJSON()).toThrow(/TSL/);
  clone.fragmentNode = T.vec4(1, 0, 0, 1);
  check(clone);
  expect(clone.native.reflection.directionalShadow).toBeFalsy();
  clone.dispose();
  expect(first.disposed).toBe(false);
  material.dispose();
  expect(counts()).toEqual(before);
});

it("stages transformed maps and borrows gradients, capture and texture node images", () => {
  const before = counts();
  const map = paint(),
    ramp = paint(),
    sphere = paint();
  const basic = new F.NodeMaterial({ map, alphaTest: 0.1, vertexColors: true });
  const toon = new F.MeshToonNodeMaterial({
    map,
    gradientMap: ramp,
    emissive: 0x101010,
    emissiveIntensity: 0.2,
  });
  const matcap = new F.MeshMatcapNodeMaterial({ matcap: sphere, map });
  const standard = new F.MeshStandardNodeMaterial({
    map,
    metalnessNode: T.texture(ramp).b,
  });
  expect(toon.gradientMap).toBe(ramp);
  expect(toon.native.getTexture("gradientMap")).toBe(ramp.native);
  expect(matcap.matcap).toBe(sphere);
  expect(matcap.native.getTexture("matcap")).toBe(sphere.native);
  expect(standard.native.getTexture("fourTexture0")).toBe(ramp.native);
  expect(basic.native.graph.alphaDiscard.cutoff).toBe(0.1);
  for (const material of [basic, toon, matcap, standard]) {
    const original = material.native;
    expect(material.map).toBe(map);
    expect(original.getTexture("map")).toBe(map.native);
    map.offset.x += 0.125;
    expect(material.native).not.toBe(original);
    expect(original.disposed).toBe(true);
    check(material);
    material.colorNode = T.texture(sphere);
    const graph = material.native;
    expect(graph.reflection.textures.some(({ name }) => name === "map")).toBe(
      false,
    );
    expect(
      graph.getTexture("fourTexture0") === sphere.native ||
        graph.getTexture("fourTexture1") === sphere.native,
    ).toBe(true);
    material.dispose();
  }
  for (const image of [map, ramp, sphere]) {
    expect(image.disposed).toBe(false);
    image.dispose();
  }
  expect(counts()).toEqual(before);
});

it("keeps numeric controls and authored uniforms live through a reused lighting graph", () => {
  const gloss = T.uniform(12);
  const phong = new F.MeshPhongNodeMaterial({
    shininessNode: gloss,
    specular: 0xff0000,
    emissiveNode: T.vec3(0.2),
  });
  const first = phong.native;
  const values = () =>
    first.reflection.uniforms
      .filter((u) => u.name.startsWith("fourValue"))
      .map((u) => Array.from(first.getUniform(u.name)));
  expect(values()).toEqual([[1, 0, 0], [12]]);
  gloss.value = 30;
  phong.specular.set(0xff00ff);
  draw(phong);
  expect(phong.native).toBe(first);
  expect(values()).toEqual([[1, 0, 1], [30]]);
  phong.setValues({
    shininessNode: null,
    shininess: 14,
    specularNode: T.vec3(0.5),
  });
  check(phong);
  expect(first.disposed).toBe(true);
  phong.dispose();
});

it("changes the positional budget only when the second GGX lobe is active", () => {
  const before = counts();
  const surface = new F.MeshPhysicalNodeMaterial({
    ior: 1.6,
    metalness: 0.3,
    roughness: 0.8,
    specularColor: 0xff8080,
    specularIntensity: 0.8,
    clearcoat: 0.75,
    clearcoatRoughness: 0.4,
  });
  const coated = surface.native;
  expect(surface.useClearcoat).toBe(true);
  lights(surface, 2);
  check(surface);
  surface.clearcoat = 0.3;
  surface.roughness = 0.5;
  draw(surface);
  expect(surface.native).toBe(coated);
  surface.clearcoat = 0;
  expect(surface.useClearcoat).toBe(false);
  lights(surface, 4);
  expect(coated.disposed).toBe(true);
  const factor = T.uniform(0.5);
  surface.setValues({
    roughnessNode: factor,
    metalnessNode: factor,
    iorNode: T.float(1.4),
    specularIntensityNode: factor,
    specularColorNode: T.vec3(0.25),
    clearcoatNode: factor,
    clearcoatRoughnessNode: factor,
  });
  lights(surface, 2);
  check(surface);
  surface.dispose();
  expect(counts()).toEqual(before);
});

it("rejects invalid inputs atomically and does not execute arbitrary build functions", () => {
  const before = counts();
  const normalMaterial = new F.MeshNormalNodeMaterial({ opacity: 0.5 });
  expect(normalMaterial.native.opacity).toBe(0.5);
  normalMaterial.dispose();
  const material = new F.MeshStandardNodeMaterial();
  const original = material.native;
  const build = vi.fn();
  for (const [slot, bad, expected] of [
    ["normalNode", { build }, /TSL/],
    ["positionNode", T.float(1), /positionNode/],
    ["roughnessNode", T.vec2(), /roughnessNode/],
    ["fragmentNode", T.vec2(), /fragmentNode/],
    ["metalnessNode", T.uniform(NaN), /finite/],
  ]) {
    material[slot] = bad;
    expect(() => material.native).toThrow(expected);
    expect(original.disposed).toBe(false);
    material[slot] = null;
    expect(material.native).toBe(original);
  }
  expect(build).not.toHaveBeenCalled();
  material.dispose();
  expect(counts()).toEqual(before);
});

it("uses the recorded thickness defaults and shares physical lighting when scattering is off", () => {
  const surface = new F.MeshSSSNodeMaterial();
  expect(surface.useSSS).toBe(false);
  lights(surface, 4);
  surface.thicknessColorNode = T.vec3(0.1);
  expect(surface.useSSS).toBe(true);
  lights(surface, 3);
  check(surface);
  surface.setValues({ clearcoat: 0.125, thicknessScaleNode: T.uniform(0.75) });
  lights(surface, 1);
  check(surface);
  const clone = surface.clone();
  expect(clone.thicknessScaleNode).toBe(surface.thicknessScaleNode);
  clone.thicknessAmbientNode = null;
  expect(() => clone.native).toThrow(/thicknessAmbientNode/);
  clone.dispose();
  surface.dispose();
});

it("preserves camera and hemisphere updates and the previous graph when a recipe exceeds the limit", () => {
  const scene = new F.Scene();
  const camera = new F.PerspectiveCamera(45, 1, 0.25, 10);
  scene.add(new F.HemisphereLight(0xff0000, 0xff0000, Math.PI));
  const material = new F.MeshStandardNodeMaterial({
    colorNode: T.vec3(T.cameraNear, 0.5, 0.75),
  });
  const first = material.native;
  beginShaderDrawUpdates({}, scene.native).beforeDraw(
    { material: first },
    { camera: camera.native },
    0,
  );
  expect(first.getUniform("fourCamera_near")[0]).toBeCloseTo(0.25);
  expect([...first.getUniform("hemisphereConstant")]).toEqual([1, 0, 0]);
  let color = T.vec3(0.5);
  for (let i = 0; i < 100; i++) color = color.add(0.001);
  material.colorNode = color;
  expect(() => material.native).toThrow(/1024/);
  expect(first.disposed).toBe(false);
  material.colorNode = null;
  const next = material.native;
  expect(first.disposed).toBe(true);
  material.needsUpdate = true;
  expect(material.native).not.toBe(next);
  material.dispose();
});
