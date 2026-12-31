import { expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import {
  liveMaterialCount,
  ShaderPointMaterial,
  SHADER_LIGHT_SLOTS,
} from "@fourjs/materials";
import {
  liveTextureCount,
  buildRenderList,
  buildViewRenderList,
} from "@fourjs/render";
import { createFullscreenViewport } from "@fourjs/scene";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";
import * as T from "../src/compat/tsl.js";

const counts = () => [
  liveMaterialCount(),
  liveGeometryCount(),
  liveTextureCount(),
];
const path = () =>
  new F.BufferGeometry().setFromPoints([
    new F.Vector3(),
    new F.Vector3(1, 0, 0),
    new F.Vector3(1, 2, 0),
  ]);
function compile(material) {
  expect(emitShaderGraphGlsl(material.native.graph).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(material.native.graph).code).toBeTruthy();
}

it.each([
  F.LineBasicNodeMaterial,
  F.LineDashedNodeMaterial,
  F.PointsNodeMaterial,
  F.SpriteNodeMaterial,
  F.ShadowNodeMaterial,
])(
  "keeps %s graph state independent across copies while sharing typed inputs",
  (Type) => {
    const before = counts();
    const material = new Type();
    expect(material).toBeInstanceOf(F.NodeMaterial);
    expect(material.type).toBe(Type.name);
    expect(material["is" + Type.name]).toBe(true);
    const original = material.native;
    compile(material);
    const alpha = T.uniform(0.5);
    material.setValues({
      positionNode: T.vec3(0),
      opacityNode: alpha,
      transparent: true,
      colorNode: T.vec3(0.2, 0, 0.5),
    });
    const graph = material.native;
    expect(original.disposed).toBe(true);
    const clone = material.clone();
    expect(clone.opacityNode).toBe(alpha);
    expect(clone.native).not.toBe(graph);
    compile(clone);
    expect(() => clone.toJSON()).toThrow(/TSL/);
    clone.dispose();
    expect(graph.disposed).toBe(false);
    material.dispose();
    expect(counts()).toEqual(before);
  },
);

it("uses the lineDistance and custom attribute views and keeps dashes in a fragment mask", () => {
  const before = counts();
  const geometry = path();
  geometry.setAttribute(
    "glow",
    new F.Float32BufferAttribute([1, 0.5, 0.25], 1),
  );
  const material = new F.LineDashedNodeMaterial({
    colorNode: T.attribute("glow", "float"),
    scale: 2,
    dashSize: 0.1,
    gapSize: 0.2,
    dashOffset: -0.5,
  });
  const line = new F.Line(geometry, material);
  expect(() => line.syncResources()).toThrow(/computeLineDistances/);
  line.computeLineDistances().syncResources();
  const view = line.native.geometry;
  expect(view.getAttribute("glow")).toBe(geometry.native.getAttribute("glow"));
  expect(Array.from(view.getAttribute("lineDistance").array)).toEqual([
    0, 1, 3,
  ]);
  expect(Array.from(view.indices)).toEqual([0, 1, 1, 2]);
  const initial = material.native;
  expect(initial.graph.coverage).toBeDefined();
  material.dashOffset = 0.35;
  line.syncResources();
  expect(line.native.geometry).toBe(view);
  expect(material.native).toBe(initial);
  const length = T.uniform(0.2);
  material.setValues({
    dashSizeNode: length,
    gapSizeNode: length,
    scaleNode: T.float(2),
    dashOffsetNode: T.time,
  });
  compile(material);
  expect(initial.disposed).toBe(true);
  material.fragmentNode = T.vec3(1);
  expect(material.native.graph.coverage).toBeUndefined();
  material.scale = -1;
  expect(() => material.native).toThrow(/nonnegative/);
  line.dispose();
  expect(geometry.native.disposed).toBe(false);
  material.dispose();
  geometry.dispose();
  expect(counts()).toEqual(before);
});

it("refreshes per-point streams, ranges and material swaps without mutating the source", () => {
  const before = counts();
  const geometry = path();
  const widths = new F.Float32BufferAttribute([1, 2, 3], 1);
  geometry.setAttribute("diameter", widths);
  geometry.setAttribute(
    "color",
    new F.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3),
  );
  const variable = new F.PointsNodeMaterial({
    sizeNode: T.attribute("diameter", "float"),
    scaleNode: T.vec2(1, 2),
    rotation: 0.25,
    vertexColors: true,
    size: 3,
  });
  const plain = new F.PointsMaterial();
  const points = new F.Points(geometry, variable);
  const scene = new F.Scene().add(points);
  const camera = new F.OrthographicCamera();
  const draw = () => {
    points.syncResources();
    return buildViewRenderList(
      buildRenderList(scene.native, []),
      createFullscreenViewport(camera.native),
      [],
      { pixels: { width: 32, height: 32 } },
    )[0];
  };
  expect(variable.native).toBeInstanceOf(ShaderPointMaterial);
  expect(variable.native.projectCenters).toBe(true);
  const first = draw().geometry;
  expect(first.vertexCount).toBe(12);
  expect(first.getAttribute("diameter").getX(4)).toBe(2);
  expect(first.colors.slice(16, 20)).toEqual(Float32Array.of(0, 1, 0, 1));
  widths.setX(1, 7);
  widths.needsUpdate = true;
  geometry.setDrawRange(1, 2);
  const current = draw();
  expect(first.disposed).toBe(true);
  expect([current.drawStart, current.drawCount]).toEqual([6, 12]);
  expect(current.geometry.getAttribute("diameter").getX(4)).toBe(7);
  points.material = plain;
  expect(draw().geometry.getAttribute("diameter")).toBeUndefined();
  expect(current.geometry.disposed).toBe(true);
  variable.setValues({
    sizeAttenuation: false,
    sizeNode: T.vec2(3, 4),
    rotationNode: T.float(0.2),
  });
  points.material = variable;
  compile(variable);
  expect(draw().geometry.getAttribute("diameter")).toBeDefined();
  points.dispose();
  for (const value of [geometry, variable, plain]) value.dispose();
  expect(counts()).toEqual(before);
});

it("uses the map transform once on sprites, also after a change of material family", () => {
  const before = counts();
  const map = new F.DataTexture(Uint8Array.of(10, 70, 130, 255), 1, 1);
  map.offset.x = 0.25;
  const plain = new F.SpriteMaterial({ map });
  const authored = new F.SpriteNodeMaterial({
    map,
    rotation: 0.25,
    scaleNode: T.float(0.5),
    sizeAttenuation: false,
  });
  const sprite = new F.Sprite(plain);
  sprite.syncResources();
  expect(sprite.native.geometry.uvs[0]).toBe(0.25);
  sprite.material = authored;
  sprite.center.set(0, 0.5);
  sprite.syncResources();
  expect(sprite.native.geometry.uvs[0]).toBe(0);
  expect(sprite.native.anchor.x).toBe(0);
  expect(authored.native.getTexture("map")).toBe(map.native);
  expect(authored.native.graph.clipPosition).toBeDefined();
  const clone = sprite.clone();
  expect(clone.material).toBe(authored);
  clone.dispose();
  sprite.dispose();
  authored.dispose();
  plain.dispose();
  expect(map.disposed).toBe(false);
  map.dispose();
  expect(counts()).toEqual(before);
});

it("uses all packed shadow slots and active scene visibility", () => {
  const receiver = new F.ShadowNodeMaterial({ color: 0x332211, opacity: 0.3 });
  const graph = receiver.native;
  expect(graph.opacity).toBe(0.3);
  expect(graph.transparent).toBe(true);
  expect(graph.reflection.directionalShadow).toBe(true);
  expect(
    graph.graph.nodes.filter((n) => n.kind === "lightShadow"),
  ).toHaveLength(SHADER_LIGHT_SLOTS);
  receiver.dispose();
});

it("rejects invalid point and line recipes without evaluating injected methods or allocating a view", () => {
  const before = counts();
  const geometry = path();
  const build = vi.fn();
  const bad = new F.LineBasicNodeMaterial({ colorNode: { build } });
  expect(() => new F.Line(geometry, bad)).toThrow(/TSL/);
  expect(build).not.toHaveBeenCalled();
  const point = new F.PointsNodeMaterial({ sizeNode: T.vec3(1, 2, 3) });
  expect(() => new F.Points(geometry, point)).toThrow(/sizeNode/);
  point.setValues({ sizeNode: null, size: -1 });
  expect(() => point.native).toThrow(/nonnegative/);
  point.setValues({ size: 8, scaleNode: T.vec3(0) });
  expect(() => point.native).toThrow(/scaleNode/);
  point.dispose();
  bad.dispose();
  geometry.dispose();
  expect(counts()).toEqual(before);
});
