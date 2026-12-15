/**
 * The renderer-side host utilities r187 keeps in `src/renderers/common/` —
 * `BlendMode`, `ChainMap`, `Color4`, `InspectorBase` and `RendererUtils` — in
 * fourJS's own vocabulary (three@0.187.0; #1398c).
 *
 * None of the five has a pixel. They are the bookkeeping a renderer does around
 * the draws: how a blend state is described, how per-context caches are keyed,
 * what a four-component clear colour is, what an inspector's lifecycle looks
 * like, and how a nested pass saves and restores the state it borrowed. Each
 * comparison is therefore a package test against the pinned r187 export
 * (`packages/render/tests/renderer-common-host.test.ts`), not a browser
 * readback — the host-only route #1395b took for `js`.
 *
 * ## Where fourJS deliberately differs
 *
 * - **`Color4` is numeric and linear.** r187's `Color4 extends Color`, so its
 *   constructor also decodes hex and CSS strings through `ColorManagement`.
 *   §60a keeps authoring space and working space apart, so {@link Color4} holds
 *   four **linear-light** components and parses nothing; `@fourjs/math`'s
 *   `parseColor` (sRGB) plus `srgbToLinearRGBA` are the authoring boundary.
 * - **`RendererBlendMode` speaks fourJS's blend names** (`"src-alpha"`, …)
 *   rather than three's numeric enumerants; `@fourjs/materials` already names
 *   every factor, and the comparison test bridges the two.
 * - **`InspectorBase` has no `nodeFrame`.** r187's getter reaches into
 *   `renderer._nodes.nodeFrame`; fourJS has no node frame object.
 * - **`saveRendererState` takes a structural {@link RenderStateHost}**, not a
 *   full renderer. Every member is optional, so **any fourJS `Renderer` is
 *   assignable** — `toneMappingExposure` always round-trips and a backend opts
 *   into the rest by declaring it, the stance `Renderer.statistics` takes.
 * - **Scene state is colour plus override material.** r187 saves one
 *   `background` union slot, a `backgroundNode` and the override. fourJS splits
 *   a background into three typed authored settings (colour, screen texture,
 *   cube environment) and has no node slot, so {@link saveSceneState} records
 *   the colour slot — the one a nested capture neutralises — and says so.
 */

import { EventEmitter } from "@fourjs/core";
import type { ColorSpace } from "@fourjs/math";
import type { Scene, SceneMaterial } from "@fourjs/scene";
import type { BlendEquation, BlendFactor } from "@fourjs/materials";
import type { RenderTarget } from "./render-target.js";
import {
  getSceneBackgroundColor,
  setSceneBackgroundColor,
} from "./scene-background-color.js";

/** A four-component linear-light colour — r187's `Color4` as a value object. */
export class Color4 {
  /** Red, linear-light in `0..1` (may exceed it for HDR, §60a). */
  r: number;
  /** Green, linear-light. */
  g: number;
  /** Blue, linear-light. */
  b: number;
  /** Alpha, straight (non-premultiplied). **Defaults to one.** */
  a: number;

  /**
   * Builds a linear-light colour; omitted components default to one.
   *
   * @param a Alpha; defaults to one, so an omitted argument is never zero.
   */
  constructor(r = 1, g = 1, b = 1, a = 1) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
  }

  /** Overwrites all four components. `a` defaults to one, as r187's override does. */
  set(r: number, g: number, b: number, a = 1): this {
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
    return this;
  }

  /**
   * Copies `r`/`g`/`b` from any value and its `a` **only when that value has
   * one**, so a three-component source keeps the receiver's alpha.
   */
  copy(color: Readonly<{ r: number; g: number; b: number; a?: number }>): this {
    if (color.a !== undefined) this.a = color.a;
    return this.set(color.r, color.g, color.b, this.a);
  }

  /** A new colour with these four components. */
  clone(): Color4 {
    return new Color4(this.r, this.g, this.b, this.a);
  }

  /** Whether every component matches another colour. */
  equals(
    other: Readonly<{ r: number; g: number; b: number; a: number }>,
  ): boolean {
    return (
      this.r === other.r &&
      this.g === other.g &&
      this.b === other.b &&
      this.a === other.a
    );
  }

  /** This colour as a fresh `[r, g, b, a]` array the caller owns. */
  toArray(): [number, number, number, number] {
    return [this.r, this.g, this.b, this.a];
  }

  /** Iterates `r`, `g`, `b`, `a`, matching r187's spread order. */
  *[Symbol.iterator](): Generator<number, void, undefined> {
    yield this.r;
    yield this.g;
    yield this.b;
    yield this.a;
  }
}

/**
 * A path element as a `WeakMap` key.
 *
 * A `WeakMap` accepts only objects at the type level but has defined runtime
 * behaviour for everything else — `get`/`delete` miss, `set` throws
 * `TypeError` — and r187 relies on exactly that split.
 */
function weakKey(value: unknown): object {
  return value as object;
}

/**
 * Hierarchical, weakly-held key/value store — r187's `ChainMap`.
 *
 * Keys are object paths, so `set([a, b], v)` and `get([b, a])` are different
 * entries, and each path length gets its own `WeakMap`.
 */
export class ChainMap<Value = unknown> {
  /** One weak map per path length, created on first use. */
  readonly #byLength = new Map<number, WeakMap<object, unknown>>();

  /** Path lengths this map has been asked about, ascending. */
  get keyLengths(): readonly number[] {
    return [...this.#byLength.keys()].sort((left, right) => left - right);
  }

  #weakMap(keys: readonly unknown[]): WeakMap<object, unknown> {
    let map = this.#byLength.get(keys.length);
    if (map === undefined) {
      map = new WeakMap();
      this.#byLength.set(keys.length, map);
    }
    return map;
  }

  /** The value at `keys`, or `undefined` when the path is absent. */
  get(keys: readonly unknown[]): Value | undefined {
    let map = this.#weakMap(keys);
    for (let i = 0; i < keys.length - 1; i += 1) {
      const next: unknown = map.get(weakKey(keys[i]));
      if (!(next instanceof WeakMap)) return undefined;
      map = next as WeakMap<object, unknown>;
    }
    const last = keys[keys.length - 1];
    return last === undefined ? undefined : (map.get(weakKey(last)) as Value);
  }

  /**
   * Stores `value` at `keys` and returns `this`. A primitive key reaches
   * `WeakMap.set` and throws `TypeError`; an **empty** path does too, because
   * its last key is `undefined` — r187's behaviour, kept rather than papered
   * over.
   */
  set(keys: readonly unknown[], value: Value): this {
    let cursor = this.#weakMap(keys);
    for (let i = 0; i < keys.length - 1; i += 1) {
      const key = weakKey(keys[i]);
      const next: unknown = cursor.get(key);
      if (next instanceof WeakMap) {
        cursor = next as WeakMap<object, unknown>;
        continue;
      }
      const created = new WeakMap<object, unknown>();
      cursor.set(key, created);
      cursor = created;
    }
    cursor.set(weakKey(keys[keys.length - 1]), value);
    return this;
  }

  /** Removes the entry at `keys`; `true` only when one was there. */
  delete(keys: readonly unknown[]): boolean {
    let map = this.#weakMap(keys);
    for (let i = 0; i < keys.length - 1; i += 1) {
      const next: unknown = map.get(weakKey(keys[i]));
      if (!(next instanceof WeakMap)) return false;
      map = next as WeakMap<object, unknown>;
    }
    const last = keys[keys.length - 1];
    return last === undefined ? false : map.delete(weakKey(last));
  }
}

/** Blending modes a pipeline can name (r187's `Blending` constants as words). */
export type RendererBlendingMode =
  "none" | "normal" | "additive" | "subtractive" | "multiply" | "custom";

/**
 * A blending configuration — r187's `BlendMode`.
 *
 * The constructor's quirk is preserved: it assigns `blending` and then
 * **always** writes the same three defaults, so passing `"additive"` changes
 * the mode alone and no factor. Factors only matter once `blending` is
 * `"custom"`, which is why a disagreeing pair is representable on purpose.
 */
export class RendererBlendMode {
  /** The blending mode. */
  blending: RendererBlendingMode;
  /** Source factor. `"src-alpha"` after every construction. */
  blendSrc: BlendFactor = "src-alpha";
  /** Destination factor. `"one-minus-src-alpha"` after every construction. */
  blendDst: BlendFactor = "one-minus-src-alpha";
  /** RGB equation. `"add"` after every construction. */
  blendEquation: BlendEquation = "add";
  /** Source alpha factor, or `null` to reuse {@link blendSrc}. */
  blendSrcAlpha: BlendFactor | null = null;
  /** Destination alpha factor, or `null` to reuse {@link blendDst}. */
  blendDstAlpha: BlendFactor | null = null;
  /** Alpha equation, or `null` to reuse {@link blendEquation}. */
  blendEquationAlpha: BlendEquation | null = null;
  /** Whether source RGB already includes its alpha. Defaults to false. */
  premultiplyAlpha = false;

  /**
   * Only {@link RendererBlendMode.blending} takes its value from the argument.
   *
   * @param blending The mode; defaults to `"normal"`.
   */
  constructor(blending: RendererBlendingMode = "normal") {
    this.blending = blending;
  }

  /** Copies every field from `source`. */
  copy(source: RendererBlendMode): this {
    this.blending = source.blending;
    this.blendSrc = source.blendSrc;
    this.blendDst = source.blendDst;
    this.blendEquation = source.blendEquation;
    this.blendSrcAlpha = source.blendSrcAlpha;
    this.blendDstAlpha = source.blendDstAlpha;
    this.blendEquationAlpha = source.blendEquationAlpha;
    this.premultiplyAlpha = source.premultiplyAlpha;
    return this;
  }

  /** A new configuration with the same fields. */
  clone(): RendererBlendMode {
    return new RendererBlendMode(this.blending).copy(this);
  }
}

/** What {@link InspectorBase} emits. */
export interface InspectorEventMap {
  /** The inspector released its resources; no further frames arrive. */
  dispose: { type: "dispose" };
}

/**
 * Base class for a render inspector — r187's `InspectorBase`.
 *
 * The observable host behaviour is the lifecycle: `isRunning` starts false,
 * `begin()` sets it true, `finish()` false, and `dispose()` finishes a running
 * inspector **before** announcing itself. The per-frame hooks are deliberately
 * empty overrides. Events use fourJS's typed {@link EventEmitter} (§6b), so
 * `dispose` is a typed map entry with an unsubscriber.
 */
export class InspectorBase {
  /** This inspector's event channel. */
  readonly events = new EventEmitter<InspectorEventMap>();
  /** Frame record a subclass fills in its own hooks. */
  currentFrame: unknown = null;
  /** Whether a frame is in progress. */
  isRunning = false;
  /** Whether this inspector should record anything. Defaults to true. */
  enabled = true;

  #rendererTarget: unknown = null;

  /** The renderer associated with this inspector, or `null`. */
  getRenderer(): unknown {
    return this.#rendererTarget;
  }

  /** Associates `renderer` and returns `this`, so a caller can chain. */
  setRenderer(renderer: unknown): this {
    this.#rendererTarget = renderer;
    return this;
  }

  /** Marks a frame as begun. */
  begin(): void {
    this.isRunning = true;
  }

  /** Marks the frame as finished. */
  finish(): void {
    this.isRunning = false;
  }

  /** Once per inspected node. A subclass overrides this. */
  inspect(): void {}
  /** When a compute dispatch is recorded. A subclass overrides this. */
  computeAsync(): void {}
  /** When a compute pass begins. A subclass overrides this. */
  beginCompute(): void {}
  /** When a compute pass ends. A subclass overrides this. */
  finishCompute(): void {}
  /** When a render pass begins. A subclass overrides this. */
  beginRender(): void {}
  /** When a render pass ends. A subclass overrides this. */
  finishRender(): void {}
  /** After a texture-to-texture copy. A subclass overrides this. */
  copyTextureToTexture(): void {}
  /** After a framebuffer-to-texture copy. A subclass overrides this. */
  copyFramebufferToTexture(): void {}

  /** Ends a running frame and emits {@link InspectorEventMap.dispose}. */
  dispose(): void {
    if (this.isRunning) this.finish();
    this.events.emit("dispose", { type: "dispose" });
  }
}

/** A backend's per-object draw override — r187's `renderObjectFunction`. */
export type RenderObjectFunction = (
  object: unknown,
  ...rest: readonly unknown[]
) => void;

/**
 * The renderer state the save/restore helpers read and write.
 *
 * Every member is optional and structural, so **any fourJS `Renderer` is
 * assignable**. A member the host omits is neither saved nor touched on reset
 * or restore, which is what makes a partial backend safe to snapshot.
 */
export interface RenderStateHost {
  /** Tone-mapping operator name, matching `ShaderToneMappingOperator`. */
  toneMapping?: string;
  /** Linear exposure multiplier. */
  toneMappingExposure?: number;
  /** Encoding of the output surface. */
  outputColorSpace?: ColorSpace;
  autoClear?: boolean;
  autoClearColor?: boolean;
  autoClearDepth?: boolean;
  autoClearStencil?: boolean;
  opaque?: boolean;
  transparent?: boolean;
  /** The bound off-screen target, if any. */
  getRenderTarget?(): RenderTarget | null;
  /** The active cube face of the bound target. */
  getActiveCubeFace?(): number;
  /** The active mip level of the bound target. */
  getActiveMipmapLevel?(): number;
  /** The per-object draw override in force. */
  getRenderObjectFunction?(): RenderObjectFunction | null;
  /** Logical pixels per drawing-buffer pixel. */
  getPixelRatio?(): number;
  /** The multi-render-target configuration in force. */
  getMRT?(): unknown;
  /** Copies the current clear colour into `out` and returns `out`. */
  getClearColor?(out: Color4): Color4;
  /** The current clear alpha. */
  getClearAlpha?(): number;
  /** Whether the scissor test is enabled. */
  getScissorTest?(): boolean;
  /** Replaces the MRT configuration. */
  setMRT?(mrt: unknown): void;
  /** Replaces the per-object draw override. */
  setRenderObjectFunction?(fn: RenderObjectFunction | null): void;
  /** Sets the clear colour and, optionally, its alpha. */
  setClearColor?(color: Color4, alpha?: number): void;
  /** Binds a target with its cube face and mip level. */
  setRenderTarget?(
    target: RenderTarget | null,
    activeCubeFace?: number,
    activeMipmapLevel?: number,
  ): void;
  /** Sets logical pixels per drawing-buffer pixel. */
  setPixelRatio?(ratio: number): void;
  /** Enables or disables the scissor test. */
  setScissorTest?(enabled: boolean): void;
}

/**
 * A saved renderer state. A key is present only if the host declared that
 * member, which is how "this backend cannot report it" stays distinct from
 * "this backend reports nothing".
 */
export interface RendererState {
  toneMapping?: string;
  toneMappingExposure?: number;
  outputColorSpace?: ColorSpace;
  renderTarget?: RenderTarget | null;
  activeCubeFace?: number;
  activeMipmapLevel?: number;
  renderObjectFunction?: RenderObjectFunction | null;
  pixelRatio?: number;
  mrt?: unknown;
  clearColor?: Color4;
  clearAlpha?: number;
  autoClear?: boolean;
  autoClearColor?: boolean;
  autoClearDepth?: boolean;
  autoClearStencil?: boolean;
  opaque?: boolean;
  transparent?: boolean;
  scissorTest?: boolean;
}

/** A saved scene state — see {@link saveSceneState} for what is omitted. */
export interface SceneState {
  /** Opaque linear background colour, or `null` when the root has none. */
  background: readonly [number, number, number, number] | null;
  /** Scene-wide replacement material, or `null`. */
  overrideMaterial: SceneMaterial | null;
}

/** The clear colour {@link resetRendererState} restores. */
const BLACK = Object.freeze(new Color4(0, 0, 0, 1));

/** Writes `value` under `key` only when the host actually reports it. */
function capture<K extends keyof RendererState>(
  state: RendererState,
  key: K,
  value: RendererState[K] | undefined,
): void {
  if (value !== undefined) state[key] = value;
  // A shared scratch record may have been filled by a richer host last frame.
  else if (Object.hasOwn(state, key)) delete state[key];
}

/**
 * Copies the renderer's current state into `state` and returns it.
 *
 * The record is reused, never replaced, so a save/restore pair inside a frame
 * allocates nothing. `state.clearColor` is filled in place when it is already a
 * {@link Color4}.
 */
export function saveRendererState(
  renderer: RenderStateHost,
  state: RendererState = {},
): RendererState {
  capture(state, "toneMapping", renderer.toneMapping);
  capture(state, "toneMappingExposure", renderer.toneMappingExposure);
  capture(state, "outputColorSpace", renderer.outputColorSpace);
  capture(state, "renderTarget", renderer.getRenderTarget?.());
  capture(state, "activeCubeFace", renderer.getActiveCubeFace?.());
  capture(state, "activeMipmapLevel", renderer.getActiveMipmapLevel?.());
  capture(state, "renderObjectFunction", renderer.getRenderObjectFunction?.());
  capture(state, "pixelRatio", renderer.getPixelRatio?.());
  capture(state, "mrt", renderer.getMRT?.());
  const clearColor = renderer.getClearColor?.(state.clearColor ?? new Color4());
  capture(state, "clearColor", clearColor);
  capture(state, "clearAlpha", renderer.getClearAlpha?.());
  capture(state, "autoClear", renderer.autoClear);
  capture(state, "autoClearColor", renderer.autoClearColor);
  capture(state, "autoClearDepth", renderer.autoClearDepth);
  capture(state, "autoClearStencil", renderer.autoClearStencil);
  capture(state, "opaque", renderer.opaque);
  capture(state, "transparent", renderer.transparent);
  capture(state, "scissorTest", renderer.getScissorTest?.());
  return state;
}

/**
 * Saves the renderer state into `state` **and** returns the renderer to its
 * defaults: no MRT, no draw override, an opaque black clear, every auto-clear
 * and both draw filters on.
 *
 * The save happens first and overwrites `state`, so what comes back is the
 * state as it was at the call. Exposure, colour space, pixel ratio, scissor and
 * the bound target are deliberately left alone — r187's choice, and a fact
 * worth pinning.
 */
export function resetRendererState(
  renderer: RenderStateHost,
  state: RendererState,
): RendererState {
  const saved = saveRendererState(renderer, state);
  renderer.setMRT?.(null);
  renderer.setRenderObjectFunction?.(null);
  renderer.setClearColor?.(BLACK, 1);
  if (renderer.autoClear !== undefined) renderer.autoClear = true;
  if (renderer.autoClearColor !== undefined) renderer.autoClearColor = true;
  if (renderer.autoClearDepth !== undefined) renderer.autoClearDepth = true;
  if (renderer.autoClearStencil !== undefined) renderer.autoClearStencil = true;
  if (renderer.opaque !== undefined) renderer.opaque = true;
  if (renderer.transparent !== undefined) renderer.transparent = true;
  return saved;
}

/**
 * Puts back everything {@link saveRendererState} recorded. A member the record
 * does not hold is left alone; one it holds as `null` is restored as `null`, so
 * "absent" and "restored to nothing" stay distinguishable.
 */
export function restoreRendererState(
  renderer: RenderStateHost,
  state: RendererState,
): void {
  if (state.toneMapping !== undefined) renderer.toneMapping = state.toneMapping;
  if (state.toneMappingExposure !== undefined)
    renderer.toneMappingExposure = state.toneMappingExposure;
  if (state.outputColorSpace !== undefined)
    renderer.outputColorSpace = state.outputColorSpace;
  if (state.renderTarget !== undefined)
    renderer.setRenderTarget?.(
      state.renderTarget,
      state.activeCubeFace ?? 0,
      state.activeMipmapLevel ?? 0,
    );
  if (state.renderObjectFunction !== undefined)
    renderer.setRenderObjectFunction?.(state.renderObjectFunction);
  if (state.pixelRatio !== undefined)
    renderer.setPixelRatio?.(state.pixelRatio);
  if (state.mrt !== undefined) renderer.setMRT?.(state.mrt);
  if (state.clearColor !== undefined)
    renderer.setClearColor?.(state.clearColor.clone(), state.clearAlpha ?? 1);
  if (state.autoClear !== undefined) renderer.autoClear = state.autoClear;
  if (state.autoClearColor !== undefined)
    renderer.autoClearColor = state.autoClearColor;
  if (state.autoClearDepth !== undefined)
    renderer.autoClearDepth = state.autoClearDepth;
  if (state.autoClearStencil !== undefined)
    renderer.autoClearStencil = state.autoClearStencil;
  if (state.opaque !== undefined) renderer.opaque = state.opaque;
  if (state.transparent !== undefined) renderer.transparent = state.transparent;
  if (state.scissorTest !== undefined)
    renderer.setScissorTest?.(state.scissorTest);
}

/**
 * Records a root's background colour and override material.
 *
 * r187 stores one `background` union slot plus a `backgroundNode`. fourJS
 * splits a background into three typed authored settings — colour
 * (`setSceneBackgroundColor`), screen texture and cube environment — and has no
 * node slot, so this record holds the **colour** slot and the override
 * material, the two a nested capture neutralises. The texture and cube settings
 * belong to their own helpers and are captured with them.
 */
export function saveSceneState(scene: Scene, state?: SceneState): SceneState {
  const background = getSceneBackgroundColor(scene);
  const record: SceneState = state ?? {
    background: null,
    overrideMaterial: null,
  };
  record.background = background
    ? [background[0], background[1], background[2], background[3]]
    : null;
  record.overrideMaterial = scene.overrideMaterial;
  return record;
}

/** Saves the scene state into `state` and clears the colour and override material. */
export function resetSceneState(scene: Scene, state: SceneState): SceneState {
  const saved = saveSceneState(scene, state);
  setSceneBackgroundColor(scene, null);
  scene.overrideMaterial = null;
  return saved;
}

/** Puts back the colour background and override material {@link saveSceneState} recorded. */
export function restoreSceneState(scene: Scene, state: SceneState): void {
  const { background } = state;
  setSceneBackgroundColor(
    scene,
    background === null ? null : [background[0], background[1], background[2]],
  );
  scene.overrideMaterial = state.overrideMaterial;
}

/** The renderer and scene record together — one object, two sections. */
export interface RendererAndSceneState extends RendererState, SceneState {}

/** {@link saveRendererState} then {@link saveSceneState} into one record. */
export function saveRendererAndSceneState(
  renderer: RenderStateHost,
  scene: Scene,
  state?: RendererAndSceneState,
): RendererAndSceneState {
  const record: RendererAndSceneState = state ?? {
    background: null,
    overrideMaterial: null,
  };
  saveRendererState(renderer, record);
  saveSceneState(scene, record);
  return record;
}

/** {@link resetRendererState} then {@link resetSceneState} into one record. */
export function resetRendererAndSceneState(
  renderer: RenderStateHost,
  scene: Scene,
  state: RendererAndSceneState,
): RendererAndSceneState {
  const saved = saveRendererAndSceneState(renderer, scene, state);
  resetRendererState(renderer, saved);
  resetSceneState(scene, saved);
  return saved;
}

/** {@link restoreRendererState} then {@link restoreSceneState} from one record. */
export function restoreRendererAndSceneState(
  renderer: RenderStateHost,
  scene: Scene,
  state: RendererAndSceneState,
): void {
  restoreRendererState(renderer, state);
  restoreSceneState(scene, state);
}

/**
 * The nine functions above as one frozen namespace — r187's `RendererUtils`
 * binding, which is a module namespace rather than nine `three/tsl` names. The
 * package test asserts `Object.isFrozen` on both sides, so the ledger row is one
 * binding, not nine.
 */
export const rendererUtils: Readonly<{
  saveRendererState: typeof saveRendererState;
  resetRendererState: typeof resetRendererState;
  restoreRendererState: typeof restoreRendererState;
  saveSceneState: typeof saveSceneState;
  resetSceneState: typeof resetSceneState;
  restoreSceneState: typeof restoreSceneState;
  saveRendererAndSceneState: typeof saveRendererAndSceneState;
  resetRendererAndSceneState: typeof resetRendererAndSceneState;
  restoreRendererAndSceneState: typeof restoreRendererAndSceneState;
}> = Object.freeze({
  saveRendererState,
  resetRendererState,
  restoreRendererState,
  saveSceneState,
  resetSceneState,
  restoreSceneState,
  saveRendererAndSceneState,
  resetRendererAndSceneState,
  restoreRendererAndSceneState,
});
