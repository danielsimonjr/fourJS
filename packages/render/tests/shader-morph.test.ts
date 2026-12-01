import { expect, it } from "vitest";
import {
  BufferAttribute,
  planeGeometry,
  setMorphColorTargets,
} from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  MorphWeights,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  ShaderMorphBindings,
  Texture,
  beginShaderDrawUpdates,
  buildRenderList,
  setShaderDrawHooks,
} from "../src/index.js";

it("updates the shared pose texture, preserves authored streams and releases the last coordinate binding", () => {
  const geo = planeGeometry(),
    b = new NodeMaterialBuilder(),
    scene = new Scene(),
    renderer = new NullRenderer();
  const count = geo.vertexCount;
  geo.positions1 = geo.positions.slice();
  const color = new BufferAttribute(
    new Uint8Array(4 * count).fill(92),
    4,
    true,
  );
  const original = new BufferAttribute(new Float32Array(count * 2), 2);
  geo.setAttribute("fourMorphTexel", original);
  setMorphColorTargets(geo, [color], true);
  const morph = new ShaderMorphBindings(b, geo),
    second = new ShaderMorphBindings(new NodeMaterialBuilder(), geo);
  b.output.positionOffset = morph.position().subtract(b.attribute("position"));
  b.output.color = morph.color();
  const material = b.build(),
    mesh = new Mesh(geo, material),
    view = createFullscreenViewport(new PerspectiveCamera());
  scene.add(mesh);
  setShaderDrawHooks(material, morph.hooks);
  const draw = () => {
    const item = buildRenderList(scene, [])[0];
    if (item.kind !== "node") throw Error("Expected node draw");
    beginShaderDrawUpdates(renderer, scene)!.beforeDraw(item, view, 0)?.();
  };
  try {
    draw();
    expect(Array.from(material.getUniform("fourMorphWeights"))).toEqual([
      0, 0, 0, 0,
    ]);
    const tex = material.getTexture("fourMorphPoses") as Texture,
      data = tex.source.data!;
    const at = (layer: number, vertex: number, c: number) =>
      new DataView(data.buffer, data.byteOffset, data.byteLength).getFloat32(
        (layer * tex.width * tex.height + vertex * 4 + c) * 4,
        true,
      );
    expect(at(1, 0, 3)).toBeCloseTo(92 / 255);
    const version = tex.version;
    draw();
    expect(tex.version).toBe(version);
    mesh.addComponent(new MorphWeights([0.3, -0.25]));
    geo.positions1[0] = -2.125;
    geo.markDirty();
    color.array[0] = 163;
    color.markDirty();
    draw();
    expect(at(0, 0, 0)).toBe(-2.125);
    expect(at(1, 0, 0)).toBeCloseTo(163 / 255);
    expect(material.getUniform("fourMorphWeights")[0]).toBeCloseTo(0.3);
    expect(material.getUniform("fourMorphWeights")[1]).toBe(-0.25);
    color.array[3] = 203;
    color.markDirty();
    draw();
    expect(at(1, 0, 3)).toBeCloseTo(203 / 255);
    morph.dispose();
    morph.dispose();
    expect(tex.disposed).toBe(true);
    expect(geo.getAttribute("fourMorphTexel1")).toBeDefined();
    second.dispose();
    expect(geo.getAttribute("fourMorphTexel1")).toBeUndefined();
    expect(geo.getAttribute("fourMorphTexel")).toBe(original);
  } finally {
    setShaderDrawHooks(material, null);
    second.dispose();
    morph.dispose();
    material.dispose();
    renderer.dispose();
    geo.dispose();
  }
});

it("preserves unmorphed streams and validates graph domains, weights, changed layouts and base colors", () => {
  const geo = planeGeometry(),
    b = new NodeMaterialBuilder();
  const none = new ShaderMorphBindings(b, geo);
  expect(b.typeOf(none.position())).toBe("vec3");
  expect(b.typeOf(none.normal())).toBe("vec3");
  expect(b.typeOf(none.color())).toBe("vec4");
  none.dispose();
  expect(
    () => new ShaderMorphBindings(new ShaderGraphBuilder("screen"), geo),
  ).toThrow(/surface/);
  expect(() => new ShaderMorphBindings(b, geo, b.constant(1))).toThrow(/vec4/);
  expect(() => none.color(b.constant(1))).toThrow(/RGBA/);
  setMorphColorTargets(geo, [
    new BufferAttribute(new Float32Array(geo.vertexCount * 3), 3),
  ]);
  geo.deleteAttribute(geo.morphColors!.names[0]);
  expect(() => new ShaderMorphBindings(b, geo)).toThrow(/RGB/);
  geo.dispose();
  expect(() => new ShaderMorphBindings(b, geo)).toThrow(/live/);
});
