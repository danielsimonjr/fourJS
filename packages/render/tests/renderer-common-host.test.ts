/**
 * Host-only r187 comparisons for the five `renderers/common` exports of #1398c:
 * `BlendMode`, `ChainMap`, `Color4`, `InspectorBase` and `RendererUtils`.
 *
 * Every row calls the named `three/tsl` binding and the fourJS helper with the
 * same input and asserts the same observable result — and, wherever the result
 * is a number, an **independent** expected value written out here rather than
 * read back from either side. None of the five has a pixel, so there is no GPU
 * readback and no browser fixture (see `renderer-common-host.ts`).
 *
 * The r187 side runs against a plain object with the methods `RendererUtils.js`
 * calls rather than a real `WebGPURenderer`, which needs a DOM canvas in Node.
 * That is exactly the surface r187's own helpers touch.
 */

import { UnlitMaterial } from "@fourjs/materials";
import { Scene } from "@fourjs/scene";
import {
  AdditiveBlending,
  CustomBlending,
  MultiplyBlending,
  NoBlending,
  NormalBlending,
  OneFactor,
  ZeroFactor,
  MaxEquation,
  SrcAlphaFactor,
  OneMinusSrcAlphaFactor,
  AddEquation,
  SubtractiveBlending,
  Color,
  Scene as RefScene,
} from "three";
import {
  BlendMode as RefBlendMode,
  ChainMap as RefChainMap,
  Color4 as RefColor4,
  InspectorBase as RefInspector,
  RendererUtils,
} from "three/tsl";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ChainMap,
  Color4,
  InspectorBase,
  RendererBlendMode,
  rendererUtils,
  resetRendererAndSceneState,
  resetRendererState,
  resetSceneState,
  restoreRendererAndSceneState,
  restoreRendererState,
  restoreSceneState,
  saveRendererAndSceneState,
  saveRendererState,
  saveSceneState,
  type RendererState,
  type RenderObjectFunction,
  type RenderStateHost,
  type RenderTarget,
  type SceneState,
} from "../src/index.js";
import {
  getSceneBackgroundColor,
  setSceneBackgroundColor,
} from "../src/scene-background-color.js";

/**
 * A renderer stub carrying the state `RendererUtils` reads and writes.
 *
 * The accessor names are r187's (`getClearColor(out)`, `getScissorTest()` …)
 * because that is the surface its functions call. `snapshot` exposes the record
 * so a test can assert one member without going through the accessor it is
 * testing. The clear colour is components, not a `Color`, because the two sides
 * hand the setter different types: r187 passes a `Color` or a bare hex number,
 * fourJS a {@link Color4}.
 */
function stubRenderer() {
  const s = {
    clear: { r: 0.2, g: 0.4, b: 0.6 },
    clearAlpha: 0.5,
    target: null as object | null,
    cube: 0,
    mip: 0,
    override: null as RenderObjectFunction | null,
    pixelRatio: 1,
    mrt: null as object | null,
    scissor: false,
  };
  return {
    toneMapping: NormalBlending as unknown as string,
    toneMappingExposure: 1,
    outputColorSpace: "linear",
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    autoClearStencil: true,
    opaque: true,
    transparent: true,
    getRenderTarget: () => s.target,
    getActiveCubeFace: () => s.cube,
    getActiveMipmapLevel: () => s.mip,
    getRenderObjectFunction: () => s.override,
    getPixelRatio: () => s.pixelRatio,
    getMRT: () => s.mrt,
    getClearColor(out: Color | Color4) {
      out.set(s.clear.r, s.clear.g, s.clear.b);
      if (out instanceof Color4) out.a = s.clearAlpha;
      return out;
    },
    getClearAlpha: () => s.clearAlpha,
    getScissorTest: () => s.scissor,
    setMRT(mrt: object | null) {
      s.mrt = mrt;
    },
    setRenderObjectFunction(fn: RenderObjectFunction | null) {
      s.override = fn;
    },
    setClearColor(color: number | { r: number; g: number; b: number }, a = 1) {
      // A number is a hex colour, decoded by three exactly as r187's
      // `setClearColor( 0x000000, 1 )` reset does.
      const decoded = typeof color === "number" ? new Color(color) : color;
      s.clear = { r: decoded.r, g: decoded.g, b: decoded.b };
      s.clearAlpha = a;
    },
    setRenderTarget(target: object | null, cube = 0, mip = 0) {
      s.target = target;
      s.cube = cube;
      s.mip = mip;
    },
    setPixelRatio(ratio: number) {
      s.pixelRatio = ratio;
    },
    setScissorTest(enabled: boolean) {
      s.scissor = enabled;
    },
    snapshot: s,
  };
}

type Stub = ReturnType<typeof stubRenderer>;

/** Puts the stub into a distinctive, non-default state so a reset is visible. */
function dirty(r: Stub): void {
  r.toneMappingExposure = 1.75;
  r.outputColorSpace = "srgb";
  r.autoClear = false;
  r.autoClearColor = false;
  r.autoClearDepth = false;
  r.autoClearStencil = false;
  r.opaque = false;
  r.transparent = false;
  r.setClearColor(new Color().setRGB(0.2, 0.4, 0.6), 0.5);
  r.setPixelRatio(2);
  r.setScissorTest(true);
  r.setMRT({ id: "mrt" });
  r.setRenderObjectFunction(() => {});
  r.setRenderTarget({ id: "target" }, 3, 2);
}

/** r187's eighteen renderer-state keys, in its order. */
const RENDERER_KEYS = [
  "toneMapping",
  "toneMappingExposure",
  "outputColorSpace",
  "renderTarget",
  "activeCubeFace",
  "activeMipmapLevel",
  "renderObjectFunction",
  "pixelRatio",
  "mrt",
  "clearColor",
  "clearAlpha",
  "autoClear",
  "autoClearColor",
  "autoClearDepth",
  "autoClearStencil",
  "opaque",
  "transparent",
  "scissorTest",
];

/** Names `RendererUtils` binds; one credit, not nine. */
const UTIL_NAMES = [
  "resetRendererAndSceneState",
  "resetRendererState",
  "resetSceneState",
  "restoreRendererAndSceneState",
  "restoreRendererState",
  "restoreSceneState",
  "saveRendererAndSceneState",
  "saveRendererState",
  "saveSceneState",
];

describe("Color4", () => {
  it("stores the four authored components", () => {
    // The plan's stated CPU row: 0.2, 0.4, 0.6, 0.8 survive construction.
    const native = new Color4(0.2, 0.4, 0.6, 0.8);
    const reference = new RefColor4(0.2, 0.4, 0.6, 0.8);
    expect(native.toArray()).toEqual([0.2, 0.4, 0.6, 0.8]);
    expect([reference.r, reference.g, reference.b, reference.a]).toEqual([
      0.2, 0.4, 0.6, 0.8,
    ]);
    expect(native.equals(reference)).toBe(true);
  });

  it("defaults alpha to one, not zero", () => {
    // The plan's challenger 3: an omitted fourth argument must not leave 0.
    const native = new Color4(0.2, 0.4, 0.6);
    expect(native.a).toBe(1);
    expect(new RefColor4(0.2, 0.4, 0.6).a).toBe(1);
    expect(native.toArray()).toEqual([0.2, 0.4, 0.6, 1]);
    // `set`'s omitted alpha defaults the same way.
    expect(new Color4(0, 0, 0, 0).set(0.9, 0.8, 0.7).a).toBe(1);
    expect(new RefColor4(0, 0, 0, 0).set(0.9, 0.8, 0.7).a).toBe(1);
  });

  it("iterates r, g, b, a in order and clones independently", () => {
    const native = [...new Color4(0.2, 0.4, 0.6, 0.8)];
    expect(native).toEqual([0.2, 0.4, 0.6, 0.8]);
    expect(native).toEqual([...new RefColor4(0.2, 0.4, 0.6, 0.8)]);
    const source = new Color4(0.2, 0.4, 0.6, 0.8);
    expect(source.clone()).not.toBe(source);
    expect(source.clone().toArray()).toEqual(source.toArray());
    const refClone = new RefColor4(0.2, 0.4, 0.6, 0.8).clone();
    expect([refClone.r, refClone.a]).toEqual([0.2, 0.8]);
  });

  it("copies an alpha only when the source has one", () => {
    // r187's override takes `a` only when the source has one, so a three-
    // component source leaves the receiver's alpha alone rather than zeroing it.
    const three = new Color4(0.5, 0.5, 0.5, 0.9).copy({
      r: 0.1,
      g: 0.2,
      b: 0.3,
    });
    const four = new Color4(0, 0, 0, 0.25).copy({
      r: 0.4,
      g: 0.5,
      b: 0.6,
      a: 0.7,
    });
    expect(three.toArray()).toEqual([0.1, 0.2, 0.3, 0.9]);
    expect(four.toArray()).toEqual([0.4, 0.5, 0.6, 0.7]);
    const refThree = new RefColor4(0.5, 0.5, 0.5, 0.9).copy(
      new Color(0.1, 0.2, 0.3),
    );
    const refFour = new RefColor4(0, 0, 0, 0.25).copy(
      new RefColor4(0.4, 0.5, 0.6, 0.7),
    );
    expect([refThree.r, refThree.g, refThree.b, refThree.a]).toEqual([
      0.1, 0.2, 0.3, 0.9,
    ]);
    expect([refFour.r, refFour.g, refFour.b, refFour.a]).toEqual([
      0.4, 0.5, 0.6, 0.7,
    ]);
  });
});

describe("ChainMap", () => {
  it("stores a value under an object path and misses a reversed one", () => {
    // The plan's CPU row, run on both sides.
    const a = {},
      b = {};
    const native = new ChainMap<number>();
    const reference = new RefChainMap();
    expect(native.set([a, b], 7)).toBe(native);
    reference.set([a, b], 7);
    expect(native.get([a, b])).toBe(7);
    expect(reference.get([a, b])).toBe(7);
    expect(native.get([b, a])).toBeUndefined();
    expect(reference.get([b, a])).toBeUndefined();
  });

  it("keeps path lengths apart and reuses an existing intermediate", () => {
    const a = {},
      b = {},
      c = {};
    const native = new ChainMap<string | number>();
    const reference = new RefChainMap();
    for (const map of [native, reference]) {
      map.set([a], "short");
      map.set([a, b], "long");
      map.set([a, c], 2);
      map.set([a, b], 3);
    }
    // A sibling under the same prefix survives the overwrite, and the one-key
    // entry is untouched by two-key writes.
    expect([native.get([a]), native.get([a, b]), native.get([a, c])]).toEqual([
      "short",
      3,
      2,
    ]);
    expect([
      reference.get([a]),
      reference.get([a, b]),
      reference.get([a, c]),
    ]).toEqual(["short", 3, 2]);
    expect(native.keyLengths).toEqual([1, 2]);
    expect(Object.keys(reference.weakMaps).sort()).toEqual(["1", "2"]);
  });

  it("deletes one entry and reports whether it was there", () => {
    const a = {},
      b = {};
    const native = new ChainMap<number>();
    const reference = new RefChainMap();
    native.set([a, b], 1);
    reference.set([a, b], 1);
    expect(native.delete([a, b])).toBe(true);
    expect(reference.delete([a, b])).toBe(true);
    expect(native.get([a, b])).toBeUndefined();
    expect(reference.get([a, b])).toBeUndefined();
    expect(native.delete([a, b])).toBe(false);
    expect(reference.delete([a, b])).toBe(false);
    expect(native.delete([b, a])).toBe(false);
    expect(reference.delete([b, a])).toBe(false);
  });

  it("throws TypeError on a primitive key, on both sides", () => {
    // The plan's challenger 2: string keys reach `WeakMap.set` and throw.
    const native = new ChainMap<number>();
    const reference = new RefChainMap();
    expect(() => native.set(["x"], 1)).toThrow(TypeError);
    expect(() => reference.set(["x" as unknown as object], 1)).toThrow(
      TypeError,
    );
    // …and an empty path does too, because its last key is `undefined`.
    expect(() => native.set([], 1)).toThrow(TypeError);
    expect(() => reference.set([], 1)).toThrow(TypeError);
    // `get`/`delete` miss rather than throw, which is the other half of r187's
    // split and the reason this is not simply a validation check.
    expect(native.get(["x"])).toBeUndefined();
    expect(reference.get(["x" as unknown as object])).toBeUndefined();
  });
});

describe("RendererBlendMode", () => {
  it("starts in the normal mode with straight-alpha factors", () => {
    // Independent expected values: these are three's enumerants.
    expect(NormalBlending).toBe(1);
    expect(SrcAlphaFactor).toBe(204);
    expect(OneMinusSrcAlphaFactor).toBe(205);
    expect(AddEquation).toBe(100);
    const native = new RendererBlendMode();
    expect(native.blending).toBe("normal");
    expect(new RefBlendMode().blending).toBe(NormalBlending);
    expect(native).toMatchObject({
      blendSrc: "src-alpha",
      blendDst: "one-minus-src-alpha",
      blendEquation: "add",
      blendSrcAlpha: null,
      blendDstAlpha: null,
      blendEquationAlpha: null,
      premultiplyAlpha: false,
    });
  });

  it("changes only the mode when a non-normal mode is passed", () => {
    // The plan's challenger 1: the constructor has no factor switch, so an
    // additive mode still carries the straight-alpha defaults.
    const native = new RendererBlendMode("additive");
    const reference = new RefBlendMode(AdditiveBlending);
    expect(AdditiveBlending).toBe(2);
    expect(native.blending).toBe("additive");
    expect(reference.blending).toBe(AdditiveBlending);
    expect(reference.blending).not.toBe(NormalBlending);
    expect(native.blendSrc).toBe("src-alpha");
    expect(native.blendDst).toBe("one-minus-src-alpha");
    expect(reference.blendSrc).toBe(SrcAlphaFactor);
    expect(reference.blendDst).toBe(OneMinusSrcAlphaFactor);
    // Every mode name this engine models agrees with r187's constant.
    for (const [name, constant] of [
      ["normal", NormalBlending],
      ["additive", AdditiveBlending],
      ["none", NoBlending],
    ] as const) {
      expect(new RendererBlendMode(name).blending).toBe(name);
      expect(new RefBlendMode(constant).blending).toBe(constant);
      expect(new RefBlendMode(constant).blendEquation).toBe(AddEquation);
    }
  });

  it("copies and clones every field, including the alpha overrides", () => {
    const source = new RendererBlendMode("additive");
    Object.assign(source, {
      blendSrcAlpha: "one",
      blendDstAlpha: "zero",
      blendEquationAlpha: "max",
      premultiplyAlpha: true,
    });
    expect(new RendererBlendMode().copy(source)).toMatchObject({
      blending: "additive",
      blendSrcAlpha: "one",
      blendDstAlpha: "zero",
      blendEquationAlpha: "max",
      premultiplyAlpha: true,
    });
    // A source with no alpha overrides copies `null` over an existing one.
    expect(
      new RendererBlendMode().copy(new RendererBlendMode()).blendSrcAlpha,
    ).toBeNull();
    expect(source.clone()).not.toBe(source);
    expect(source.clone()).toMatchObject({
      blending: "additive",
      blendSrcAlpha: "one",
      premultiplyAlpha: true,
    });

    expect(OneFactor).toBe(201);
    expect(MaxEquation).toBe(104);
    const refSource = new RefBlendMode(AdditiveBlending);
    Object.assign(refSource, {
      blendSrcAlpha: OneFactor,
      blendDstAlpha: ZeroFactor,
      blendEquationAlpha: MaxEquation,
      premultiplyAlpha: true,
    });
    expect(new RefBlendMode(NormalBlending).copy(refSource)).toMatchObject({
      blending: AdditiveBlending,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: ZeroFactor,
      blendEquationAlpha: MaxEquation,
      premultiplyAlpha: true,
    });
    expect(refSource.clone()).not.toBe(refSource);
    expect(refSource.clone().blendSrcAlpha).toBe(OneFactor);
  });
});

describe("InspectorBase", () => {
  let native: InspectorBase;
  let reference: RefInspector;

  beforeEach(() => {
    native = new InspectorBase();
    reference = new RefInspector();
  });

  it("starts idle, enabled and unattached", () => {
    for (const inspector of [native, reference]) {
      expect([inspector.isRunning, inspector.enabled]).toEqual([false, true]);
      expect(inspector.currentFrame).toBeNull();
      expect(inspector.getRenderer()).toBeNull();
    }
  });

  it("toggles isRunning between begin and finish", () => {
    // The plan is explicit that these are not no-ops.
    for (const inspector of [native, reference]) {
      inspector.begin();
      expect(inspector.isRunning).toBe(true);
      inspector.finish();
      expect(inspector.isRunning).toBe(false);
    }
  });

  it("returns itself from setRenderer and reports what it was given", () => {
    const marker = { id: "renderer" };
    expect(native.setRenderer(marker)).toBe(native);
    expect(reference.setRenderer(marker)).toBe(reference);
    expect(native.getRenderer()).toBe(marker);
    expect(reference.getRenderer()).toBe(marker);
  });

  it("finishes a running frame before it announces dispose", () => {
    // The listener observes `false`: dispose finished the frame first.
    const seen: Array<[string, boolean]> = [];
    native.events.on("dispose", () => seen.push(["native", native.isRunning]));
    let referenceRunning: boolean | null = null;
    reference.addEventListener("dispose", () => {
      referenceRunning = reference.isRunning;
    });
    native.begin();
    reference.begin();
    native.dispose();
    reference.dispose();
    expect(seen).toEqual([["native", false]]);
    expect(referenceRunning).toBe(false);
  });

  it("leaves every per-frame hook a callable no-op", () => {
    const hooks = [
      "inspect",
      "computeAsync",
      "beginCompute",
      "finishCompute",
      "beginRender",
      "finishRender",
      "copyTextureToTexture",
      "copyFramebufferToTexture",
    ] as const;
    for (const hook of hooks) {
      expect(native[hook]()).toBeUndefined();
      expect(reference[hook]()).toBeUndefined();
    }
  });
});

describe("RendererUtils", () => {
  it("is one frozen namespace on both sides, not nine credits", () => {
    expect(Object.isFrozen(RendererUtils)).toBe(true);
    expect(Object.isFrozen(rendererUtils)).toBe(true);
    expect(Object.keys(RendererUtils).sort()).toEqual(UTIL_NAMES);
    expect(Object.keys(rendererUtils).sort()).toEqual(UTIL_NAMES);
  });

  it("saves r187's eighteen keys and restores all of them", () => {
    const nativeHost = stubRenderer();
    const referenceHost = stubRenderer();
    dirty(nativeHost);
    dirty(referenceHost);
    const key = saveRendererState(nativeHost as RenderStateHost);
    const reference = RendererUtils.saveRendererState(referenceHost);

    expect(Object.keys(reference)).toEqual(RENDERER_KEYS);
    expect(Object.keys(key).sort()).toEqual([...RENDERER_KEYS].sort());
    // Independent expected values for the hand-set state.
    expect(key).toMatchObject({
      toneMappingExposure: 1.75,
      outputColorSpace: "srgb",
      activeCubeFace: 3,
      activeMipmapLevel: 2,
      pixelRatio: 2,
      clearAlpha: 0.5,
      autoClear: false,
      autoClearColor: false,
      autoClearDepth: false,
      autoClearStencil: false,
      opaque: false,
      transparent: false,
      scissorTest: true,
    });
    expect([reference.toneMappingExposure, reference.pixelRatio]).toEqual([
      1.75, 2,
    ]);
    expect(reference.scissorTest).toBe(true);
    const clear = reference.clearColor as Color;
    expect([clear.r, clear.g, clear.b]).toEqual([0.2, 0.4, 0.6]);
    expect(key.clearColor?.toArray()).toEqual([0.2, 0.4, 0.6, 0.5]);

    resetRendererState(nativeHost as RenderStateHost, key);
    RendererUtils.resetRendererState(referenceHost, reference);
    restoreRendererState(nativeHost as RenderStateHost, key);
    RendererUtils.restoreRendererState(referenceHost, reference);
    for (const renderer of [nativeHost, referenceHost]) {
      const state = renderer.snapshot;
      expect(renderer.toneMappingExposure).toBe(1.75);
      expect(renderer.outputColorSpace).toBe("srgb");
      expect([
        renderer.autoClear,
        renderer.autoClearColor,
        renderer.autoClearDepth,
        renderer.autoClearStencil,
      ]).toEqual([false, false, false, false]);
      expect([renderer.opaque, renderer.transparent]).toEqual([false, false]);
      expect([state.clear.r, state.clear.g, state.clear.b]).toEqual([
        0.2, 0.4, 0.6,
      ]);
      expect(state.clearAlpha).toBe(0.5);
      expect(state.pixelRatio).toBe(2);
      expect(state.scissor).toBe(true);
      expect(state.target).toEqual({ id: "target" });
      expect([state.cube, state.mip]).toEqual([3, 2]);
      expect(state.mrt).toEqual({ id: "mrt" });
      expect(typeof state.override).toBe("function");
    }
  });

  it("resets the renderer to r187's defaults and returns the saved state", () => {
    const nativeHost = stubRenderer();
    const referenceHost = stubRenderer();
    dirty(nativeHost);
    dirty(referenceHost);
    const key = saveRendererState(nativeHost as RenderStateHost);
    const reference = RendererUtils.saveRendererState(referenceHost);

    // Both return the record they just filled, and it survives the reset.
    expect(resetRendererState(nativeHost as RenderStateHost, key)).toBe(key);
    expect(RendererUtils.resetRendererState(referenceHost, reference)).toBe(
      reference,
    );
    expect([key.toneMappingExposure, reference.toneMappingExposure]).toEqual([
      1.75, 1.75,
    ]);
    for (const renderer of [nativeHost, referenceHost]) {
      expect([
        renderer.autoClear,
        renderer.autoClearColor,
        renderer.autoClearDepth,
        renderer.autoClearStencil,
      ]).toEqual([true, true, true, true]);
      expect([renderer.opaque, renderer.transparent]).toEqual([true, true]);
      expect(renderer.snapshot.clear).toEqual({ r: 0, g: 0, b: 0 });
      expect(renderer.snapshot.clearAlpha).toBe(1);
      expect(renderer.snapshot.mrt).toBeNull();
      expect(renderer.snapshot.override).toBeNull();
      // r187's reset leaves exposure, colour space, pixel ratio, scissor and
      // the bound target alone — easy to assume "reset" means "everything".
      expect(renderer.toneMappingExposure).toBe(1.75);
      expect(renderer.snapshot.pixelRatio).toBe(2);
      expect(renderer.snapshot.scissor).toBe(true);
      expect(renderer.snapshot.target).toEqual({ id: "target" });
    }
  });

  it("uses a caller-supplied state record instead of a new one", () => {
    const nativeHost = stubRenderer();
    const referenceHost = stubRenderer();
    dirty(nativeHost);
    dirty(referenceHost);
    const reused: RendererState & { marker: string } = { marker: "kept" };
    const referenceReused = { marker: "kept" };
    expect(saveRendererState(nativeHost as RenderStateHost, reused)).toBe(
      reused,
    );
    expect(
      RendererUtils.saveRendererState(referenceHost, referenceReused),
    ).toBe(referenceReused);
    expect(reused).toHaveProperty("marker", "kept");
    expect(reused.toneMappingExposure).toBe(1.75);
    expect(referenceReused).toHaveProperty("marker", "kept");
  });

  it("saves, resets and restores the scene colour and override material", () => {
    const nativeScene = new Scene();
    // r187's helper reads `scene.background` / `scene.backgroundNode` on a
    // three.js `Scene`, which is the object it was written for.
    const referenceScene = new RefScene();
    const override = new UnlitMaterial();
    setSceneBackgroundColor(nativeScene, [0.25, 0.5, 0.75]);
    const saved = new Color().setRGB(0.25, 0.5, 0.75);
    (
      referenceScene as unknown as { overrideMaterial: UnlitMaterial }
    ).overrideMaterial = override;
    nativeScene.overrideMaterial = override;
    referenceScene.background = saved;

    const key = saveSceneState(nativeScene);
    const reference = RendererUtils.saveSceneState(referenceScene);
    expect(key).toEqual({
      background: [0.25, 0.5, 0.75, 1],
      overrideMaterial: override,
    });
    // r187's keys, exactly.
    expect(Object.keys(reference)).toEqual([
      "background",
      "backgroundNode",
      "overrideMaterial",
    ]);
    expect([reference.background, reference.overrideMaterial]).toEqual([
      saved,
      override,
    ]);

    resetSceneState(nativeScene, key);
    RendererUtils.resetSceneState(referenceScene, reference);
    expect(nativeScene.overrideMaterial).toBeNull();
    expect(getSceneBackgroundColor(nativeScene)).toBeUndefined();
    expect(referenceScene.overrideMaterial).toBeNull();
    expect(referenceScene.background).toBeNull();

    restoreSceneState(nativeScene, key);
    RendererUtils.restoreSceneState(referenceScene, reference);
    expect(nativeScene.overrideMaterial).toBe(override);
    expect(getSceneBackgroundColor(nativeScene)).toEqual([0.25, 0.5, 0.75, 1]);
    expect(referenceScene.overrideMaterial).toBe(override);
    expect(referenceScene.background).toBe(saved);
  });

  it("saves a scene with no background as null on both sides", () => {
    const nativeScene = new Scene();
    const referenceScene = new RefScene();
    const key = saveSceneState(nativeScene);
    const reference = RendererUtils.saveSceneState(referenceScene);
    expect(key).toEqual({ background: null, overrideMaterial: null });
    expect(reference.background).toBeNull();
    // r187 reads a `backgroundNode` a plain `Scene` does not own, so its record
    // has the key with value `undefined`. fourJS models no node slot at all and
    // says so here rather than inventing an `undefined` key.
    expect(Object.hasOwn(reference, "backgroundNode")).toBe(true);
    expect(reference.backgroundNode).toBeUndefined();
    expect(Object.hasOwn(key, "backgroundNode")).toBe(false);
    // And restoring that null clears a background set afterwards.
    setSceneBackgroundColor(nativeScene, [1, 0, 0]);
    restoreSceneState(nativeScene, key);
    expect(getSceneBackgroundColor(nativeScene)).toBeUndefined();
  });

  it("combines both records into one object for the combined helpers", () => {
    const nativeHost = stubRenderer();
    const referenceHost = stubRenderer();
    dirty(nativeHost);
    dirty(referenceHost);
    const nativeScene = new Scene();
    const referenceScene = new RefScene();
    setSceneBackgroundColor(nativeScene, [0.1, 0.2, 0.3]);
    referenceScene.background = new Color().setRGB(0.1, 0.2, 0.3);

    const key = saveRendererAndSceneState(
      nativeHost as RenderStateHost,
      nativeScene,
    );
    const reference = RendererUtils.saveRendererAndSceneState(
      referenceHost,
      referenceScene,
    );
    // One object: r187's eighteen renderer keys plus its three scene keys; the
    // fourJS record is the same minus the `backgroundNode` it does not model.
    expect(Object.keys(reference).sort()).toEqual(
      [
        ...RENDERER_KEYS,
        "background",
        "backgroundNode",
        "overrideMaterial",
      ].sort(),
    );
    expect(Object.keys(key).sort()).toEqual(
      [...RENDERER_KEYS, "background", "overrideMaterial"].sort(),
    );
    expect(key.background).toEqual([0.1, 0.2, 0.3, 1]);
    expect(key.toneMappingExposure).toBe(1.75);

    expect(
      resetRendererAndSceneState(
        nativeHost as RenderStateHost,
        nativeScene,
        key,
      ),
    ).toBe(key);
    expect(
      RendererUtils.resetRendererAndSceneState(
        referenceHost,
        referenceScene,
        reference,
      ),
    ).toBe(reference);
    expect(nativeHost.snapshot.clear).toEqual({ r: 0, g: 0, b: 0 });
    expect(referenceHost.snapshot.clear).toEqual({ r: 0, g: 0, b: 0 });
    expect([
      nativeScene.overrideMaterial,
      referenceScene.overrideMaterial,
    ]).toEqual([null, null]);

    restoreRendererAndSceneState(
      nativeHost as RenderStateHost,
      nativeScene,
      key,
    );
    RendererUtils.restoreRendererAndSceneState(
      referenceHost,
      referenceScene,
      reference,
    );
    for (const renderer of [nativeHost, referenceHost]) {
      expect(renderer.snapshot.clear).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
      expect(renderer.toneMappingExposure).toBe(1.75);
    }
  });

  it("leaves a member a partial host cannot report untouched", () => {
    // fourJS's published `Renderer` carries `toneMappingExposure` and nothing
    // else this file needs, so a host with one optional member must round-trip
    // that member and touch no other state.
    const partial: RenderStateHost = { toneMappingExposure: 0.5 };
    const state = saveRendererState(partial);
    expect(state).toEqual({ toneMappingExposure: 0.5 });
    resetRendererState(partial, state);
    restoreRendererState(partial, state);
    expect(partial.toneMappingExposure).toBe(0.5);
    partial.toneMappingExposure = 2.5;
    restoreRendererState(partial, state);
    expect(partial.toneMappingExposure).toBe(0.5);
  });

  it("restores a null render target instead of skipping it", () => {
    const host = stubRenderer();
    dirty(host);
    const saved = saveRendererState(host as RenderStateHost);
    host.setRenderTarget({ id: "later" }, 1, 1);
    restoreRendererState(host as RenderStateHost, saved);
    expect(host.snapshot.target).toEqual({ id: "target" });
    saved.renderTarget = null;
    host.setRenderTarget({ id: "later" }, 1, 1);
    restoreRendererState(host as RenderStateHost, saved);
    expect(host.snapshot.target).toBeNull();
  });

  it("defaults a hand-built record's face, level and clear alpha", () => {
    // A hand-written record need not carry the face fields, and its clear alpha
    // may be missing: restore must bind face 0 / level 0 and take the alpha from
    // the colour, which is what r187's defaults do.
    const host = stubRenderer();
    host.setRenderTarget({ id: "old" }, 2, 1);
    restoreRendererState(host as RenderStateHost, {
      // The stub accepts any object as a target; the record type names the real
      // class, and this row is about the numeric defaults.
      renderTarget: { id: "new" } as unknown as RenderTarget,
      clearColor: new Color4(0.5, 0.25, 0.125, 0.75),
    });
    expect(host.snapshot.target).toEqual({ id: "new" });
    expect([host.snapshot.cube, host.snapshot.mip]).toEqual([0, 0]);
    expect(host.snapshot.clear).toEqual({ r: 0.5, g: 0.25, b: 0.125 });
    expect(host.snapshot.clearAlpha).toBe(0.75);
  });
});

// Challenger probes for #1398c — adversarial rows written against the r187
// source in `node_modules/three/src/renderers/common/`, not against fourJS's
// own behaviour. Each one calls the imported `three/tsl` binding alongside the
// fourJS helper and asserts the same observable result, so an implementation
// drift shows up as a side-by-side mismatch rather than a restated claim.
describe("Challenger probes (1398c review)", () => {
  it("keys a three-object chain and keeps reversed depth-3 paths apart", () => {
    // The packet's rows stop at depth 2; r187's ChainMap is not depth-limited,
    // so the intermediate-creation loop must survive a third link on both sides.
    const a = {},
      b = {},
      c = {};
    const native = new ChainMap<number>();
    const reference = new RefChainMap();
    native.set([a, b, c], 11);
    reference.set([a, b, c], 11);
    expect(native.get([a, b, c])).toBe(11);
    expect(reference.get([a, b, c])).toBe(11);
    expect(native.get([c, b, a])).toBeUndefined();
    expect(reference.get([c, b, a])).toBeUndefined();
    // A prefix shared with the depth-3 chain stays its own entry, and a
    // one-key entry coexists with both.
    native.set([a], "one");
    reference.set([a], "one");
    native.set([a, b], "pair");
    reference.set([a, b], "pair");
    expect(native.get([a, b])).toBe("pair");
    expect(reference.get([a, b])).toBe("pair");
    expect(native.get([a])).toBe("one");
    expect(reference.get([a])).toBe("one");
    expect(native.get([a, b, c])).toBe(11);
    expect(reference.get([a, b, c])).toBe(11);
    // Deleting the deep entry leaves the shallow one.
    expect(native.delete([a, b, c])).toBe(true);
    expect(reference.delete([a, b, c])).toBe(true);
    expect(native.get([a, b, c])).toBeUndefined();
    expect(reference.get([a, b, c])).toBeUndefined();
    expect(native.get([a, b])).toBe("pair");
    expect(reference.get([a, b])).toBe("pair");
    expect(native.keyLengths).toEqual([1, 2, 3]);
    expect(Object.keys(reference.weakMaps).sort()).toEqual(["1", "2", "3"]);
  });

  it("throws TypeError for any primitive key and misses on get", () => {
    // r187's split is `WeakMap` semantics, not validation: every non-object
    // key throws on `set` (number, boolean, null, undefined) while `get` and
    // `delete` miss silently. The packet's row only covers string keys.
    const native = new ChainMap<number>();
    const reference = new RefChainMap();
    for (const primitive of [1, true, null]) {
      const path = [primitive, {}] as unknown as readonly object[];
      expect(() => native.set(path, 1)).toThrow(TypeError);
      expect(() => reference.set(path, 1)).toThrow(TypeError);
      // The failed `set` must not leave a half-written chain behind.
      expect(native.get(path)).toBeUndefined();
      expect(reference.get(path)).toBeUndefined();
    }
    expect(() => native.set([undefined, {}] as readonly object[], 1)).toThrow(
      TypeError,
    );
    expect(() =>
      reference.set([undefined, {}] as unknown as readonly object[], 1),
    ).toThrow(TypeError);
    const leafPrimitive = [{}] as unknown as readonly object[];
    leafPrimitive[0] = 7 as unknown as object;
    expect(() => native.set(leafPrimitive, 1)).toThrow(TypeError);
    expect(() =>
      reference.set([7 as unknown as object] as readonly object[], 1),
    ).toThrow(TypeError);
    const getPrimitive = [1] as unknown as readonly object[];
    expect(native.get(getPrimitive)).toBeUndefined();
    expect(reference.get(getPrimitive)).toBeUndefined();
    expect(native.delete(getPrimitive)).toBe(false);
    expect(reference.delete(getPrimitive)).toBe(false);
  });

  it("maps subtractive, multiply and custom to r187's constants", () => {
    // The packet's row covers normal/additive/none only. r187's `Blending` has
    // two more modes plus `CustomBlending`, and the constructor never switches
    // factors for any of them.
    expect(SubtractiveBlending).toBe(3);
    expect(MultiplyBlending).toBe(4);
    expect(CustomBlending).toBe(5);
    for (const [name, constant] of [
      ["subtractive", SubtractiveBlending],
      ["multiply", MultiplyBlending],
      ["custom", CustomBlending],
    ] as const) {
      const native = new RendererBlendMode(name);
      const reference = new RefBlendMode(constant);
      expect(native.blending).toBe(name);
      expect(reference.blending).toBe(constant);
      expect(native.blendSrc).toBe("src-alpha");
      expect(reference.blendSrc).toBe(SrcAlphaFactor);
      expect(native.blendDst).toBe("one-minus-src-alpha");
      expect(reference.blendDst).toBe(OneMinusSrcAlphaFactor);
      expect(native.blendEquation).toBe("add");
      expect(reference.blendEquation).toBe(AddEquation);
    }
  });

  it("emits dispose even without a running frame, once per call", () => {
    // r187's `dispose` guards only the `finish`, never the event: disposing an
    // idle inspector still announces itself, and a second dispose emits again.
    const native = new InspectorBase();
    const reference = new RefInspector();
    let nativeCount = 0;
    let referenceCount = 0;
    native.events.on("dispose", () => {
      nativeCount += 1;
    });
    reference.addEventListener("dispose", () => {
      referenceCount += 1;
    });
    native.dispose();
    reference.dispose();
    expect(nativeCount).toBe(1);
    expect(referenceCount).toBe(1);
    expect(native.isRunning).toBe(false);
    expect(reference.isRunning).toBe(false);
    native.dispose();
    reference.dispose();
    expect(nativeCount).toBe(2);
    expect(referenceCount).toBe(2);
    // The event payload matches r187's `{ type: "dispose" }` shape.
    const payloadInspector = new InspectorBase();
    const seen: Array<Record<string, unknown>> = [];
    payloadInspector.events.on("dispose", (event) => seen.push(event));
    payloadInspector.dispose();
    expect(seen).toEqual([{ type: "dispose" }]);
  });

  it("pins the nodeFrame difference: r187 throws, fourJS models none", () => {
    // The PR states `InspectorBase` has no `nodeFrame` because r187's getter
    // reaches into `renderer._nodes.nodeFrame`. Check that the difference is
    // what it says: r187's getter throws while unattached, fourJS has no such
    // property at all.
    const reference = new RefInspector();
    expect(
      () => (reference as unknown as { nodeFrame: unknown }).nodeFrame,
    ).toThrow(TypeError);
    const native = new InspectorBase() as unknown as { nodeFrame?: unknown };
    expect("nodeFrame" in native).toBe(false);
    expect(native.nodeFrame).toBeUndefined();
  });

  it("constructs white with alpha one from no arguments", () => {
    // r187's constructor has no r/g/b defaults; `Color`'s own initialise to 1.
    // fourJS hard-codes the same quartet — check it really matches.
    const native = new Color4();
    const reference = new RefColor4();
    expect(native.toArray()).toEqual([1, 1, 1, 1]);
    expect([reference.r, reference.g, reference.b, reference.a]).toEqual([
      1, 1, 1, 1,
    ]);
    expect(native.equals(reference)).toBe(true);
  });

  it("ignores an explicitly undefined alpha when copying", () => {
    // The `color.a !== undefined` guard sees a property that exists but holds
    // `undefined`; the receiver's alpha must survive on both sides.
    const native = new Color4(1, 1, 1, 0.9).copy({
      r: 0.1,
      g: 0.2,
      b: 0.3,
      a: undefined,
    });
    expect(native.toArray()).toEqual([0.1, 0.2, 0.3, 0.9]);
    const reference = new RefColor4(1, 1, 1, 0.9).copy({
      r: 0.1,
      g: 0.2,
      b: 0.3,
      a: undefined,
    });
    expect([reference.r, reference.g, reference.b, reference.a]).toEqual([
      0.1, 0.2, 0.3, 0.9,
    ]);
  });

  it("stores numeric components without r187's ColorManagement decode", () => {
    // The PR's stated difference: fourJS `Color4` holds four linear-light
    // numbers and parses nothing, while r187's `Color4 extends Color` decodes
    // a hex or CSS string from sRGB into the working space. Pin the concrete
    // numbers so the caveat stays true: 0x808080 sRGB decodes to linear
    // 0.21586…, not to 128/255.
    expect(new RefColor4(0x808080).r).toBeCloseTo(0.2158605, 6);
    expect(new RefColor4("#808080").r).toBeCloseTo(0.2158605, 6);
    // And fourJS's numeric construction stores the authored value untouched.
    expect(new Color4(0.5, 0.5, 0.5).r).toBe(0.5);
  });

  it("fills a pre-seeded clearColor in place on both sides", () => {
    // r187 passes `state.clearColor || new Color()` into `getClearColor`, so a
    // caller's pre-seeded colour is reused, not replaced. fourJS claims the
    // same (`?? new Color4()`); check the identity survives the save.
    const nativeHost = stubRenderer();
    const pre = new Color4(9, 9, 9, 9);
    const state = saveRendererState(nativeHost as RenderStateHost, {
      clearColor: pre,
    });
    expect(state.clearColor).toBe(pre);
    expect(pre.toArray()).toEqual([0.2, 0.4, 0.6, 0.5]);

    const referenceHost = stubRenderer();
    const refPre = new RefColor4(9, 9, 9, 9);
    const refState = RendererUtils.saveRendererState(referenceHost, {
      clearColor: refPre,
    });
    expect(refState.clearColor).toBe(refPre);
    expect([refPre.r, refPre.g, refPre.b]).toEqual([0.2, 0.4, 0.6]);
  });

  it("restores the exact override function object", () => {
    // `typeof state.override === "function"` would pass for any function; the
    // restored one must be the very object that was saved, on both sides.
    const fn = () => {};
    const nativeHost = stubRenderer();
    const referenceHost = stubRenderer();
    const nativeFn: RenderObjectFunction = fn;
    nativeHost.setRenderObjectFunction(nativeFn);
    referenceHost.setRenderObjectFunction(fn);
    const state = saveRendererState(nativeHost as RenderStateHost);
    const reference = RendererUtils.saveRendererState(referenceHost);
    expect(state.renderObjectFunction).toBe(nativeFn);
    expect(reference.renderObjectFunction).toBe(fn);
    nativeHost.setRenderObjectFunction(null);
    referenceHost.setRenderObjectFunction(null);
    restoreRendererState(nativeHost as RenderStateHost, state);
    RendererUtils.restoreRendererState(referenceHost, reference);
    expect(nativeHost.snapshot.override).toBe(nativeFn);
    expect(referenceHost.snapshot.override).toBe(fn);
  });

  it("restores a record without clearAlpha the way r187's default does", () => {
    // r187 passes `state.clearAlpha` straight through, so a real renderer's
    // `setClearColor(color, alpha = 1)` restores alpha **1** when the record
    // omits it — not the colour's own alpha. fourJS falls back to
    // `state.clearColor.a` instead, so the two sides must disagree here unless
    // the helper matches r187.
    const nativeHost = stubRenderer();
    const referenceHost = stubRenderer();
    restoreRendererState(nativeHost as RenderStateHost, {
      renderTarget: { id: "new" } as unknown as RenderTarget,
      clearColor: new Color4(0.5, 0.25, 0.125, 0.75),
    });
    RendererUtils.restoreRendererState(referenceHost, {
      renderTarget: { id: "new" },
      clearColor: new RefColor4(0.5, 0.25, 0.125, 0.75),
    });
    expect([nativeHost.snapshot.cube, nativeHost.snapshot.mip]).toEqual([0, 0]);
    expect([referenceHost.snapshot.cube, referenceHost.snapshot.mip]).toEqual([
      0, 0,
    ]);
    expect(referenceHost.snapshot.clear).toEqual({
      r: 0.5,
      g: 0.25,
      b: 0.125,
    });
    // The side-by-side check the packet's own hand-built-record row never
    // makes: both stubs must end on the same alpha.
    expect(nativeHost.snapshot.clearAlpha).toBe(
      referenceHost.snapshot.clearAlpha,
    );
    expect(referenceHost.snapshot.clearAlpha).toBe(1);
  });

  it("fills a caller-supplied scene record in place", () => {
    // `saveSceneState(scene, state = {})` must reuse the record the caller
    // passed and keep its unrelated keys, on both sides.
    const nativeScene = new Scene();
    setSceneBackgroundColor(nativeScene, [0.1, 0.2, 0.3]);
    const reused: SceneState & { marker: string } = {
      marker: "kept",
      background: null,
      overrideMaterial: null,
    };
    expect(saveSceneState(nativeScene, reused)).toBe(reused);
    expect(reused.background).toEqual([0.1, 0.2, 0.3, 1]);
    expect(reused.marker).toBe("kept");

    const referenceScene = new RefScene();
    const refColor = new Color().setRGB(0.1, 0.2, 0.3);
    referenceScene.background = refColor;
    const refReused: Record<string, unknown> = { marker: "kept" };
    expect(RendererUtils.saveSceneState(referenceScene, refReused)).toBe(
      refReused,
    );
    expect(refReused.background).toBe(refColor);
    expect(refReused.marker).toBe("kept");
  });
});
