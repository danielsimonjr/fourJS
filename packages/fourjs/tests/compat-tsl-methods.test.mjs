import { it, expect } from "vitest";
import {
  ShaderGraphBuilder,
  shaderConvertNode,
  graphForTangentStream,
} from "@fourjs/materials";
import { liveTextureCount } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as F from "../src/compat/webgpu.js";
import * as T from "../src/compat/tsl.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";

function graph(node, domain = "surface") {
  const builder = new ShaderGraphBuilder(domain);
  builder.output.color = shaderConvertNode(
    builder,
    node.build(builder),
    "vec4",
  );
  return builder.graph();
}
function compile(node) {
  const value = graph(node);
  for (const variant of new Set([value, graphForTangentStream(value, true)])) {
    expect(emitShaderGraphGlsl(variant).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(variant).code).toBeTruthy();
  }
  return value;
}
function evaluate(node) {
  return evaluateScreenGraph(graph(node, "screen"), {});
}
it("uses MaterialX input defaults and preserves scalar, vector and method receiver order", () => {
  expect(T.mx_frame()).toBe(T.frameId);
  const arithmetic = [
    T.mx_add,
    T.mx_subtract,
    T.mx_multiply,
    T.mx_divide,
    T.mx_power,
    T.mx_modulo,
    T.mx_invert,
  ];
  expect(arithmetic.map((op) => evaluate(op())[0])).toEqual([
    0, 0, 0, 0, 0, 0, 1,
  ]);
  expect(arithmetic.map((op) => evaluate(op(3, 2))[0])).toEqual([
    5, 1, 6, 1.5, 9, 1, -1,
  ]);
  expect(evaluate(T.mx_modulo(-0.25, 1))[0]).toBeCloseTo(0.75);
  expect(evaluate(T.mx_invert(T.vec3(0.1, 0.2, 0.3))).slice(0, 3)).toEqual([
    0.9, 0.8, 0.7,
  ]);
  expect(evaluate(T.mixElement(0.25, 2, 6))[0]).toBeCloseTo(3);
  expect(evaluate(T.stepElement(0.25, 0.5))[0]).toBe(0);
  expect(compile(T.smoothstepElement(0.5, 0, 2))).toEqual(
    graph(T.smoothstep(0, 2, 0.5)),
  );
});
it("keeps signed root and branching operands immutable through subsequent variable writes", () => {
  const source = T.vec3(-0.25, 0.5, 1).toVar();
  const root = T.mx_safepower(source, 0.5);
  const branch = T.mx_ifgreater(source, 0, source, -1);
  source.assign(T.vec3(1));
  expect(evaluate(root)[0]).toBeCloseTo(-0.5);
  expect(evaluate(branch).slice(0, 3)).toEqual([-1, 0.5, 1]);
  expect(evaluate(T.mx_separate(T.vec3(1, 2, 3), "outB"))[0]).toBe(3);
  expect(() => compile(T.mx_separate(source, 4))).toThrow(/index/);
  for (const op of [T.mx_ifgreater, T.mx_ifgreatereq, T.mx_ifequal]) {
    compile(op());
    compile(op(0.5, 0.5, T.vec3(1), T.vec3(0)));
    compile(op(1, source, 0, 1));
  }
  compile(T.mx_atan2());
  compile(T.mx_atan2(0.5, -1));
  compile(T.mx_safepower());
  compile(T.mx_smoothstep());
  compile(T.mx_smoothstep(T.vec3(1), T.vec3(0), T.vec3(1)));
});
it("limits point irradiance at the origin and falls to zero at the authored range", () => {
  const point = (lightDistance, cutoffDistance, decayExponent = 2) =>
    evaluate(
      T.getDistanceAttenuation({
        lightDistance,
        cutoffDistance,
        decayExponent,
      }),
    )[0];
  expect(point(0, 0)).toBeCloseTo(100);
  expect(point(0, 5, 0)).toBeCloseTo(1);
  expect(point(4, 0)).toBeCloseTo(1 / 16);
  expect(point(4, 4)).toBeCloseTo(0);
  expect(point(4, 2)).toBeCloseTo(0);
  expect(point(2, 4)).toBeCloseTo(0.25 * (1 - 1 / 16) ** 2);
  const sample = T.directPointLight({
    lightVector: T.vec3(0, 3, 4),
    color: T.vec3(25, 50, 75),
    cutoffDistance: 0,
    decayExponent: 2,
  });
  expect(evaluate(sample.lightDirection).slice(0, 3)).toEqual([0, 0.6, 0.8]);
  expect(evaluate(sample.lightColor).slice(0, 3)).toEqual([1, 2, 3]);
});
it("emits live camera, world height, distance, and point light direction inputs on both backends", () => {
  const key = new F.SpotLight();
  for (const value of [
    T.densityFogFactor(0.2),
    T.exponentialHeightFogFactor(0.4, 2),
    T.rangeFogFactor(1, 4),
    T.linearDepth(),
    T.linearDepth(0.75),
    T.projectionDepth(0.25, true),
    T.projectionDepth(0.5),
    T.lightPosition(key),
    T.lightViewPosition(key),
    T.lightTargetPosition(key),
    T.lightTargetDirection(key),
  ])
    compile(value);
  expect(() => T.lightTargetPosition(new F.PointLight())).toThrow(/target/);
});
it("binds filtered image sources once, throws for invalid dimensions and leaves image ownership with the author", () => {
  const before = liveTextureCount();
  const height = new F.DataTexture(new Uint8Array(4 * 16), 4, 4);
  const tex = T.texture(height, T.uv().mul(0.5));
  const green = new F.DataTexture(),
    blue = new F.DataTexture();
  const target = new F.WebGLArrayRenderTarget();
  try {
    const reads = [
      T.textureBicubic(tex),
      T.textureBicubicLevel(height, 0.5),
      T.triplanarTexture(tex),
      T.triplanarTextures(
        tex,
        green,
        blue,
        0.25,
        T.positionLocal,
        T.normalLocal,
      ),
      T.normalMap(tex),
      T.normalMap(tex.xyz, T.vec2(0.5, 1)),
      T.bumpMap(height),
      T.bumpMap(tex.level(0), 0.5),
      T.getNormalFromDepth(T.uv(), height, T.mat4()),
      T.getNormalFromDepth(
        T.getScreenPositionFromClip(T.clipSpace),
        tex,
        T.cameraProjectionMatrixInverse,
        "zero-to-one",
      ),
    ];
    for (const read of reads) {
      compile(read);
      const material = new F.MeshBasicNodeMaterial({ colorNode: read });
      try {
        const native = material.native;
        expect(native.getTexture("fourTexture0")).toBe(height.native);
        expect(
          native.reflection.textures
            .map((t) => t.name)
            .filter((name) => name === "fourTexture0"),
        ).toHaveLength(1);
      } finally {
        material.dispose();
      }
    }
    expect(() => compile(T.normalMap(T.vec2(0)))).toThrow(/RGB/);
    expect(() => T.textureBicubic(T.textureLoad(height, T.vec2(0)))).toThrow(
      /filtered/,
    );
    expect(() => T.triplanarTexture(target.texture)).toThrow(/2D/);
    expect(height.disposed).toBe(false);
  } finally {
    for (const source of [height, green, blue, target]) source.dispose();
  }
  expect(liveTextureCount()).toBe(before);
});
