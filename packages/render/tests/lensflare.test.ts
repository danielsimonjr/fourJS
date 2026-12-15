import { expect, it } from "vitest";
import {
  Group,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Lensflare,
  LensflareElement,
  createLensflarePasses,
  RenderTarget,
  Texture,
  validateEffectRenderPass,
} from "../src/index.js";

it("reprojects source transforms, live optical settings, layer masks and target depth conventions without rebuilding the graph", () => {
  const source = new RenderTarget({
      width: 64,
      height: 64,
      depthTexture: true,
    }),
    target = new RenderTarget({ width: 64, height: 64 });
  const flare = new Lensflare(),
    parent = new Group(),
    camera = new OrthographicCamera({ near: 1, far: 9 });
  parent.add(flare);
  parent.position.set(0.5, 0, -5);
  const texture = new Texture({ width: 1, height: 1 }),
    replacement = new Texture({ width: 1, height: 1 });
  const element = new LensflareElement(texture);
  flare.addElement(element);
  const view = createFullscreenViewport(camera);
  const [pass] = createLensflarePasses({ flare, view, source, target });
  validateEffectRenderPass(pass);
  expect(pass.effect.kind).toBe("graph");
  if (pass.effect.kind !== "graph")
    throw new Error("Expected native shader graph");
  const u = pass.effect.uniforms!;
  expect(u.light).toEqual([0.75, 0.5, 0.5, 1]);
  const firstViewport = u.viewport;
  source.resize(101, 55);
  Object.assign(view, { x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  expect(u.viewport).toEqual([51 / 101, 28 / 55, 50 / 101, 27 / 55]);
  expect(firstViewport).toEqual([0, 0, 1, 1]);
  Object.assign(view, { x: 0, y: 0, width: 1, height: 1 });
  element.size = 6;
  element.distance = 1;
  element.color = [0.1, 0.2, 0.3];
  element.texture = replacement;
  expect(u.shape0).toEqual([6, 1]);
  expect(u.tint0).toEqual(element.color);
  expect(pass.effect.textures!.element0).toBe(replacement);
  source.reversedDepthBuffer = true;
  expect(u.light).toEqual([0.75, 0.5, 0.5, -1]);
  source.resize(128, 64);
  expect(u.pixel).toEqual([1 / 128, 1 / 64]);
  for (const z of [1, -0.5, -20]) {
    parent.position.set(0, 0, z);
    expect(u.light).toEqual([0, 0, 0, 0]);
  }
  parent.position.set(0, 0, -5);
  parent.enabled = false;
  expect(u.light).toEqual([0, 0, 0, 0]);
  parent.enabled = true;
  flare.visible = false;
  expect(u.light).toEqual([0, 0, 0, 0]);
  flare.visible = true;
  view.layerMask = 0;
  expect(u.light).toEqual([0, 0, 0, 0]);
  source.dispose();
  target.dispose();
  texture.dispose();
  replacement.dispose();
});
it("composes arbitrary element counts within eight texture bindings, reusing two scratch targets", () => {
  const source = new RenderTarget({
      width: 32,
      height: 32,
      depthTexture: true,
    }),
    make = () => new RenderTarget({ width: 32, height: 32 });
  const flare = new Lensflare(),
    view = createFullscreenViewport(new OrthographicCamera()),
    target = make(),
    a = make(),
    b = make(),
    texture = new Texture({ width: 1, height: 1 });
  const options = { source, flare, view, target };
  expect(createLensflarePasses(options)[0].effect.kind).toBe("copy");
  for (let i = 0; i < 22; i++) flare.addElement(new LensflareElement(texture));
  expect(() => createLensflarePasses(options)).toThrow();
  expect(() =>
    createLensflarePasses({ ...options, scratch: [a, a] }),
  ).toThrow();
  expect(() => createLensflarePasses({ ...options, source: a })).toThrow();
  expect(() => createLensflarePasses({ ...options, target: source })).toThrow();
  const passes = createLensflarePasses({ ...options, scratch: [a, b] });
  expect(passes.map((p) => p.target)).toEqual([a, b, a, target]);
  for (const pass of passes) validateEffectRenderPass(pass);
  const [first, second, third, fourth] = passes.map((p) =>
    p.effect.kind === "graph" ? p.effect.textures?.previous : undefined,
  );
  expect([first, second, third, fourth]).toEqual([
    undefined,
    a.colorTexture,
    b.colorTexture,
    a.colorTexture,
  ]);
  for (const t of [source, target, a, b, texture]) t.dispose();
});
