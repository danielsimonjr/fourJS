import { expect, it } from "vitest";
import {
  Backend,
  BlendMode,
  Color,
  InspectorBase as RefInspector,
  Renderer,
  RendererUtils,
  RenderTarget,
  OneFactor,
  CustomBlending,
} from "three/webgpu";
import {
  RendererBlendMode,
  InspectorBase,
  saveRendererState,
  restoreRendererState,
} from "../src/index.js";

it("snapshots an active r187 pass and releases richer host references on scratch record reuse", async () => {
  const canvas = { width: 12, height: 6, style: {} };
  const backend = new Backend({ canvas });
  const renderer = new Renderer(backend);
  await backend.init(renderer);
  expect(backend.getDomElement()).toBe(canvas);
  const target = new RenderTarget(8, 8);
  const draw = () => {};
  renderer.setRenderTarget(target, 3, 1);
  renderer.setRenderObjectFunction(draw);
  renderer.setMRT({ outputs: {} });
  renderer.setScissorTest(true);
  renderer.setClearColor(new Color(0.25, 0.5, 0.75));
  renderer.setClearAlpha(0.125);
  const state = saveRendererState(renderer, { marker: "preserved" });
  const original = RendererUtils.saveRendererState(renderer);
  expect(state.renderTarget).toBe(renderer.getRenderTarget());
  expect(state.activeCubeFace).toBe(renderer.getActiveCubeFace());
  expect(state.activeMipmapLevel).toBe(renderer.getActiveMipmapLevel());
  expect(state.mrt).toBe(renderer.getMRT());
  expect(state.scissorTest).toBe(renderer.getScissorTest());
  expect(state.renderObjectFunction).toBe(renderer.getRenderObjectFunction());
  expect(state.clearAlpha).toBe(renderer.getClearAlpha());
  const c = renderer.getClearColor(new Color());
  expect(state.clearColor.toArray()).toEqual([
    c.r,
    c.g,
    c.b,
    renderer.getClearAlpha(),
  ]);
  expect(state.clearColor.toArray()).toEqual([...backend.getClearColor()]);
  expect(state.clearColor.toArray().slice(0, 3)).toEqual(
    original.clearColor.toArray().slice(0, 3),
  );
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
  target.dispose();
  await backend.dispose();
});

it("preserves separate alpha factors and premultiplication across independent blend snapshots", () => {
  const reference = new BlendMode(CustomBlending),
    native = new RendererBlendMode("custom");
  reference.blendSrcAlpha = OneFactor;
  native.blendSrcAlpha = "one";
  reference.premultiplyAlpha = native.premultiplyAlpha = true;
  const copy = new BlendMode();
  expect(copy.copy(reference)).toBe(copy);
  const clone = copy.clone();
  const result = new RendererBlendMode().copy(native).clone();
  copy.blendSrcAlpha = null;
  native.blendSrcAlpha = null;
  expect(result.blendSrcAlpha === "one").toBe(
    clone.blendSrcAlpha === OneFactor,
  );
  expect(result.blendSrcAlpha).toBe("one");
  expect(result.premultiplyAlpha).toBe(clone.premultiplyAlpha);
});

it("leaves a running inspector frame intact across optional GPU hooks and ends it on disposal", () => {
  const ref = new RefInspector(),
    native = new InspectorBase();
  const host = {};
  expect(ref.setRenderer(host)).toBe(ref);
  expect(native.setRenderer(host)).toBe(native);
  expect(native.getRenderer()).toBe(ref.getRenderer());
  ref.begin();
  native.begin();
  expect(native.isRunning).toBe(ref.isRunning);
  expect(native.inspect()).toBe(ref.inspect());
  expect(native.computeAsync()).toBe(ref.computeAsync());
  expect(native.beginCompute()).toBe(ref.beginCompute());
  expect(native.finishCompute()).toBe(ref.finishCompute());
  expect(native.beginRender()).toBe(ref.beginRender());
  expect(native.copyFramebufferToTexture()).toBe(
    ref.copyFramebufferToTexture(),
  );
  expect(native.copyTextureToTexture()).toBe(ref.copyTextureToTexture());
  expect(native.finishRender()).toBe(ref.finishRender());
  expect([native.isRunning, ref.isRunning]).toEqual([true, true]);
  native.finish();
  ref.finish();
  expect(native.isRunning).toBe(ref.isRunning);
  const events = [];
  native.events.on("dispose", () => events.push(native.isRunning));
  ref.addEventListener("dispose", () => events.push(ref.isRunning));
  native.begin();
  ref.begin();
  native.dispose();
  ref.dispose();
  expect(events).toEqual([false, false]);
});
