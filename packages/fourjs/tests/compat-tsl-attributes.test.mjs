import { expect, it } from "vitest";
import { planeGeometry, BufferAttribute } from "@fourjs/geometry";
import {
  ShaderGraphBuilder,
  graphForTangentStream,
  shaderConvertNode,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  beginShaderDrawUpdates,
  buildRenderList,
  Mesh,
  NullRenderer,
  resolveShaderAttributeReference,
} from "@fourjs/render";
import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import { MeshBasicNodeMaterial, Object3D } from "../src/compat/webgpu.js";
import { uniform } from "../src/compat/tsl-uniforms.js";
import { vec3, vec4, uv } from "../src/compat/tsl-core.js";
import * as T from "../src/compat/tsl-attributes.js";

const rect = { x: 1, y: 2, width: 300, height: 220 };
function draw(colorNode, check) {
  const geometry = planeGeometry({ width: 2, height: 2 });
  const renderer = new NullRenderer();
  const facade = new MeshBasicNodeMaterial({ colorNode });
  const material = facade.native;
  const scene = new Scene(),
    a = new Mesh(geometry, material),
    b = new Mesh(geometry, material);
  a.position.set(1, 2, 3);
  b.position.set(4, 5, 6);
  scene.add(a, b);
  try {
    resolveWorldTransforms(scene);
    const items = buildRenderList(scene, []);
    expect(items).toHaveLength(2);
    const frame = beginShaderDrawUpdates(renderer, scene);
    const view = new PerspectiveCamera({ near: 0.25, far: 50 });
    view.position.set(0, 0, 3);
    view.updateViewMatrix();
    const viewport = createFullscreenViewport(view);
    check({
      renderer,
      scene,
      frame,
      items,
      viewport,
      material,
      a,
      b,
      geometry,
    });
  } finally {
    facade.dispose();
    geometry.dispose();
    renderer.dispose();
  }
}
function compile(value, clip = false) {
  const b = new ShaderGraphBuilder("surface");
  if (clip) b.output.clipPosition = b.vec4(1, 0, 0, 1);
  const expr = value.build(b);
  let rgb = expr;
  if (b.typeOf(expr) === "mat4") rgb = expr.multiply([1, 0, 0, 0]);
  if (b.typeOf(expr) === "mat3") rgb = expr.multiply([1, 0, 0]);
  b.output.color = shaderConvertNode(b, rgb, "vec4");
  const g = b.graph();
  for (const variant of new Set([g, graphForTangentStream(g, true)])) {
    expect(emitShaderGraphGlsl(variant).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(variant).code).toBeTruthy();
  }
  return g;
}

it("updates projected camera uniforms per view while preserving frame and draw callbacks", () => {
  const factor = uniform(2);
  const color = vec3(
    T.cameraNear.mul(factor),
    T.cameraFar,
    T.cameraIndex.toFloat(),
  )
    .add(T.cameraViewport.xyz)
    .add(T.cameraProjectionMatrix.mul(vec4(1)).xyz)
    .add(T.cameraProjectionMatrixInverse.mul(vec4(1)).xyz)
    .add(T.cameraNormalMatrix.mul(vec3(1)))
    .add(T.cameraViewMatrix.mul(vec4(1)).xyz)
    .add(T.cameraWorldMatrix.mul(vec4(1)).xyz)
    .add(T.modelPosition);
  compile(color);
  draw(color, ({ frame, items, viewport, material, renderer, scene }) => {
    const get = (name) => Array.from(material.getUniform("fourCamera_" + name));
    frame.beforeDraw(items[0], viewport, 0, rect, "zero-to-one");
    expect(get("near")).toEqual([0.25]);
    expect(get("far")).toEqual([50]);
    expect(get("index")).toEqual([0]);
    expect(get("viewport")).toEqual([1, 2, 300, 220]);
    expect(get("view")[14]).toBe(-3);
    expect(get("world")[14]).toBe(3);
    expect(get("projection")[10]).toBeCloseTo(-50 / 49.75);
    expect(get("inverseProjection")[14]).toBeCloseTo(-1);
    expect(get("normal")).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect([...material.getUniform("fourTransform0_position")]).toEqual([
      1, 2, 3,
    ]);
    factor.value = 3;
    frame.beforeDraw(items[1], viewport, 0, rect);
    expect([...material.getUniform("fourTransform0_position")]).toEqual([
      4, 5, 6,
    ]);
    expect(material.getUniform("fourValue0")[0]).toBe(2);
    const ortho = new OrthographicCamera({ near: 1, far: 9 });
    const other = createFullscreenViewport(ortho);
    frame.beforeDraw(items[0], other, 1, rect);
    expect(get("index")).toEqual([1]);
    expect(get("near")).toEqual([1]);
    expect(get("projection")[15]).toBe(1);
    beginShaderDrawUpdates(renderer, scene).beforeDraw(
      items[0],
      viewport,
      0,
      rect,
    );
    expect(get("near")).toEqual([0.25]);
    expect(material.getUniform("fourValue0")[0]).toBe(3);
  });
  expect(() => T.cameraNear.build(new ShaderGraphBuilder("screen"))).toThrow(
    /surface/,
  );
});

it("resolves explicit ancestors, model poses and geometry bounds for every draw", () => {
  const root = new Object3D(),
    source = new Object3D();
  source.position.set(1, 0, 0);
  root.position.set(0, 2, 0);
  root.scale.set(2, 3, 4);
  root.add(source);
  const expr = T.objectPosition(source)
    .add(T.objectRadius(source))
    .add(T.modelRadius)
    .add(T.highpModelViewMatrix.mul(vec4(1)).xyz);
  draw(expr, ({ frame, items, viewport, material }) => {
    frame.beforeDraw(items[0], viewport, 0, rect);
    expect([...material.getUniform("fourTransform0_position")]).toEqual([
      2, 2, 0,
    ]);
    expect(material.getUniform("fourTransform1_radius")[0]).toBeCloseTo(
      4 * Math.SQRT2,
    );
    expect(material.getUniform("fourTransform2_radius")[0]).toBeCloseTo(
      Math.SQRT2,
    );
    expect(
      [...material.getUniform("fourTransform3_modelView")].slice(12, 15),
    ).toEqual([1, 2, 0]);
    root.position.y = 7;
    frame.beforeDraw(items[1], viewport, 0, rect);
    expect([...material.getUniform("fourTransform0_position")]).toEqual([
      2, 7, 0,
    ]);
    expect(
      [...material.getUniform("fourTransform3_modelView")].slice(12, 15),
    ).toEqual([4, 5, 3]);
  });
  for (const value of [
    T.modelScale,
    T.modelDirection,
    T.modelViewPosition,
    T.modelWorldMatrixInverse,
    T.modelNormalMatrix,
    T.modelViewMatrix,
    T.mediumpModelViewMatrix,
    T.highpModelNormalViewMatrix,
    T.objectScale(source),
    T.objectDirection(source),
    T.objectViewPosition(source),
    T.objectWorldMatrix(source),
    T.modelViewProjection,
    T.clipSpace,
    T.positionView,
    T.positionViewDirection,
  ])
    compile(value);
  const override = compile(T.positionView, true);
  expect(
    override.nodes.some((n) => n.name === "fourCamera_inverseProjection"),
  ).toBe(true);
  expect(() => T.objectPosition({})).toThrow(/Object3D/);
});

it("compiles both authored tangents and derivative fallback for a shared material", () => {
  for (const value of [
    T.normalFlat,
    T.normalViewGeometry,
    T.normalView,
    T.normalWorld,
    T.normalLocal,
    T.transformNormalToView(vec3(0, 0, 1)),
    T.directionToFaceDirection(vec3(0, 1, 0)),
    T.tangentLocal,
    T.tangentGeometry,
    T.tangentView,
    T.tangentWorld,
    T.bitangentLocal,
    T.bitangentGeometry,
    T.bitangentView,
    T.bitangentWorld,
    T.tangentViewFrame,
    T.bitangentViewFrame,
    T.TBNViewMatrix,
    T.parallaxDirection,
  ])
    compile(value);
  const g = compile(T.parallaxUV(uv(), vec3(0.125).xy));
  expect(g.defines.geometryTangents).toBe(false);
  expect(graphForTangentStream(g, true).defines.geometryTangents).toBe(true);
  expect(g.nodes.some((n) => n.op === "dFdx")).toBe(true);
});

it("binds standard and custom attributes, vertex colors and flat indices", () => {
  for (const key of ["position", "normal", "uv", "uv1", "color", "tangent"])
    expect(compile(T.attribute(key)).nodes).toContainEqual(
      expect.objectContaining({ kind: "attribute", name: key }),
    );
  compile(T.attribute("color", "vec3"));
  compile(T.attribute("paint", "vec3"));
  compile(T.attribute("shift", "float", "instance"));
  compile(T.vertexIndex);
  compile(T.instanceIndex);
  compile(T.vertexColor());
  compile(T.vertexColor(2));
  expect(() => compile(T.attribute("invalid name!", "float"))).toThrow(/name/);
  expect(() => compile(T.attribute("custom"))).toThrow(/type/);
  expect(() => T.attribute("uv", "invalid")).toThrow(/type/);
  expect(() => compile(T.vertexColor(-1))).toThrow(/index/);
});

it("keeps independently captured streams and userData references live as ownership changes", () => {
  const value = (n) => new BufferAttribute(new Float32Array(4).fill(n), 1);
  const fixed = value(0.25),
    owner = { strength: value(0.5) };
  const result = T.bufferAttribute(fixed)
    .add(T.referenceAttribute("strength", "float", owner))
    .add(T.referenceAttribute("brightness", "float"));
  draw(result, ({ items, a, b }) => {
    const read = (index, name) =>
      resolveShaderAttributeReference(items[index], name);
    expect(read(0, "fourStream0")).toBe(fixed);
    expect(read(0, "fourStream1")).toBe(owner.strength);
    owner.strength = value(0.75);
    expect(read(0, "fourStream1")).toBe(owner.strength);
    expect(read(0, "fourStream2")).toBeNull();
    a.metadata.brightness = value(1);
    b.metadata.brightness = value(2);
    expect(read(0, "fourStream2")).toBe(a.metadata.brightness);
    expect(read(1, "fourStream2")).toBe(b.metadata.brightness);
    owner.strength = 2;
    expect(() => read(0, "fourStream1")).toThrow(/compatible/);
  });
  expect(() => T.referenceAttribute("x.y", "float")).toThrow(/Invalid/);
  expect(() => T.referenceAttribute("x", "mat4")).toThrow(/Invalid/);
  expect(() => T.bufferAttribute(fixed, "float", 2)).toThrow(/packed/);
  expect(() => T.bufferAttribute(fixed, "vec3")).toThrow(/width/);
});

it("binds live fields from strided storage in both captured and referenced TSL inputs", async () => {
  const { InterleavedBuffer, InterleavedBufferAttribute } =
    await import("../src/compat/three.js");
  const stream = new InterleavedBuffer(
    Float32Array.of(9, 1, 9, 2, 9, 3, 9, 4),
    2,
  );
  const source = new InterleavedBufferAttribute(stream, 1, 1);
  draw(
    T.bufferAttribute(source).add(
      T.referenceAttribute("x", "float", { x: source }),
    ),
    ({ items }) => {
      const read = (name) => resolveShaderAttributeReference(items[0], name);
      expect(read("fourStream0")).toBe(source.native);
      source.setX(1, 6);
      expect(read("fourStream1").array).toEqual(Float32Array.of(1, 6, 3, 4));
    },
  );
});

import { DirectionalLight } from "../src/compat/lights.js";
import {
  lightTargetDirection,
  lightTargetPosition,
} from "../src/compat/tsl-scene.js";

it("refreshes light target transforms after reparenting and replacing the target", () => {
  const emitter = new DirectionalLight(),
    parent = new Object3D();
  emitter.target.position.set(1, 0, 0);
  parent.position.set(0, 2, 0);
  parent.add(emitter.target);
  draw(
    lightTargetPosition(emitter).add(lightTargetDirection(emitter)),
    ({ frame, items, viewport, material }) => {
      frame.beforeDraw(items[0], viewport, 0, rect);
      expect([...material.getUniform("fourTransform0_position")]).toEqual([
        1, 2, 0,
      ]);
      expect([...material.getUniform("fourTransform2_viewPosition")]).toEqual([
        1, 2, -3,
      ]);
      emitter.target = new Object3D();
      emitter.target.position.set(4, 5, 6);
      frame.beforeDraw(items[1], viewport, 0, rect);
      expect([...material.getUniform("fourTransform0_position")]).toEqual([
        4, 5, 6,
      ]);
      expect([...material.getUniform("fourTransform2_viewPosition")]).toEqual([
        4, 5, 3,
      ]);
    },
  );
});
