import { it, expect } from "vitest";
import {
  liveRenderTargetCount,
  renderTargetMemoryBytes,
  validateEffectRenderPass,
} from "@fourjs/render";
import { threeAliases } from "../src/compat/aliases.js";
import { WebGLRenderTarget } from "../src/compat/render-target.js";
import { Vector2 } from "../src/compat/math.js";
import { EffectComposer } from "../src/compat/addons/postprocessing/EffectComposer.js";
import { BloomPass } from "../src/compat/addons/postprocessing/BloomPass.js";
import { UnrealBloomPass } from "../src/compat/addons/postprocessing/UnrealBloomPass.js";
import { FilmPass } from "../src/compat/addons/postprocessing/FilmPass.js";
import { DotScreenPass } from "../src/compat/addons/postprocessing/DotScreenPass.js";

it("loads four exact postprocessing aliases through the built package exports", async () => {
  const aliases = threeAliases("fourJS");
  const { Pass } = await import("fourJS/compat/addons/postprocessing/Pass.js");
  for (const name of [
    "BloomPass",
    "UnrealBloomPass",
    "FilmPass",
    "DotScreenPass",
  ]) {
    const path = "addons/postprocessing/" + name + ".js";
    const entry = aliases["three/" + path];
    expect(entry).toBe("fourJS/compat/" + path);
    expect(aliases["three/" + path.slice(0, -3)]).toBeUndefined();
    const module = await import(/* @vite-ignore */ entry);
    const pass = new module[name]();
    try {
      expect(pass).toBeInstanceOf(Pass);
    } finally {
      pass.dispose();
    }
  }
}, 30000);

const memory = () => [liveRenderTargetCount(), renderTargetMemoryBytes()];
function capture() {
  const steps = [];
  const capabilities = { floatRenderTargets: true, maxTextureSize: 8192 };
  const renderer = {
    getSize: (size) => size.set(32, 16),
    getPixelRatio: () => 1,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearColor: (color) => color,
    getClearAlpha: () => 1,
    setClearColor() {},
    setRenderTarget() {},
    capabilities,
    native: {
      initialized: true,
      capabilities,
      renderEffect(pass) {
        validateEffectRenderPass(pass);
        expect(pass.source.renderTarget).not.toBe(pass.target);
        steps.push(pass);
      },
    },
  };
  return { renderer, steps };
}

it("composes in-place bloom before a swapping film pass, with independent target ownership", () => {
  const before = memory();
  const { renderer, steps } = capture();
  const composer = new EffectComposer(renderer);
  const bloom = new BloomPass(),
    film = new FilmPass(0.25, true);
  composer.addPass(bloom);
  composer.addPass(film);
  composer.renderToScreen = false;
  const { readBuffer, writeBuffer } = composer;
  const x = bloom.renderTargetX.native,
    y = bloom.renderTargetY.native;
  expect(bloom.needsSwap).toBe(false);
  composer.render(0.25);
  expect(steps.map((p) => p.target)).toEqual([
    x,
    y,
    x,
    readBuffer.native,
    writeBuffer.native,
  ]);
  expect(steps[0].effect.uniforms.weight24).toBeGreaterThan(0);
  expect(steps[2].effect.textures.bloom).toBe(y.colorTexture);
  expect(steps[3].effect.kind).toBe("copy");
  expect(steps[4].effect.uniforms).toEqual({
    intensity: 0.25,
    time: 0.25,
    grayscale: 1,
  });
  expect(film.uniforms.tDiffuse.value).toBe(readBuffer.texture);
  expect(composer.readBuffer).toBe(writeBuffer);
  const version = x.version;
  steps.length = 0;
  film.enabled = false;
  composer.renderToScreen = true;
  bloom.combineUniforms.strength.value = 1.5;
  composer.render(1);
  expect(steps.map((p) => p.target)).toEqual([x, y, null]);
  expect(steps[2].effect.uniforms.strength).toBe(1.5);
  expect(film.uniforms.time.value).toBe(0.25);
  expect(x.version).toBe(version);
  composer.setSize(19, 13);
  expect([x, y].map((t) => [t.width, t.height])).toEqual([
    [19, 13],
    [19, 13],
  ]);
  composer.dispose();
  expect(bloom.disposed).toBe(false);
  bloom.dispose();
  film.dispose();
  expect(film.uniforms.tDiffuse.value).toBeNull();
  expect(memory()).toEqual(before);
});

it("centers and renormalizes short Gaussian kernels and supports explicit swapping", () => {
  const before = memory();
  const { renderer, steps } = capture();
  const pass = new BloomPass(0.75, 3, 1);
  const write = new WebGLRenderTarget(5, 3),
    read = new WebGLRenderTarget(5, 3);
  pass.needsSwap = true;
  pass.render(renderer, write, read);
  expect(steps).toHaveLength(3);
  expect(steps[2].target).toBe(write.native);
  const middle = 1 / (1 + 2 * Math.exp(-0.5));
  for (const { effect } of steps.slice(0, 2)) {
    const { weight0, weight1, weight2, weight3 } = effect.uniforms;
    expect(weight1).toBeCloseTo(middle, 12);
    expect(weight0).toBe(weight2);
    expect(weight0 + weight1 + weight2).toBeCloseTo(1, 12);
    expect(weight3).toBeUndefined();
  }
  expect(steps[0].effect.uniforms.increment).toEqual([1 / 512, 0]);
  expect(steps[1].effect.uniforms.increment).toEqual([0, 1 / 512]);
  pass.renderTargetY.dispose();
  expect(() => pass.render(renderer, write, read)).toThrow(/disposed/);
  for (const resource of [pass, write, read]) resource.dispose();
  expect(memory()).toEqual(before);
});

it("resizes and tints five bloom levels and releases every scratch surface", () => {
  const before = memory();
  const { renderer, steps } = capture();
  const size = new Vector2(17, 9);
  const pass = new UnrealBloomPass(size, 0.8, 0.5, 0.35);
  size.set(1, 1);
  expect(pass.resolution.toArray()).toEqual([17, 9]);
  pass.bloomTintColors[2].set(0.25, 1, 0.5);
  const read = new WebGLRenderTarget(33, 17),
    write = new WebGLRenderTarget(33, 17);
  pass.render(renderer, write, read);
  expect(pass.resolution.toArray()).toEqual([33, 17]);
  expect(steps).toHaveLength(14);
  expect(steps.slice(0, 11).map((p) => p.target.width)).toEqual([
    17, 17, 17, 9, 9, 5, 5, 3, 3, 2, 2,
  ]);
  expect(steps[0].effect.uniforms.threshold).toBe(0.35);
  const w = steps[11].effect.uniforms.weight2;
  expect(w[0]).toBeCloseTo(0.36);
  expect(w[1]).toBeCloseTo(1.44);
  expect(w[2]).toBeCloseTo(0.72);
  expect(steps[13].target).toBe(read.native);
  expect(steps.every((p) => p.target !== write.native)).toBe(true);
  const scratch = steps.slice(0, -1).map((p) => p.target);
  steps.length = 0;
  pass.renderToScreen = true;
  pass.render(renderer, write, read);
  expect(steps).toHaveLength(13);
  expect(steps[12].target).toBeNull();
  pass.bloomTintColors.pop();
  expect(() => pass.render(renderer, write, read)).toThrow(/five/);
  pass.dispose();
  pass.dispose();
  expect(scratch.every((t) => t.disposed)).toBe(true);
  expect(read.native.disposed || write.native.disposed).toBe(false);
  read.dispose();
  write.dispose();
  expect(memory()).toEqual(before);
});

it("updates halftone inputs and keeps the film clock stable across failed draws", () => {
  const { renderer, steps } = capture();
  const defaultDots = new DotScreenPass();
  expect(defaultDots.uniforms.center.value.toArray()).toEqual([0.5, 0.5]);
  defaultDots.dispose();
  const center = new Vector2(3, 5),
    dots = new DotScreenPass(center, 0.75, 2),
    film = new FilmPass();
  center.set(9, 10);
  const read = new WebGLRenderTarget(13, 17),
    write = new WebGLRenderTarget(13, 17);
  dots.render(renderer, write, read);
  expect(steps[0].effect.uniforms).toEqual({
    size: [13, 17],
    center: [3, 5],
    angle: 0.75,
    scale: 2,
  });
  dots.renderToScreen = true;
  dots.uniforms.scale.value = 0.125;
  read.setSize(4, 3);
  dots.render(renderer, write, read);
  expect(steps[1].target).toBeNull();
  expect(steps[1].effect.uniforms.scale).toBe(0.125);
  expect(dots.uniforms.tSize.value.toArray()).toEqual([4, 3]);
  film.uniforms.time.value = 2.5;
  film.render(renderer, write, read);
  expect(steps[2].effect.uniforms).toEqual({
    intensity: 0.5,
    time: 2.5,
    grayscale: 0,
  });
  renderer.native.renderEffect = () => {
    throw new Error("lost context");
  };
  expect(() => film.render(renderer, write, read, 0.5)).toThrow(/lost context/);
  expect(film.uniforms.time.value).toBe(2.5);
  for (const resource of [dots, film, read, write]) resource.dispose();
  expect(dots.uniforms.tDiffuse.value).toBeNull();
});

it("rejects invalid authoring, masks, feedback and unsupported bloom before any draw", () => {
  const before = memory();
  for (const args of [[NaN], [1, 0], [1, 2], [1, 27], [1, 25, 0]])
    expect(() => new BloomPass(...args)).toThrow();
  expect(() => new UnrealBloomPass(undefined, 1, Infinity)).toThrow();
  expect(() => new UnrealBloomPass(new Vector2(16384, 16384))).toThrow();
  const { renderer, steps } = capture();
  const input = new WebGLRenderTarget();
  for (const pass of [new UnrealBloomPass(), new BloomPass()]) {
    expect(() => pass.setSize(4096, 4096)).toThrow(/64 MiB/);
    expect(() => pass.render(renderer, input, input, 0, true)).toThrow(/mask/);
    renderer.capabilities.floatRenderTargets = false;
    expect(() => pass.render(renderer, input, input)).toThrow(/half-float/);
    renderer.capabilities.floatRenderTargets = true;
    pass.needsSwap = true;
    expect(() => pass.render(renderer, input, input)).toThrow(/feedback/);
    pass.dispose();
    expect(() => pass.render(renderer, input, input)).toThrow(/disposed/);
  }
  input.dispose();
  expect(steps).toHaveLength(0);
  expect(memory()).toEqual(before);
});
