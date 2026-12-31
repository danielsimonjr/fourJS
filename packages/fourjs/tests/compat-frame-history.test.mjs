import { expect, it, vi } from "vitest";
import {
  liveRenderTargetCount,
  renderTargetMemoryBytes,
  validateEffectRenderPass,
} from "@fourjs/render";
import * as F from "../src/compat/three.js";
import { threeAliases } from "../src/compat/aliases.js";
import { AfterimagePass } from "../src/compat/addons/postprocessing/AfterimagePass.js";
import { ClearPass } from "../src/compat/addons/postprocessing/ClearPass.js";
import { SavePass } from "../src/compat/addons/postprocessing/SavePass.js";
import { TexturePass } from "../src/compat/addons/postprocessing/TexturePass.js";

const memory = () => [liveRenderTargetCount(), renderTargetMemoryBytes()];
const rgba = (w = 4, h = 3) => new F.WebGLRenderTarget(w, h);
function device() {
  let target = null,
    alpha = 0.25;
  const color = new F.Color(0x112233);
  const draws = [];
  const renderer = {
    native: {
      initialized: true,
      capabilities: { floatRenderTargets: true, maxTextureSize: 8192 },
      renderEffect: vi.fn((pass) => {
        validateEffectRenderPass(pass);
        draws.push(pass);
      }),
    },
    autoClear: false,
    getRenderTarget: () => target,
    setRenderTarget: (next) => {
      target = next;
    },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearAlpha: () => alpha,
    setClearAlpha: (v) => {
      alpha = v;
    },
    getClearColor: (out) => out.copy(color),
    setClearColor: (v, a) => {
      color.set(v);
      alpha = a;
    },
    render: vi.fn(),
  };
  return { renderer, draws };
}

it("resolves exact postprocessing modules through the built alias map", async () => {
  const routes = threeAliases("fourJS");
  for (const name of [
    "AfterimagePass",
    "ClearPass",
    "SavePass",
    "TexturePass",
  ]) {
    const path = "addons/postprocessing/" + name + ".js";
    const target = routes["three/" + path];
    expect(target).toBe("fourJS/compat/" + path);
    expect(routes["three/" + path.slice(0, -3)]).toBeUndefined();
    const module = await import(/* @vite-ignore */ target);
    expect(Object.keys(module)).toEqual([name]);
  }
}, 30000);

it("keeps only successful history, resets on a camera cut and replaces incompatible history surfaces", () => {
  const before = memory();
  const pass = new AfterimagePass();
  const { renderer, draws } = device();
  const read = rgba(),
    write = rgba();
  expect(pass.damp).toBe(0.96);
  pass.uniforms.damp.value = 0.5;
  expect(pass.damp).toBe(0.5);
  pass.damp = 0.75;
  expect(pass.uniforms.damp.value).toBe(0.75);
  const frame = () => pass.render(renderer, write, read);
  frame();
  const first = draws[0].target;
  expect(first.format).toBe("rgba16float");
  expect(draws[0].effect.uniforms.damp).toBe(0);
  expect(draws[1].source).toBe(first.colorTexture);
  expect(draws[1].target).toBe(write.native);
  renderer.native.renderEffect
    .mockImplementationOnce((p) => draws.push(p))
    .mockImplementationOnce(() => {
      throw Error("presentation failed");
    });
  expect(frame).toThrow(/presentation failed/);
  frame();
  expect(draws[2].target).toBe(draws[3].target);
  expect(draws[3].effect.textures.history).toBe(first.colorTexture);
  expect(draws[3].effect.uniforms.damp).toBe(0.75);
  pass.reset();
  pass.renderToScreen = true;
  frame();
  expect(draws.at(-2).effect.uniforms.damp).toBe(0);
  expect(draws.at(-1).target).toBeNull();
  pass.setSize(7, 4);
  read.setSize(7, 4);
  frame();
  expect(first.disposed).toBe(true);
  const previous = draws.at(-2).target;
  const other = device();
  pass.render(other.renderer, write, read);
  expect(previous.disposed).toBe(true);
  expect(other.draws[0].effect.uniforms.damp).toBe(0);
  pass.dispose();
  pass.dispose();
  expect(other.draws[0].target.disposed).toBe(true);
  expect(read.native.disposed || write.native.disposed).toBe(false);
  expect(() => pass.reset()).toThrow(/disposed/);
  write.dispose();
  read.dispose();
  expect(memory()).toEqual(before);
});

it("rejects unsupported or unbounded trails before allocating GPU history", () => {
  const { renderer, draws } = device();
  const read = rgba(),
    write = rgba();
  const pass = new AfterimagePass(0.25);
  const before = memory();
  expect(() => new AfterimagePass(1.1)).toThrow();
  expect(() => {
    pass.damp = -1;
  }).toThrow();
  expect(() => {
    pass.uniforms.damp.value = NaN;
  }).toThrow();
  expect(() => pass.setSize(4096, 4096)).toThrow(/64 MiB/);
  expect(() => pass.render(renderer, read, read)).toThrow(/feedback/);
  renderer.native.capabilities.floatRenderTargets = false;
  expect(() => pass.render(renderer, write, read)).toThrow(/half-float/);
  expect(memory()).toEqual(before);
  expect(draws).toHaveLength(0);
  pass.dispose();
  write.dispose();
  read.dispose();
});

it("clears the current read buffer or screen and restores renderer state even if the draw throws", () => {
  const { renderer } = device();
  const fill = new ClearPass(),
    read = rgba(),
    write = rgba();
  expect(fill.needsSwap).toBe(false);
  renderer.setRenderTarget(write);
  renderer.render.mockImplementationOnce((scene) => {
    expect(scene.children).toHaveLength(0);
    expect(renderer.getRenderTarget()).toBe(read);
    expect(renderer.autoClear).toBe(true);
    expect(renderer.getClearAlpha()).toBe(0);
    expect(renderer.getClearColor(new F.Color()).getHex()).toBe(0);
  });
  fill.render(renderer, write, read);
  fill.renderToScreen = true;
  fill.clearColor = 0x88ff00;
  fill.clearAlpha = 0.5;
  renderer.render.mockImplementationOnce(() => {
    expect(renderer.getRenderTarget()).toBeNull();
    expect(renderer.getClearAlpha()).toBe(0.5);
    expect(renderer.getClearColor(new F.Color()).getHex()).toBe(0x88ff00);
    throw Error("failed clear");
  });
  expect(() => fill.render(renderer, write, read)).toThrow(/failed clear/);
  expect(renderer.getRenderTarget()).toBe(write);
  expect(renderer.getClearColor(new F.Color()).getHex()).toBe(0x112233);
  expect(renderer.getClearAlpha()).toBe(0.25);
  expect(renderer.autoClear).toBe(false);
  fill.clearAlpha = NaN;
  expect(() => fill.render(renderer, write, read)).toThrow(/alpha/);
  fill.dispose();
  fill.dispose();
  write.dispose();
  read.dispose();
});

it("saves without redirecting the composer and leaves borrowed snapshots live", () => {
  const before = memory();
  const { renderer, draws } = device();
  const read = rgba(),
    write = rgba();
  const save = new SavePass();
  expect(save.needsSwap).toBe(false);
  expect(save.renderTarget.native.format).toBe("rgba16float");
  save.setSize(4, 3);
  save.renderToScreen = true;
  save.render(renderer, write, read);
  expect(draws[0].source).toBe(read.texture);
  expect(draws[0].effect.kind).toBe("copy");
  expect(draws[0].target).toBe(save.renderTarget.native);
  expect(save.uniforms.tDiffuse.value).toBe(read.texture);
  renderer.native.capabilities.floatRenderTargets = false;
  expect(() => save.render(renderer, write, read)).toThrow(/unsigned-byte/);
  save.dispose();
  expect(save.renderTarget.native.disposed).toBe(true);
  expect(save.uniforms.tDiffuse.value).toBeNull();
  const snapshot = rgba();
  const borrowed = new SavePass(snapshot);
  const prior = snapshot.native.version;
  borrowed.setSize(4, 3);
  expect(snapshot.native.version).toBe(prior);
  borrowed.setSize(4, 6);
  expect(snapshot.height).toBe(6);
  borrowed.uniforms.opacity.value = 0.4;
  borrowed.render(renderer, write, read);
  expect(draws.at(-1).effect.uniforms.opacity).toBe(0.4);
  expect(() => borrowed.render(renderer, write, snapshot)).toThrow(/feedback/);
  expect(() => borrowed.setSize(8192, 8192)).toThrow(/64 MiB/);
  renderer.native.capabilities.maxTextureSize = 4;
  expect(() => borrowed.render(renderer, write, read)).toThrow(/limits/);
  borrowed.dispose();
  expect(snapshot.native.disposed).toBe(false);
  snapshot.dispose();
  read.dispose();
  write.dispose();
  expect(memory()).toEqual(before);
});

it("rejects either composer slot as a snapshot without drawing or taking ownership", () => {
  const before = memory();
  const { renderer, draws } = device();
  const read = rgba(),
    write = rgba();
  const pass = new SavePass(write);
  expect(() => pass.render(renderer, write, read)).toThrow(/write buffer/);
  expect(() => pass.render(renderer, read, write)).toThrow(/feedback/);
  expect(draws).toEqual([]);
  expect(pass.needsSwap).toBe(false);
  expect(pass.uniforms.tDiffuse.value).toBeNull();
  pass.dispose();
  expect(write.native.disposed).toBe(false);
  expect(read.native.disposed).toBe(false);
  write.dispose();
  read.dispose();
  expect(memory()).toEqual(before);
});

it("checks snapshot attachment shape, lifetime and sample count", () => {
  const cube = new F.WebGLCubeRenderTarget(2);
  const samples = new F.WebGLRenderTarget(2, 2, { samples: 8 });
  const msaa = new F.WebGLRenderTarget(2, 2, { samples: 4 });
  expect(() => new SavePass(cube)).toThrow(/live 2D/);
  expect(() => new SavePass(samples)).toThrow(/sample count/);
  const save = new SavePass(msaa);
  const { renderer } = device();
  const read = rgba();
  renderer.native.capabilities.maxSamples = 2;
  expect(() => save.render(renderer, read, read)).toThrow(/limits/);
  msaa.dispose();
  expect(() => save.setSize(1, 1)).toThrow(/live 2D/);
  save.dispose();
  read.dispose();
  samples.dispose();
  cube.dispose();
});

it("overlays into separate storage before publishing and handles texture replacement and cleared backgrounds", () => {
  const before = memory();
  const { renderer, draws } = device();
  const image = new F.DataTexture(new Uint8Array(4), 1, 1);
  const read = rgba(),
    write = rgba();
  const saved = rgba();
  const pass = new TexturePass(image);
  expect(pass.needsSwap).toBe(false);
  const frame = () => pass.render(renderer, write, read);
  frame();
  expect(draws[1].effect.textures.overlay).toBe(image.native);
  expect(draws[1].effect.uniforms.blend).toBe(0);
  expect(draws[0].source).toBe(read.texture);
  const scratch = draws[0].target;
  expect(draws[1].source).toBe(scratch.colorTexture);
  expect(draws[1].target).toBe(read.native);
  pass.map = saved.texture;
  pass.opacity = 0.25;
  pass.clear = true;
  read.setSize(7, 5);
  frame();
  expect(renderer.render).toHaveBeenCalledOnce();
  expect(draws[2].source).toBe(scratch.colorTexture);
  expect(draws[2].target).toBe(read.native);
  expect(draws[2].effect.textures.overlay).toBe(saved.texture);
  expect(draws[2].effect.uniforms).toEqual({ opacity: 0.25, blend: 1 });
  expect(scratch.width).toBe(7);
  const version = scratch.version;
  frame();
  expect(scratch.version).toBe(version);
  read.setSize(7, 6);
  frame();
  expect(scratch.height).toBe(6);
  pass.clear = false;
  const half = new F.WebGLRenderTarget(4, 3, { type: F.HalfFloatType });
  pass.render(renderer, write, half);
  expect(scratch.disposed).toBe(true);
  expect(draws.at(-2).target.format).toBe("rgba16float");
  pass.needsSwap = true;
  frame();
  expect(draws.at(-1).target).toBe(write.native);
  pass.renderToScreen = true;
  frame();
  expect(draws.at(-1).target).toBeNull();
  pass.dispose();
  expect(image.disposed || saved.native.disposed).toBe(false);
  for (const item of [image, read, write, saved, half]) item.dispose();
  expect(memory()).toEqual(before);
});

it("checks the WebGPU float32 sampling feature before allocating or drawing", () => {
  const { renderer, draws } = device();
  renderer.native.nativeDevice = { features: new Set() };
  const read = rgba(),
    write = rgba();
  const map = new F.DataTexture(
    new Float32Array(4),
    1,
    1,
    F.RGBAFormat,
    F.FloatType,
  );
  const pass = new TexturePass(map);
  const before = memory();
  expect(() => pass.render(renderer, write, read)).toThrow(
    /float32-filterable/,
  );
  expect(draws).toEqual([]);
  expect(memory()).toEqual(before);
  renderer.native.nativeDevice.features.add("float32-filterable");
  pass.render(renderer, write, read);
  expect(draws[1].target).toBe(read.native);
  expect(draws[1].effect.textures.overlay).toBe(map.native);
  pass.map = read.texture;
  expect(() => pass.render(renderer, write, read)).toThrow(/destination/);
  expect(draws).toHaveLength(2);
  pass.dispose();
  map.dispose();
  read.dispose();
  write.dispose();
});

it("updates a live video map and checks feedback, dimensionality and disposal", () => {
  const { renderer, draws } = device();
  const read = rgba(),
    write = rgba();
  const video = new F.VideoTexture(null);
  const tick = vi.spyOn(video, "update");
  const pass = new TexturePass(video);
  pass.needsSwap = true;
  const frame = () => pass.render(renderer, write, read);
  frame();
  expect(tick).toHaveBeenCalledOnce();
  pass.map = write.texture;
  expect(frame).toThrow(/destination/);
  const volume = new F.Data3DTexture();
  pass.map = volume;
  expect(frame).toThrow(/2D/);
  pass.map = video;
  video.dispose();
  expect(frame).toThrow(/live/);
  write.dispose();
  pass.map = write.texture;
  pass.renderToScreen = true;
  expect(frame).toThrow(/disposed/);
  expect(draws).toHaveLength(1);
  pass.dispose();
  volume.dispose();
  read.dispose();
});
