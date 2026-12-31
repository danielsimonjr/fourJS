import { afterEach, it, expect, vi } from "vitest";
import { liveRenderTargetCount } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import * as F from "../src/compat/webgpu.js";
import { EffectComposer } from "../src/compat/addons/postprocessing/EffectComposer.js";
import { BloomPass } from "../src/compat/addons/postprocessing/BloomPass.js";
import { UnrealBloomPass } from "../src/compat/addons/postprocessing/UnrealBloomPass.js";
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
  vi.spyOn(backend, "resize").mockImplementation((width, height, ratio = 1) => {
    renderer.domElement.width = Math.max(1, Math.round(width * ratio));
    renderer.domElement.height = Math.max(1, Math.round(height * ratio));
  });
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

it.each([OutputPass, BloomPass, UnrealBloomPass])(
  "applies physical canvas bounds only to the final %s draw",
  async (Effect) => {
    const { composer, renderer, effect } = await pipeline();
    const previous = new F.WebGLRenderTarget(2, 2);
    const fx = new FXAAPass(),
      output = new Effect();
    composer.addPass(fx);
    composer.addPass(output);
    renderer.setRenderTarget(previous);
    renderer.setViewport(2, 1, 10, 6);
    renderer.setScissor(4, 2, 5, 3);
    renderer.setScissorTest(true);
    const rect = { x: 3, y: 1, width: 15, height: 9 };
    try {
      composer.render();
      const draws = effect.mock.calls.map(([pass]) => pass);
      expect(draws.length).toBeGreaterThan(1);
      for (const stage of draws.slice(0, -1)) {
        expect(stage.target).toBeTruthy();
        expect(stage.rect).toBeUndefined();
        expect(stage.scissor).toBeUndefined();
      }
      expect(draws.at(-1)).toMatchObject({
        target: null,
        rect,
        scissor: { x: 6, y: 3, width: 7, height: 4 },
      });
      expect(renderer.getRenderTarget()).toBe(previous);
      expect(renderer.getViewport(new F.Vector4()).toArray()).toEqual([
        2, 1, 10, 6,
      ]);
      expect(renderer.getScissor(new F.Vector4()).toArray()).toEqual([
        4, 2, 5, 3,
      ]);
      renderer.setScissorTest(false);
      composer.render();
      const presented = effect.mock.lastCall[0];
      expect(presented.rect).toEqual(rect);
      expect(presented.scissor).toBeUndefined();
      composer.renderToScreen = false;
      effect.mockClear();
      composer.render();
      for (const [stage] of effect.mock.calls) {
        expect(stage.target).toBeTruthy();
        expect(stage.rect).toBeUndefined();
        expect(stage.scissor).toBeUndefined();
      }
    } finally {
      renderer.setRenderTarget(null);
      previous.dispose();
      fx.dispose();
      output.dispose();
      composer.dispose();
      renderer.dispose();
    }
  },
);

it("keeps a partly offscreen WebGL viewport distinct from its scissor", () => {
  const backend = WebglRenderer.prototype;
  vi.spyOn(backend, "initialized", "get").mockReturnValue(true);
  vi.spyOn(backend, "initialize").mockResolvedValue();
  const renderer = new F.WebGLRenderer({
    canvas: { width: 16, height: 8, getContext: () => null },
  });
  const effect = vi
    .spyOn(renderer.native, "renderEffect")
    .mockImplementation(() => {});
  const input = new F.WebGLRenderTarget(6, 6);
  const output = new OutputPass();
  output.renderToScreen = true;
  try {
    renderer.setViewport(-2, 1, 12, 5);
    renderer.setScissor(0, 2, 4, 2);
    renderer.setScissorTest(true);
    output.render(renderer, input, input);
    expect(effect.mock.lastCall[0]).toMatchObject({
      target: null,
      rect: { x: -2, y: 1, width: 12, height: 5 },
      scissor: { x: 0, y: 2, width: 4, height: 2 },
    });
  } finally {
    input.dispose();
    output.dispose();
    renderer.dispose();
  }
});

it("clips full canvas output independently and avoids empty or invalid GPU draws", async () => {
  const { composer, renderer, effect } = await pipeline();
  const output = new OutputPass();
  composer.addPass(output);
  try {
    renderer.setScissor(1, 1, 5, 3);
    renderer.setScissorTest(true);
    composer.render();
    expect(effect.mock.lastCall[0].rect).toBeUndefined();
    expect(effect.mock.lastCall[0].scissor).toEqual({
      x: 1,
      y: 1,
      width: 7,
      height: 4,
    });
    effect.mockClear();
    renderer.setViewport(9, 1, 1, 1);
    composer.render();
    renderer.setScissorTest(false);
    renderer.setViewport(1, 1, 0, 2);
    composer.render();
    renderer.setViewport(-1, 1, 3, 2);
    expect(() => composer.render()).toThrow(/WebGPU/);
    renderer.setViewport(2, 2, 14, 4);
    expect(() => composer.render()).toThrow(/WebGPU/);
    renderer.setDrawingBufferSize(0, 9, 1);
    composer.render();
    expect(effect).not.toHaveBeenCalled();
  } finally {
    output.dispose();
    composer.dispose();
    renderer.dispose();
  }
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

it("keeps borrowed targets and logical sizing intact when a pass rejects the new size", async () => {
  const { composer } = await pipeline();
  const borrowed = new F.WebGLRenderTarget(8, 8);
  composer.reset(borrowed);
  const bloom = new BloomPass();
  composer.addPass(bloom);
  const surfaces = [
    borrowed,
    composer.readBuffer,
    bloom.renderTargetX,
    bloom.renderTargetY,
  ];
  const sizes = () => surfaces.map((t) => [t.width, t.height]);
  const versions = () => surfaces.map((t) => t.native.version);
  const initial = versions();
  // A full-sized RGBA8 target fits, but the floating bloom intermediates would not.
  expect(() => composer.setSize(4096, 4096)).toThrow(/64 MiB/);
  expect(sizes()).toEqual(Array(4).fill([8, 8]));
  expect(versions()).toEqual(initial);
  composer.setPixelRatio(2);
  expect(sizes()).toEqual(Array(4).fill([16, 16]));
  expect(() => composer.setPixelRatio(512)).toThrow(/64 MiB/);
  composer.setSize(3, 5);
  expect(sizes()).toEqual(Array(4).fill([6, 10]));
  const resized = versions();
  composer.setSize(3, 5);
  expect(versions()).toEqual(resized);
  const resize = composer.readBuffer.setSize.bind(composer.readBuffer);
  vi.spyOn(composer.readBuffer, "setSize").mockImplementationOnce((w, h) => {
    resize(w, h);
    throw new Error("attachment rejected");
  });
  expect(() => composer.setSize(7, 8)).toThrow(/attachment rejected/);
  expect(sizes()).toEqual(Array(4).fill([6, 10]));
  borrowed.dispose();
  expect(() => composer.setSize(3, 5)).toThrow(/disposed/);
  composer.dispose();
  bloom.dispose();
});

it("restores earlier passes and preserves the original error even if a rollback hook fails", async () => {
  const { composer } = await pipeline();
  const first = new BloomPass();
  const last = new Pass();
  composer.addPass(first);
  composer.addPass(last);
  const current = composer.readBuffer;
  const replacement = new F.WebGLRenderTarget(32, 24);
  const count = liveRenderTargetCount();
  last.setSize = (width) => {
    throw new Error(width === 32 ? "size refused" : "rollback refused");
  };
  expect(() => composer.reset(replacement)).toThrow(/size refused/);
  expect(composer.readBuffer).toBe(current);
  expect(first.renderTargetX.width).toBe(current.width);
  expect(first.renderTargetY.height).toBe(current.height);
  expect(liveRenderTargetCount()).toBe(count);
  expect(replacement.native.disposed).toBe(false);
  composer.removePass(last);
  composer.reset(replacement);
  expect(first.renderTargetX.width).toBe(32);
  replacement.dispose();
  first.dispose();
  composer.dispose();
});

it("rejects reentrant mutation from sizing hooks and releases abandoned buffer pairs", async () => {
  const { composer } = await pipeline();
  const count = liveRenderTargetCount();
  const custom = new Pass();
  custom.setSize = () => composer.dispose();
  expect(() => composer.addPass(custom)).toThrow(/re-enter/);
  expect(composer.passes).toHaveLength(0);
  custom.setSize = () => {};
  composer.addPass(custom);
  const current = composer.readBuffer;
  custom.setSize = () => composer.dispose();
  expect(() => composer.reset()).toThrow(/re-enter/);
  expect(liveRenderTargetCount()).toBe(count);
  custom.setSize = () => composer.reset();
  expect(() => composer.setSize(4, 8)).toThrow(/re-enter/);
  custom.setSize = () => composer.swapBuffers();
  expect(() => composer.setPixelRatio(2)).toThrow(/re-enter/);
  expect(composer.readBuffer).toBe(current);
  composer.removePass(custom);
  composer.dispose();
  expect(liveRenderTargetCount()).toBe(count - 2);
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

it("overrides newly selected LOD levels on the switching frame and restores both after a failed draw", async () => {
  const { composer, render, scene, camera } = await pipeline();
  const near = new F.Mesh(new F.BoxGeometry());
  const far = new F.Mesh(new F.BoxGeometry());
  const originals = [near.material, far.material];
  scene.add(new F.LOD().addLevel(near, 0).addLevel(far, 5));
  const override = new F.MeshBasicMaterial();
  const pass = new RenderPass(scene, camera, override);
  composer.addPass(pass);
  composer.renderToScreen = false;
  render.mockImplementation(() => {
    const visible = camera.position.z < 5 ? near : far;
    expect(visible.visible).toBe(true);
    expect(visible.native.material).toBe(override.native);
    if (camera.position.z === 10) throw new Error("draw failed");
  });
  for (const z of [1, 10, 1]) {
    camera.position.z = z;
    if (z === 10) expect(() => composer.render()).toThrow(/draw failed/);
    else composer.render();
    for (const [i, mesh] of [near, far].entries()) {
      expect(mesh.material).toBe(originals[i]);
      expect(mesh.native.material).toBe(originals[i].native);
    }
  }
  expect(render).toHaveBeenCalledTimes(3);
  for (const mesh of [near, far]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.dispose();
  }
  override.dispose();
  composer.dispose();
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
