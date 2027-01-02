import { expect, it, vi } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget } from "@fourjs/render";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  Object3D,
  PerspectiveCamera,
  Scene,
  Vector4,
} from "../src/compat/three.js";
import { vec3, vec4 } from "../src/compat/tsl-core.js";
import {
  parameter,
  pass,
  passTexture,
  reflector,
  RenderOutputNode,
  rtt,
  stack,
  subBuild,
} from "../src/compat/tsl-pipeline.js";

function evaluate(color) {
  const builder = new ShaderGraphBuilder("screen");
  builder.output.color = vec4(color).build(builder);
  return evaluateScreenGraph(builder.graph(), { uv: [0, 0] });
}

it("resizes and rotates pass history while applying logical viewport coordinates", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 2, 0.1, 100);
  const color = pass(scene, camera, { clearColor: [0, 0.25, 0.5, 1] });
  const renderer = { render: vi.fn() };
  const first = color.getTexture();
  const previous = color.getPreviousTextureNode().value;
  try {
    expect(first).not.toBe(previous);
    expect(color.getPreviousTexture()).toBe(previous);
    color.toggleTexture();
    expect(color.getTextureNode().value).toBe(previous);
    expect(color.getPreviousTexture()).toBe(first);

    color.setResolution(0.5);
    expect(color.getResolution()).toBe(0.5);
    color.setSize(24, 16);
    expect([
      first.width,
      first.height,
      previous.width,
      previous.height,
    ]).toEqual([12, 8, 12, 8]);
    color.setViewport(new Vector4(4, 2, 16, 12));
    color.render({ native: renderer });
    const [root, viewports, , target] = renderer.render.mock.calls[0];
    expect(root).toBe(scene.native);
    expect(viewports[0]).toMatchObject({
      camera: camera.native,
      normalized: false,
      x: 2,
      y: 1,
      width: 8,
      height: 6,
      clearColor: [0, 0.25, 0.5, 1],
    });
    expect(target.colorTexture).toBe(first);

    color.setViewport(2, 4, 10, 6);
    color.render(renderer);
    expect(renderer.render.mock.calls[1][1][0]).toMatchObject({
      x: 1,
      y: 3,
      width: 5,
      height: 3,
    });
    expect(renderer.render.mock.calls[1][3].colorTexture).toBe(previous);
    expect(() => passTexture(first, color)).toThrow(TypeError);
  } finally {
    color.dispose();
    scene.dispose();
    camera.dispose();
  }
  expect(first.disposed).toBe(true);
  expect(previous.disposed).toBe(true);
});

it("projects a scaled reflection capture and skips a mirror that faces away", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 2, 0.1, 100);
  const mirror = new Object3D();
  const reflection = reflector({ resolutionScale: 0.5 });
  const renderer = { capabilities: { backend: "webgpu" }, render: vi.fn() };
  const output = { width: 20, height: 12, clearColor: [0, 0.25, 0.5, 1] };
  try {
    scene.add(mirror);
    reflection.target = mirror;
    expect(reflection.target).toBe(mirror);
    expect(Reflect.set(reflection, "isReflectorNode", false)).toBe(false);
    camera.position.z = 5;
    camera.updateMatrixWorld();
    expect(reflection.update({ native: renderer }, scene, camera, output)).toBe(
      true,
    );
    const { capture, uvProjection, flipY } = reflection.reflector;
    expect([capture.width, capture.height, flipY]).toEqual([10, 6, true]);
    expect(renderer.render.mock.calls[0][3]).toBe(capture);
    const projection = uvProjection.toArray();
    camera.position.z = -5;
    camera.updateMatrixWorld();
    expect(reflection.update(renderer, scene, camera, output)).toBe(false);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(uvProjection.toArray()).toEqual(projection);
  } finally {
    reflection.dispose();
    scene.dispose();
    camera.dispose();
  }
});

it("resizes render textures and redraws when automatic updates are enabled", () => {
  const source = new RenderTarget({ width: 16, height: 8, depth: false });
  const color = vec4(0.125, 0.25, 0.5, 1);
  const texture = rtt(color, 12, 8, { autoUpdate: false });
  const renderer = { renderEffect: vi.fn() };
  try {
    texture.resolutionScale = 0.5;
    expect(texture.getResolutionScale()).toBe(0.5);
    const result = texture.update({ native: renderer }, source.colorTexture);
    expect(texture.getTextureNode().value).toBe(result);
    expect([result.width, result.height]).toEqual([6, 4]);
    texture.update(renderer, source.colorTexture);
    expect(renderer.renderEffect).toHaveBeenCalledTimes(1);
    const draw = renderer.renderEffect.mock.calls[0][0];
    expect(draw.source).toBe(source.colorTexture);
    expect(draw.target.colorTexture).toBe(result);
    expect(evaluateScreenGraph(draw.effect.graph, { uv: [0, 0] })).toEqual([
      0.125, 0.25, 0.5, 1,
    ]);

    expect(texture.setResolutionScale(0.25)).toBe(texture);
    texture.setSize(24, 16);
    texture.autoUpdate = true;
    expect(texture.update(renderer, source.colorTexture)).toBe(result);
    expect(texture.update(renderer, source.colorTexture)).toBe(result);
    expect(renderer.renderEffect).toHaveBeenCalledTimes(3);
    expect([result.width, result.height]).toEqual([6, 4]);
  } finally {
    texture.dispose();
    source.dispose();
  }
});

it("preserves linear output for an unknown tone mapping and encodes sRGB when requested", () => {
  const color = vec4(0.25, 0.25, 0.25, 0.5);
  expect(evaluate(new RenderOutputNode(color, 99).toNode())).toEqual([
    0.25, 0.25, 0.25, 0.5,
  ]);
  const output = evaluate(new RenderOutputNode(color, 0, "srgb").toNode());
  expect(output.slice(0, 3)).toEqual([output[0], output[0], output[0]]);
  const encoded = (1.055 * 0.5 ** 0.41666 - 0.055) * 0.5;
  expect(output[0]).toBeCloseTo(encoded, 6);
  expect(output[3]).toBe(0.5);
});

it("supplies an identity matrix and composes named shader layers", () => {
  const point = vec3(0.25, 0.5, 0.75);
  const transformed = subBuild(parameter("mat3").mul(point), "transform");
  const defaultValue = subBuild(stack([]), "defaults");
  expect(evaluate(vec4(transformed, defaultValue))).toEqual([
    0.25, 0.5, 0.75, 0,
  ]);
});
