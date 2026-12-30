import { afterEach, it, expect, vi } from "vitest";
import * as F from "../src/compat/webgpu.js";
import { EffectComposer } from "../src/compat/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "../src/compat/addons/postprocessing/OutputPass.js";
import { RenderPass } from "../src/compat/addons/postprocessing/RenderPass.js";
import { FXAAPass } from "../src/compat/addons/postprocessing/FXAAPass.js";
import {
  Pass,
  FullScreenQuad,
  drawEffect,
} from "../src/compat/addons/postprocessing/Pass.js";
import { outputEffect } from "../src/compat/output-effect.js";

afterEach(() => vi.restoreAllMocks());

// Keep compatibility resources real. Replace only the browser device boundary.
async function pipeline(half = true) {
  const renderer = new F.WebGPURenderer({
    canvas: { width: 15, height: 9, getContext: () => null },
  });
  const backend = renderer.native;
  vi.spyOn(backend, "capabilities", "get").mockReturnValue({
    floatRenderTargets: half,
    maxTextureSize: 8192,
  });
  vi.spyOn(backend, "initialize").mockResolvedValue();
  vi.spyOn(backend, "resize").mockImplementation(() => {});
  vi.spyOn(backend, "nativeDevice", "get").mockReturnValue({});
  const render = vi.spyOn(backend, "render").mockImplementation(() => {});
  const effect = vi.spyOn(backend, "renderEffect").mockImplementation(() => {});
  await renderer.init();
  renderer.setPixelRatio(1.5);
  const composer = new EffectComposer(renderer);
  return {
    renderer,
    composer,
    render,
    effect,
    scene: new F.Scene(),
    camera: new F.PerspectiveCamera(),
  };
}

it("routes live passes, delta seconds and linear targets in order, presenting once", async () => {
  const { composer, renderer, render, effect, scene, camera } =
    await pipeline();
  const scenePass = new RenderPass(scene, camera),
    fx = new FXAAPass(),
    output = new OutputPass(),
    tail = new Pass();
  tail.enabled = false;
  composer.addPass(scenePass);
  composer.addPass(output);
  composer.insertPass(fx, 1);
  composer.addPass(tail);
  const draw = vi.spyOn(output, "render");
  const { renderTarget1: a, renderTarget2: b } = composer;
  expect([a.width, b.height, a.native.format]).toEqual([22, 13, "rgba16float"]);
  expect(composer.isLastEnabledPass(1)).toBe(false);
  expect(composer.isLastEnabledPass(2)).toBe(true);
  composer.render(0.05);
  expect(render.mock.calls[0][3]).toBe(b.native);
  expect(effect.mock.calls[0][0]).toEqual({
    kind: "effect",
    source: b.texture,
    target: a.native,
    effect: { kind: "fxaa", variant: "r187" },
  });
  expect(effect.mock.calls[1][0]).toEqual({
    kind: "effect",
    source: a.texture,
    target: null,
    effect: { kind: "output-transform" },
  });
  expect(draw.mock.calls[0]).toEqual([renderer, b, a, 0.05, false]);
  expect(composer.readBuffer).toBe(b);
  expect(output.renderToScreen).toBe(true);
  expect(fx.renderToScreen).toBe(false);
  expect(scenePass.isRenderPass).toBe(true);
  expect(fx.isPass).toBe(true);
  composer.removePass(fx);
  composer.removePass(fx);
  composer.renderToScreen = false;
  composer.render();
  expect(draw.mock.calls[1][3]).toBeGreaterThanOrEqual(0);
  expect(composer.readBuffer).toBe(a);
  expect(effect.mock.calls.at(-1)[0]).toMatchObject({
    target: a.native,
    effect: { kind: "copy" },
  });
  composer.swapBuffers();
  expect(composer.readBuffer).toBe(b);
  composer.dispose();
  expect(a.native.disposed && b.native.disposed).toBe(true);
  expect(output.disposed).toBe(false);
  expect(() => composer.reset()).toThrow(/disposed/);
  composer.dispose();
});

it("resizes, preserves a supplied target and reclaims only owned surfaces", async () => {
  const { renderer, composer } = await pipeline(false);
  const fx = new FXAAPass();
  const resize = vi.spyOn(fx, "setSize");
  composer.addPass(fx);
  const previous = composer.readBuffer;
  expect(previous.native.format).toBe("rgba8");
  composer.setPixelRatio(2);
  expect(resize).toHaveBeenLastCalledWith(30, 18);
  composer.setSize(0, 9);
  composer.render();
  expect(resize).toHaveBeenLastCalledWith(1, 18);
  composer.setSize(16, 14);
  expect(resize).toHaveBeenLastCalledWith(32, 28);
  const target = new F.WebGLRenderTarget(5, 4, {
    depthBuffer: false,
    samples: 4,
  });
  composer.reset(target);
  expect(previous.native.disposed).toBe(true);
  expect(composer.writeBuffer).toBe(target);
  expect(composer.readBuffer.native.samples).toBe(4);
  expect(composer.readBuffer.depthBuffer).toBe(false);
  expect(resize).toHaveBeenLastCalledWith(5, 4);
  composer.setSize(7, 8);
  expect(target.width).toBe(7);
  const scratch = composer.readBuffer;
  composer.reset();
  expect(scratch.native.disposed).toBe(true);
  expect(target.native.disposed).toBe(false);
  expect(resize).toHaveBeenLastCalledWith(22, 13);
  const live = composer.readBuffer;
  resize.mockImplementationOnce(() => {
    throw new Error("resize rejected");
  });
  expect(() => composer.reset(target)).toThrow(/resize rejected/);
  expect(composer.readBuffer).toBe(live);
  expect(target.native.disposed).toBe(false);
  composer.reset(live);
  expect(live.native.disposed).toBe(false);
  composer.reset(live);
  composer.dispose();
  expect(live.native.disposed).toBe(true);
  const hdr = new F.WebGLRenderTarget(4, 4, { type: F.HalfFloatType });
  const oversampled = new F.WebGLRenderTarget(4, 4, { samples: 8 });
  expect(() => new EffectComposer(renderer, hdr)).toThrow(/half-float/);
  expect(() => new EffectComposer(renderer, oversampled)).toThrow(
    /sample count/,
  );
  hdr.dispose();
  oversampled.dispose();
  const borrowed = new EffectComposer(renderer, target);
  borrowed.dispose();
  expect(target.native.disposed).toBe(false);
  target.dispose();
});

it("validates sizes, targets, pass state and unsupported full-screen operations", async () => {
  const { composer, renderer } = await pipeline();
  const { writeBuffer: a, readBuffer: b } = composer;
  const base = new Pass(),
    fx = new FXAAPass(),
    bad = new F.WebGLRenderTarget();
  const cube = new F.WebGLCubeRenderTarget(2);
  bad.dispose();
  expect(() => composer.reset(cube)).toThrow(/live 2D/);
  expect(() => composer.reset(bad)).toThrow(/live 2D/);
  expect(() => composer.setSize(-1, 4)).toThrow(/Invalid/);
  expect(() => composer.setPixelRatio(0)).toThrow(/Invalid/);
  expect(() => composer.setSize(9000, 1)).toThrow(/texture limit/);
  expect(() => composer.setSize(4096, 4096)).toThrow(/raster/);
  expect(() => composer.render(-1)).toThrow(/delta/);
  expect(() => composer.insertPass(base, -1)).toThrow(/index/);
  expect(() => composer.addPass({})).toThrow(/live Pass/);
  expect(() => fx.setSize(0, NaN)).toThrow(/FXAA/);
  expect(() => fx.render(renderer, a, b, 0, true)).toThrow(/mask/);
  expect(() => fx.render(renderer, a, a)).toThrow(/feedback/);
  expect(() => fx.render(renderer, a, bad)).toThrow(/disposed/);
  expect(() => fx.render(renderer, a, cube)).toThrow(/two-dimensional/);
  expect(() =>
    drawEffect(renderer, b, a, { kind: "grade", exposure: NaN }),
  ).toThrow();
  composer.addPass(base);
  expect(() => composer.render()).toThrow(/Implement Pass/);
  base.dispose();
  expect(() => composer.render()).toThrow(/disposed/);
  fx.dispose();
  expect(() => fx.render(renderer, a, b)).toThrow(/disposed/);
  const waiting = new F.WebGPURenderer({ canvas: { width: 1, height: 1 } });
  expect(() => new OutputPass().render(waiting, a, b)).toThrow(/init/);
  cube.dispose();
  composer.dispose();
});

it("restores prior cube target, face, mip and public state across a failed custom pass", async () => {
  const { composer, renderer } = await pipeline();
  const prior = new F.WebGLCubeRenderTarget(4, { generateMipmaps: true });
  renderer.setRenderTarget(prior, 2, 1);
  renderer.setClearColor(0x123456, 0.3);
  const first = new Pass(),
    second = new Pass();
  first.render = () => {};
  second.render = () => {
    renderer.setRenderTarget(null);
    renderer.setClearColor(0xffffff);
    renderer.autoClear = false;
    renderer.outputColorSpace = F.LinearSRGBColorSpace;
    renderer.toneMapping = F.CineonToneMapping;
    renderer.toneMappingExposure = 2;
    composer.render();
  };
  composer.addPass(first);
  composer.addPass(second);
  const before = composer.readBuffer;
  expect(() => composer.render()).toThrow(/re-enter/);
  expect(composer.readBuffer).toBe(before);
  expect(renderer.getRenderTarget()).toBe(prior);
  expect(renderer.getActiveCubeFace()).toBe(2);
  expect(renderer.getActiveMipmapLevel()).toBe(1);
  expect(renderer.getClearColor(new F.Color()).getHex()).toBe(0x123456);
  expect(renderer.getClearAlpha()).toBe(0.3);
  expect(renderer.autoClear).toBe(true);
  expect(renderer.toneMapping).toBe(F.NoToneMapping);
  expect(renderer.toneMappingExposure).toBe(1);
  expect(renderer.outputColorSpace).toBe(F.SRGBColorSpace);
  composer.removePass(second);
  composer.render();
  prior.dispose();
  composer.dispose();
});

it("borrows override materials, restoring original bindings on draw errors", async () => {
  const { composer, render, scene, camera, renderer } = await pipeline();
  const mesh = new F.Mesh(new F.BoxGeometry()),
    fixed = new F.Mesh(new F.BoxGeometry());
  fixed.material.allowOverride = false;
  const original = mesh.material,
    geometry = mesh.native.bindGeometry,
    immutable = fixed.material;
  const override = new F.MeshBasicMaterial({ wireframe: true });
  scene.add(mesh, fixed);
  const pass = new RenderPass(scene, camera, override, 0xff0000, 0.5);
  render.mockImplementationOnce((_root, views) => {
    expect(views[0].clearColor).toEqual([1, 0, 0, 0.5]);
    expect(mesh.native.material).toBe(override.native);
    expect(fixed.material).toBe(immutable);
    throw new Error("draw failed");
  });
  const run = () =>
    pass.render(renderer, composer.writeBuffer, composer.readBuffer);
  expect(run).toThrow(/draw failed/);
  expect(mesh.material).toBe(original);
  expect(mesh.native.material).toBe(original.native);
  expect(mesh.native.bindGeometry).toBe(geometry);
  expect(renderer.getRenderTarget()).toBeNull();
  expect(renderer.getClearAlpha()).toBe(1);
  pass.overrideMaterial = {};
  expect(run).toThrow(/override/);
  pass.overrideMaterial = null;
  pass.clear = false;
  run();
  expect(render.mock.calls.at(-1)[1][0].clearColor).toBeUndefined();
  composer.dispose();
  expect(run).toThrow(/disposed/);
});

it("validates every builtin output operator and reuses the linear graph across exposure edits", async () => {
  const { composer, renderer, effect } = await pipeline();
  const output = new OutputPass();
  composer.addPass(output);
  for (const mode of [1, 2, 3, 4, 6, 7]) {
    renderer.toneMapping = mode;
    renderer.toneMappingExposure = 1.5;
    composer.render();
    expect(effect.mock.calls.at(-1)[0].effect).toMatchObject({
      kind: "output-transform",
      exposure: 1.5,
    });
    renderer.outputColorSpace = F.LinearSRGBColorSpace;
    composer.render();
    const graph = effect.mock.calls.at(-1)[0].effect;
    expect(graph.kind).toBe("graph");
    expect(graph.graph.domain).toBe("screen");
    renderer.toneMappingExposure = 2;
    composer.render();
    expect(effect.mock.calls.at(-1)[0].effect.graph).toBe(graph.graph);
    expect(effect.mock.calls.at(-1)[0].effect.uniforms.exposure).toBe(2);
    renderer.outputColorSpace = F.SRGBColorSpace;
  }
  expect(() => outputEffect(F.CustomToneMapping, 1, true)).toThrow(
    /unsupported/,
  );
  expect(() => outputEffect(2, -1, true)).toThrow(/exposure/);
  composer.dispose();
});

it("reuses the full screen mesh, accepts native-backed materials and disposes only its own geometry", async () => {
  const { renderer, render } = await pipeline();
  const quad = new FullScreenQuad();
  expect(() => quad.render(renderer)).toThrow(/material/);
  expect(() => new FullScreenQuad({})).toThrow(/Material/);
  const first = new F.MeshBasicMaterial(),
    second = new F.MeshBasicMaterial();
  quad.material = first;
  quad.render(renderer);
  const mesh = render.mock.calls[0][0];
  expect(quad.material).toBe(first);
  quad.material = second;
  quad.render(renderer);
  expect(render.mock.calls[1][0]).toBe(mesh);
  expect(mesh.material).toBe(second.native);
  const geometry = mesh.bindGeometry;
  quad.dispose();
  quad.dispose();
  expect(geometry.disposed).toBe(true);
  expect(first.native.disposed || second.native.disposed).toBe(false);
  expect(() => quad.render(renderer)).toThrow(/disposed/);
});
