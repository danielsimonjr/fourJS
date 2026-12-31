import { expect, it } from "vitest";
import { BufferAttribute, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderUniformArray } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import {
  Scene,
  PoseBuffer,
  restoreNodeId,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  beginShaderDrawUpdates,
  setShaderAttributeReferences,
  usesGeometryAttributeRate,
  setGeometryAttributeRates,
  resolveShaderAttributeReference,
  setShaderDrawHooks,
  createShaderPropertyUpdates,
  buildRenderList,
  buildInterpolatedRenderList,
  Mesh,
  NullRenderer,
  Texture,
} from "../src/index.js";

it("refreshes live properties by object identity across pooled and interpolated draws", () => {
  const b = new NodeMaterialBuilder();
  const weights = new ShaderUniformArray("weights", "float", 2);
  b.output.color = b
    .sampler("image")
    .multiply(b.vec4(b.uniform("color", "vec3"), b.uniform("gain", "float")))
    .multiply(weights.element(b, b.uv().swizzle("x")));
  const m = b.build(),
    g = planeGeometry(),
    image = new Texture({ width: 1, height: 1 });
  const renderer = new NullRenderer(),
    scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  const a = new Mesh(g, m),
    other = new Mesh(g, m);
  restoreNodeId(other, a.id);
  expect(other.id).toBe(a.id);
  a.metadata.color = new Vector3(0.25, 0.5, 1);
  other.metadata.color = new Float32Array([1, 0.5, 0.25]);
  scene.add(a, other);
  const seen: unknown[] = [];
  const update = createShaderPropertyUpdates({
    arrays: [
      {
        array: weights,
        read: ({ object }) => (object === a ? [0.25, 0.5] : [0.75, 1]),
      },
    ],
    uniforms: {
      color: ({ object }) => object!.metadata.color as Vector3 | Float32Array,
      gain: () => 0.5,
    },
    textures: { image: ({ object }) => (object === a ? image : null) },
  });
  setShaderDrawHooks(m, {
    object: (context) => {
      seen.push(context.object);
      update(context);
    },
  });
  try {
    for (const items of [
      buildRenderList(scene, []),
      buildInterpolatedRenderList(scene, new PoseBuffer(), 0.5, []),
    ]) {
      const frame = beginShaderDrawUpdates(renderer, scene)!;
      for (const [index, item] of items.entries()) {
        if (item.kind !== "node") throw new Error("Expected node material");
        frame.beforeDraw(item, view, 0);
        expect([...m.getUniform("color")]).toEqual(
          index === 0 ? [0.25, 0.5, 1] : [1, 0.5, 0.25],
        );
        expect(m.getUniform("weights_0")[0]).toBe(index === 0 ? 0.25 : 0.75);
        expect(m.getTexture("image")).toBe(index === 0 ? image : null);
      }
    }
    expect(seen).toEqual([a, other, a, other]);
    setShaderDrawHooks(m, {
      object: (context) => {
        expect(context.object).toBeUndefined();
        createShaderPropertyUpdates({})(context);
      },
    });
    const item = buildRenderList(scene, [])[0];
    if (item.kind !== "node") throw new Error("Expected node material");
    beginShaderDrawUpdates(renderer, scene)!.beforeDraw(
      { ...item, worldMatrix: item.worldMatrix.clone() },
      view,
      0,
    );
  } finally {
    setShaderDrawHooks(m, null);
    renderer.dispose();
    image.dispose();
    m.dispose();
    g.dispose();
  }
});

it("resolves separate source attributes from captured and interpolated poses without requiring a draw hook", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.customAttribute("paint", "vec4");
  const m = b.build(),
    g = planeGeometry(),
    scene = new Scene();
  const a = new Mesh(g, m),
    other = new Mesh(g, m);
  restoreNodeId(other, a.id);
  scene.add(a, other);
  const attr = new BufferAttribute(new Float32Array(g.vertexCount * 4), 4);
  setShaderAttributeReferences(m, {
    paint: (obj) => (obj === a ? attr : null),
  });
  try {
    for (const frame of [
      buildRenderList(scene, []),
      buildInterpolatedRenderList(scene, new PoseBuffer(), 0.5, []),
    ]) {
      const [first, second] = frame;
      if (first.kind !== "node" || second.kind !== "node")
        throw new Error("Missing node material draw");
      expect(resolveShaderAttributeReference(first, "paint")).toBe(attr);
      expect(resolveShaderAttributeReference(second, "paint")).toBeNull();
      expect(
        resolveShaderAttributeReference(first, "ordinary"),
      ).toBeUndefined();
    }
    setShaderAttributeReferences(m, null);
    const first = buildRenderList(scene, [])[0];
    if (first.kind !== "node") throw new Error("Missing node material draw");
    expect(resolveShaderAttributeReference(first, "paint")).toBeUndefined();
  } finally {
    setShaderAttributeReferences(m, null);
    g.dispose();
    m.dispose();
  }
});

it("snapshots step-rate inference without affecting other node materials", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.customAttribute("tint", "vec4");
  const a = b.build(),
    other = b.build();
  try {
    const names = new Set(["tint"]);
    setGeometryAttributeRates(a, names);
    names.clear();
    expect(usesGeometryAttributeRate(a, "tint")).toBe(true);
    expect(usesGeometryAttributeRate(other, "tint")).toBe(false);
    setGeometryAttributeRates(a, names);
    expect(usesGeometryAttributeRate(a, "tint")).toBe(false);
  } finally {
    a.dispose();
    other.dispose();
  }
});
