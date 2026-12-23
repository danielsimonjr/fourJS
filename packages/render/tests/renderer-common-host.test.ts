/**
 * Host-only r187 comparisons for the five `renderers/common` exports of #1398c:
 * `BlendMode`, `ChainMap`, `Color4`, `InspectorBase` and `RendererUtils`.
 *
 * Every expected value is written out here. Each row was also run against the
 * `three/tsl` binding of three@0.187.0 with the same input, and gave the same
 * observable result unless its comment names a difference. None of the five has
 * a pixel, so there is no GPU readback and no browser fixture (see
 * `renderer-common-host.ts`).
 *
 * The renderer is a plain object with the methods r187's `RendererUtils.js`
 * calls, because a real renderer needs a DOM canvas in Node.
 */

import { UnlitMaterial } from "@fourjs/materials";
import { Scene } from "@fourjs/scene";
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
 * testing.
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
    toneMapping: "none",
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
    getClearColor(out: Color4) {
      return out.set(s.clear.r, s.clear.g, s.clear.b, s.clearAlpha);
    },
    getClearAlpha: () => s.clearAlpha,
    getScissorTest: () => s.scissor,
    setMRT(mrt: object | null) {
      s.mrt = mrt;
    },
    setRenderObjectFunction(fn: RenderObjectFunction | null) {
      s.override = fn;
    },
    setClearColor(color: { r: number; g: number; b: number }, a = 1) {
      s.clear = { r: color.r, g: color.g, b: color.b };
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
  r.setClearColor({ r: 0.2, g: 0.4, b: 0.6 }, 0.5);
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
    expect(native.toArray()).toEqual([0.2, 0.4, 0.6, 0.8]);
  });

  it("defaults alpha to one, not zero", () => {
    // The plan's challenger 3: an omitted fourth argument must not leave 0.
    const native = new Color4(0.2, 0.4, 0.6);
    expect(native.a).toBe(1);
    expect(native.toArray()).toEqual([0.2, 0.4, 0.6, 1]);
    // `set`'s omitted alpha defaults the same way.
    expect(new Color4(0, 0, 0, 0).set(0.9, 0.8, 0.7).a).toBe(1);
  });

  it("iterates r, g, b, a in order and clones independently", () => {
    const native = [...new Color4(0.2, 0.4, 0.6, 0.8)];
    expect(native).toEqual([0.2, 0.4, 0.6, 0.8]);
    const source = new Color4(0.2, 0.4, 0.6, 0.8);
    expect(source.clone()).not.toBe(source);
    expect(source.clone().toArray()).toEqual(source.toArray());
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
  });
});

describe("ChainMap", () => {
  it("stores a value under an object path and misses a reversed one", () => {
    const a = {},
      b = {};
    const native = new ChainMap<number>();
    expect(native.set([a, b], 7)).toBe(native);
    expect(native.get([a, b])).toBe(7);
    expect(native.get([b, a])).toBeUndefined();
  });

  it("keeps path lengths apart and reuses an existing intermediate", () => {
    const a = {},
      b = {},
      c = {};
    const native = new ChainMap<string | number>();
    native.set([a], "short");
    native.set([a, b], "long");
    native.set([a, c], 2);
    native.set([a, b], 3);
    // A sibling under the same prefix survives the overwrite, and the one-key
    // entry is untouched by two-key writes.
    expect([native.get([a]), native.get([a, b]), native.get([a, c])]).toEqual([
      "short",
      3,
      2,
    ]);

    expect(native.keyLengths).toEqual([1, 2]);
  });

  it("deletes one entry and reports whether it was there", () => {
    const a = {},
      b = {};
    const native = new ChainMap<number>();
    native.set([a, b], 1);
    expect(native.delete([a, b])).toBe(true);
    expect(native.get([a, b])).toBeUndefined();
    expect(native.delete([a, b])).toBe(false);
    expect(native.delete([b, a])).toBe(false);
  });

  it("throws TypeError on a primitive key", () => {
    // The plan's challenger 2: string keys reach `WeakMap.set` and throw.
    const native = new ChainMap<number>();
    expect(() => native.set(["x"], 1)).toThrow(TypeError);
    // …and an empty path does too, because its last key is `undefined`.
    expect(() => native.set([], 1)).toThrow(TypeError);
    // `get`/`delete` miss rather than throw, which is the other half of r187's
    // split and the reason this is not simply a validation check.
    expect(native.get(["x"])).toBeUndefined();
  });
});

describe("RendererBlendMode", () => {
  it("starts in the normal mode with straight-alpha factors", () => {
    // The defaults of r187 BlendMode: NormalBlending with the SrcAlphaFactor,
    // OneMinusSrcAlphaFactor and AddEquation constants.
    const native = new RendererBlendMode();
    expect(native.blending).toBe("normal");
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
    expect(native.blending).toBe("additive");
    expect(native.blendSrc).toBe("src-alpha");
    expect(native.blendDst).toBe("one-minus-src-alpha");
    // The remaining modes r187 names NormalBlending and NoBlending.
    for (const name of ["normal", "none"] as const)
      expect(new RendererBlendMode(name).blending).toBe(name);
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
  });
});

describe("InspectorBase", () => {
  let native: InspectorBase;

  beforeEach(() => {
    native = new InspectorBase();
  });

  it("starts idle, enabled and unattached", () => {
    expect([native.isRunning, native.enabled]).toEqual([false, true]);
    expect(native.currentFrame).toBeNull();
    expect(native.getRenderer()).toBeNull();
  });

  it("toggles isRunning between begin and finish", () => {
    // The plan is explicit that these are not no-ops.
    native.begin();
    expect(native.isRunning).toBe(true);
    native.finish();
    expect(native.isRunning).toBe(false);
  });

  it("returns itself from setRenderer and reports what it was given", () => {
    const marker = { id: "renderer" };
    expect(native.setRenderer(marker)).toBe(native);
    expect(native.getRenderer()).toBe(marker);
  });

  it("finishes a running frame before it announces dispose", () => {
    // The listener observes `false`: dispose finished the frame first.
    const seen: Array<[string, boolean]> = [];
    native.events.on("dispose", () => seen.push(["native", native.isRunning]));
    native.begin();
    native.dispose();
    expect(seen).toEqual([["native", false]]);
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
    for (const hook of hooks) expect(native[hook]()).toBeUndefined();
  });
});

describe("RendererUtils", () => {
  it("is one frozen namespace with r187's nine names", () => {
    expect(Object.isFrozen(rendererUtils)).toBe(true);
    expect(Object.keys(rendererUtils).sort()).toEqual(UTIL_NAMES);
  });

  it("saves r187's eighteen keys and restores all of them", () => {
    const nativeHost = stubRenderer();
    dirty(nativeHost);
    const key = saveRendererState(nativeHost as RenderStateHost);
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
    expect(key.clearColor?.toArray()).toEqual([0.2, 0.4, 0.6, 0.5]);

    resetRendererState(nativeHost as RenderStateHost, key);
    restoreRendererState(nativeHost as RenderStateHost, key);
    const state = nativeHost.snapshot;
    expect(nativeHost.toneMappingExposure).toBe(1.75);
    expect(nativeHost.outputColorSpace).toBe("srgb");
    expect([
      nativeHost.autoClear,
      nativeHost.autoClearColor,
      nativeHost.autoClearDepth,
      nativeHost.autoClearStencil,
    ]).toEqual([false, false, false, false]);
    expect([nativeHost.opaque, nativeHost.transparent]).toEqual([false, false]);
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
  });

  it("resets the renderer to r187's defaults and returns the saved state", () => {
    const nativeHost = stubRenderer();
    dirty(nativeHost);
    const key = saveRendererState(nativeHost as RenderStateHost);

    // Like r187's, it returns the record it just filled, which survives the reset.
    expect(resetRendererState(nativeHost as RenderStateHost, key)).toBe(key);
    expect(key.toneMappingExposure).toBe(1.75);
    expect([
      nativeHost.autoClear,
      nativeHost.autoClearColor,
      nativeHost.autoClearDepth,
      nativeHost.autoClearStencil,
    ]).toEqual([true, true, true, true]);
    expect([nativeHost.opaque, nativeHost.transparent]).toEqual([true, true]);
    expect(nativeHost.snapshot.clear).toEqual({ r: 0, g: 0, b: 0 });
    expect(nativeHost.snapshot.clearAlpha).toBe(1);
    expect(nativeHost.snapshot.mrt).toBeNull();
    expect(nativeHost.snapshot.override).toBeNull();
    // r187's reset leaves exposure, colour space, pixel ratio, scissor and
    // the bound target alone — easy to assume "reset" means "everything".
    expect(nativeHost.toneMappingExposure).toBe(1.75);
    expect(nativeHost.snapshot.pixelRatio).toBe(2);
    expect(nativeHost.snapshot.scissor).toBe(true);
    expect(nativeHost.snapshot.target).toEqual({ id: "target" });
  });

  it("uses a caller-supplied state record instead of a new one", () => {
    const nativeHost = stubRenderer();
    dirty(nativeHost);
    const reused: RendererState & { marker: string } = { marker: "kept" };
    expect(saveRendererState(nativeHost as RenderStateHost, reused)).toBe(
      reused,
    );
    expect(reused).toHaveProperty("marker", "kept");
    expect(reused.toneMappingExposure).toBe(1.75);
  });

  it("saves, resets and restores the scene colour and override material", () => {
    const nativeScene = new Scene();
    const override = new UnlitMaterial();
    setSceneBackgroundColor(nativeScene, [0.25, 0.5, 0.75]);
    nativeScene.overrideMaterial = override;

    const key = saveSceneState(nativeScene);
    expect(key).toEqual({
      background: [0.25, 0.5, 0.75, 1],
      overrideMaterial: override,
    });
    // r187 records background, backgroundNode and overrideMaterial.

    resetSceneState(nativeScene, key);
    expect(nativeScene.overrideMaterial).toBeNull();
    expect(getSceneBackgroundColor(nativeScene)).toBeUndefined();

    restoreSceneState(nativeScene, key);
    expect(nativeScene.overrideMaterial).toBe(override);
    expect(getSceneBackgroundColor(nativeScene)).toEqual([0.25, 0.5, 0.75, 1]);
  });

  it("saves a scene with no background as null", () => {
    const nativeScene = new Scene();

    const key = saveSceneState(nativeScene);
    expect(key).toEqual({ background: null, overrideMaterial: null });
    // r187 reads a `backgroundNode` a plain `Scene` does not own, so its record
    // has the key with value `undefined`. fourJS models no node slot at all and
    // says so here rather than inventing an `undefined` key.
    expect(Object.hasOwn(key, "backgroundNode")).toBe(false);
    // And restoring that null clears a background set afterwards.
    setSceneBackgroundColor(nativeScene, [1, 0, 0]);
    restoreSceneState(nativeScene, key);
    expect(getSceneBackgroundColor(nativeScene)).toBeUndefined();
  });

  it("combines both records into one object for the combined helpers", () => {
    const nativeHost = stubRenderer();
    dirty(nativeHost);
    const nativeScene = new Scene();
    setSceneBackgroundColor(nativeScene, [0.1, 0.2, 0.3]);

    const key = saveRendererAndSceneState(
      nativeHost as RenderStateHost,
      nativeScene,
    );
    // One object: r187's eighteen renderer keys plus its three scene keys; the
    // fourJS record is the same minus the `backgroundNode` it does not model.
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
    expect(nativeHost.snapshot.clear).toEqual({ r: 0, g: 0, b: 0 });
    expect(nativeScene.overrideMaterial).toBeNull();

    restoreRendererAndSceneState(
      nativeHost as RenderStateHost,
      nativeScene,
      key,
    );
    expect(nativeHost.snapshot.clear).toEqual({ r: 0.2, g: 0.4, b: 0.6 });
    expect(nativeHost.toneMappingExposure).toBe(1.75);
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
    // may be missing: restore must bind face 0 / level 0 and pass alpha **1**
    // into `setClearColor`, matching r187's `state.clearAlpha ?? 1` default.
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
    expect(host.snapshot.clearAlpha).toBe(1);
  });
});

// Challenger probes for #1398c — adversarial rows written against the r187
// source in `src/renderers/common/`, not against fourJS's own behaviour. The
// `three/tsl` bindings of three@0.187.0 gave the results asserted here.
describe("Challenger probes (1398c review)", () => {
  it("keys a three-object chain and keeps reversed depth-3 paths apart", () => {
    // The packet's rows stop at depth 2; r187's ChainMap is not depth-limited,
    // so the intermediate-creation loop must survive a third link.
    const a = {},
      b = {},
      c = {};
    const native = new ChainMap<number | string>();
    native.set([a, b, c], 11);
    expect(native.get([a, b, c])).toBe(11);
    expect(native.get([c, b, a])).toBeUndefined();
    // A prefix shared with the depth-3 chain stays its own entry, and a
    // one-key entry coexists with both.
    native.set([a], "one");
    native.set([a, b], "pair");
    expect(native.get([a, b])).toBe("pair");
    expect(native.get([a])).toBe("one");
    expect(native.get([a, b, c])).toBe(11);
    // Deleting the deep entry leaves the shallow one.
    expect(native.delete([a, b, c])).toBe(true);
    expect(native.get([a, b, c])).toBeUndefined();
    expect(native.get([a, b])).toBe("pair");
    expect(native.keyLengths).toEqual([1, 2, 3]);
  });

  it("throws TypeError for any primitive key and misses on get", () => {
    // r187's split is `WeakMap` semantics, not validation: every non-object
    // key throws on `set` (number, boolean, null, undefined) while `get` and
    // `delete` miss silently. The packet's row only covers string keys.
    const native = new ChainMap<number>();
    for (const primitive of [1, true, null]) {
      const path = [primitive, {}] as unknown as readonly object[];
      expect(() => native.set(path, 1)).toThrow(TypeError);
      // The failed `set` must not leave a half-written chain behind.
      expect(native.get(path)).toBeUndefined();
    }
    expect(() => native.set([undefined, {}] as readonly object[], 1)).toThrow(
      TypeError,
    );
    const leafPrimitive: object[] = [7 as unknown as object];
    expect(() => native.set(leafPrimitive, 1)).toThrow(TypeError);
    const getPrimitive = [1] as unknown as readonly object[];
    expect(native.get(getPrimitive)).toBeUndefined();
    expect(native.delete(getPrimitive)).toBe(false);
  });

  it("keeps the default factors for subtractive, multiply and custom modes like r187", () => {
    // The packet's row covers normal/additive/none only. r187's `Blending` has
    // two more modes (SubtractiveBlending is 3, MultiplyBlending is 4) plus
    // CustomBlending (5), and the constructor never switches factors for any.
    for (const name of ["subtractive", "multiply", "custom"] as const) {
      const native = new RendererBlendMode(name);
      expect(native.blending).toBe(name);
      expect(native.blendSrc).toBe("src-alpha");
      expect(native.blendDst).toBe("one-minus-src-alpha");
      expect(native.blendEquation).toBe("add");
    }
  });

  it("emits dispose even without a running frame, once per call", () => {
    // r187's `dispose` guards only the `finish`, never the event: disposing an
    // idle inspector still announces itself, and a second dispose emits again.
    const native = new InspectorBase();
    let nativeCount = 0;
    native.events.on("dispose", () => {
      nativeCount += 1;
    });
    native.dispose();
    expect(nativeCount).toBe(1);
    expect(native.isRunning).toBe(false);
    native.dispose();
    expect(nativeCount).toBe(2);
    // The event payload matches r187's `{ type: "dispose" }` shape.
    const payloadInspector = new InspectorBase();
    const seen: Array<Record<string, unknown>> = [];
    payloadInspector.events.on("dispose", (event) => seen.push(event));
    payloadInspector.dispose();
    expect(seen).toEqual([{ type: "dispose" }]);
  });

  it("models no nodeFrame, where the r187 getter throws", () => {
    // The PR states `InspectorBase` has no `nodeFrame` because r187's getter
    // reaches into `renderer._nodes.nodeFrame`. r187's getter throws a
    // TypeError while unattached; fourJS has no such property at all.
    const native = new InspectorBase() as unknown as { nodeFrame?: unknown };
    expect("nodeFrame" in native).toBe(false);
    expect(native.nodeFrame).toBeUndefined();
  });

  it("constructs white with alpha one from no arguments", () => {
    // r187's constructor has no r/g/b defaults; `Color`'s own initialise to 1.
    // fourJS hard-codes the same quartet — check it really matches.
    const native = new Color4();
    expect(native.toArray()).toEqual([1, 1, 1, 1]);
  });

  it("ignores an explicitly undefined alpha when copying", () => {
    // The `color.a !== undefined` guard sees a property that exists but holds
    // `undefined`; the receiver's alpha must survive.
    const native = new Color4(1, 1, 1, 0.9).copy({
      r: 0.1,
      g: 0.2,
      b: 0.3,
      a: undefined,
    });
    expect(native.toArray()).toEqual([0.1, 0.2, 0.3, 0.9]);
  });

  it("stores numeric components without r187's ColorManagement decode", () => {
    // The PR's stated difference: fourJS `Color4` holds four linear-light
    // numbers and parses nothing, while r187's `Color4 extends Color` decodes
    // a hex or CSS string from sRGB into the working space. For example,
    // 0x808080 sRGB decodes to linear 0.21586… there, not to 128/255.
    // And fourJS's numeric construction stores the authored value untouched.
    expect(new Color4(0.5, 0.5, 0.5).r).toBe(0.5);
  });

  it("fills a pre-seeded clearColor in place", () => {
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
  });

  it("restores the exact override function object", () => {
    // `typeof state.override === "function"` would pass for any function; the
    // restored one must be the very object that was saved.
    const fn = () => {};
    const nativeHost = stubRenderer();
    const nativeFn: RenderObjectFunction = fn;
    nativeHost.setRenderObjectFunction(nativeFn);
    const state = saveRendererState(nativeHost as RenderStateHost);
    expect(state.renderObjectFunction).toBe(nativeFn);
    nativeHost.setRenderObjectFunction(null);
    restoreRendererState(nativeHost as RenderStateHost, state);
    expect(nativeHost.snapshot.override).toBe(nativeFn);
  });

  it("restores a record without clearAlpha the way r187's default does", () => {
    // r187 passes `state.clearAlpha` straight through, so a real renderer's
    // `setClearColor(color, alpha = 1)` restores alpha **1** when the record
    // omits it — not the colour's own alpha.
    const nativeHost = stubRenderer();
    restoreRendererState(nativeHost as RenderStateHost, {
      renderTarget: { id: "new" } as unknown as RenderTarget,
      clearColor: new Color4(0.5, 0.25, 0.125, 0.75),
    });
    expect([nativeHost.snapshot.cube, nativeHost.snapshot.mip]).toEqual([0, 0]);
    // The r187 helper restores alpha 1 into the same stub renderer.
    expect(nativeHost.snapshot.clearAlpha).toBe(1);
  });

  it("fills a caller-supplied scene record in place", () => {
    // `saveSceneState(scene, state = {})` must reuse the record the caller
    // passed and keep its unrelated keys.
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
  });
});
