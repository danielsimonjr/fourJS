import { expect, it } from "vitest";
import {
  Color4,
  RendererBlendMode,
  Texture,
  copyTextureSource,
  InspectorBase,
  saveRendererState,
  restoreRendererState,
} from "../src/index.js";

/** A renderer with the state accessors of the r187 common Renderer. */
function createRenderer() {
  const clearColor = new Color4();
  let target = null,
    face = 0,
    mip = 0,
    drawObject = null,
    mrt = null,
    scissor = false;
  return {
    toneMappingExposure: 1,
    getRenderTarget: () => target,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    setRenderTarget(value, activeFace = 0, activeMip = 0) {
      target = value;
      face = activeFace;
      mip = activeMip;
    },
    getRenderObjectFunction: () => drawObject,
    setRenderObjectFunction(value) {
      drawObject = value;
    },
    getMRT: () => mrt,
    setMRT(value) {
      mrt = value;
    },
    getScissorTest: () => scissor,
    setScissorTest(value) {
      scissor = value;
    },
    getClearColor: (out) => out.copy(clearColor),
    getClearAlpha: () => clearColor.a,
    setClearColor(color, alpha = 1) {
      clearColor.copy(color);
      clearColor.a = alpha;
    },
  };
}

it("snapshots an active r187-style pass and releases richer host references on scratch record reuse", () => {
  const renderer = createRenderer();
  const target = {};
  const draw = () => {};
  renderer.setRenderTarget(target, 3, 1);
  renderer.setRenderObjectFunction(draw);
  renderer.setMRT({ outputs: {} });
  renderer.setScissorTest(true);
  renderer.setClearColor(new Color4(0.25, 0.5, 0.75), 0.125);
  const state = saveRendererState(renderer, { marker: "preserved" });
  // r187 RendererUtils.saveRendererState captures the same clear color.
  expect(state.renderTarget).toBe(renderer.getRenderTarget());
  expect(state.activeCubeFace).toBe(renderer.getActiveCubeFace());
  expect(state.activeMipmapLevel).toBe(renderer.getActiveMipmapLevel());
  expect(state.mrt).toBe(renderer.getMRT());
  expect(state.scissorTest).toBe(renderer.getScissorTest());
  expect(state.renderObjectFunction).toBe(renderer.getRenderObjectFunction());
  expect(state.clearAlpha).toBe(renderer.getClearAlpha());
  expect(state.clearColor.toArray()).toEqual([0.25, 0.5, 0.75, 0.125]);
  const sparse = { toneMappingExposure: 0.4 };
  expect(saveRendererState(sparse, state)).toBe(state);
  expect(state).toEqual({ ...sparse, marker: "preserved" });
  renderer.setRenderObjectFunction(null);
  renderer.setRenderTarget(null);
  renderer.setScissorTest(false);
  restoreRendererState(renderer, state);
  expect(renderer.getRenderObjectFunction()).toBeNull();
  expect(renderer.getRenderTarget()).toBeNull();
  expect(renderer.getScissorTest()).toBe(false);
  expect(renderer.toneMappingExposure).toBe(0.4);
});

it("preserves separate alpha factors and premultiplication across independent blend snapshots", () => {
  const native = new RendererBlendMode("custom");
  native.blendSrcAlpha = "one";
  native.premultiplyAlpha = true;
  // r187 BlendMode clones keep both values too.
  const result = new RendererBlendMode().copy(native).clone();
  native.blendSrcAlpha = null;
  expect(result.blendSrcAlpha).toBe("one");
  expect(result.premultiplyAlpha).toBe(true);
});

it("leaves a running inspector frame intact across optional GPU hooks and ends it on disposal", () => {
  // The r187 InspectorBase hooks also return undefined and leave the frame
  // running, and its dispose event fires after the frame ends.
  const native = new InspectorBase();
  const host = {};
  expect(native.setRenderer(host)).toBe(native);
  expect(native.getRenderer()).toBe(host);
  native.begin();
  expect(native.isRunning).toBe(true);
  expect(native.inspect()).toBeUndefined();
  expect(native.computeAsync()).toBeUndefined();
  expect(native.beginCompute()).toBeUndefined();
  expect(native.finishCompute()).toBeUndefined();
  expect(native.beginRender()).toBeUndefined();
  expect(native.copyFramebufferToTexture()).toBeUndefined();
  expect(native.copyTextureToTexture()).toBeUndefined();
  expect(native.finishRender()).toBeUndefined();
  expect(native.isRunning).toBe(true);
  native.finish();
  expect(native.isRunning).toBe(false);
  const events = [];
  native.events.on("dispose", () => events.push(native.isRunning));
  native.begin();
  native.dispose();
  expect(events).toEqual([false]);
});

it("copies the r187 volume's wrapR independently of S and T into an existing descriptor", () => {
  const source = new Texture({
    dimension: "3d",
    width: 2,
    height: 3,
    depth: 4,
    wrapR: "mirrored-repeat",
    wrapS: "repeat",
  });
  const destination = new Texture({ width: 1, height: 1 });
  try {
    // r187 Storage3DTexture.copy gives these extents and wraps.
    destination.source = copyTextureSource(source.source);
    expect([destination.width, destination.height, destination.depth]).toEqual([
      2, 3, 4,
    ]);
    expect([destination.wrapS, destination.wrapT, destination.wrapR]).toEqual([
      "repeat",
      "clamp-to-edge",
      "mirrored-repeat",
    ]);
    source.source = { ...source.source, wrapR: "repeat" };
    expect(destination.wrapR).toBe("mirrored-repeat");
    expect(destination.wrapR).not.toBe(source.wrapR);
  } finally {
    destination.dispose();
    source.dispose();
  }
});
