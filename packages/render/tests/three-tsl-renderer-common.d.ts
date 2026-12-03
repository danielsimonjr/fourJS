/**
 * Ambient declarations for the five `three/tsl` renderer-common exports this
 * packet compares against (#1398c).
 *
 * `three@0.187.0`'s `three/tsl` bundle really does export `BlendMode`,
 * `ChainMap`, `Color4`, `InspectorBase` and `RendererUtils` from
 * `src/renderers/common/` — `node -e "require('three/tsl').ChainMap"` prints a
 * class — but `@types/three@0.187.0` re-exports none of them from
 * `build/three.tsl.d.ts`, and `ChainMap` has no `.d.ts` at all because r187
 * marks the class `@private`. Declaring the shapes here keeps the package test
 * typechecked with no `any`, `@ts-ignore` or `@ts-expect-error`, and states
 * exactly which r187 signatures the test relies on.
 *
 * Every declaration below is transcribed from the r187 source named beside it.
 */

declare module "three/tsl" {
  import type {
    Blending,
    BlendingDstFactor,
    BlendingEquation,
    BlendingSrcFactor,
  } from "three";

  /**
   * `src/renderers/common/BlendMode.js`. The constructor takes the mode and
   * always writes the three factor defaults; `copy` and `clone` cover the rest.
   */
  export class BlendMode {
    constructor(blending?: Blending);
    blending: Blending;
    blendSrc: BlendingSrcFactor;
    blendDst: BlendingDstFactor;
    blendEquation: BlendingEquation;
    blendSrcAlpha: BlendingSrcFactor | null;
    blendDstAlpha: BlendingDstFactor | null;
    blendEquationAlpha: BlendingEquation | null;
    premultiplyAlpha: boolean;
    copy(source: BlendMode): this;
    clone(): BlendMode;
  }

  /** `src/renderers/common/ChainMap.js` — object paths, one `WeakMap` per length. */
  export class ChainMap {
    constructor();
    readonly weakMaps: Record<number, WeakMap<object, unknown>>;
    get(keys: readonly object[]): unknown;
    set(keys: readonly object[], value: unknown): this;
    delete(keys: readonly object[]): boolean;
  }

  /** `src/renderers/common/Color4.js` — `Color` plus a fourth component. */
  export class Color4 {
    constructor(r?: number | string, g?: number, b?: number, a?: number);
    r: number;
    g: number;
    b: number;
    a: number;
    readonly isColor: true;
    set(r: number | string, g?: number, b?: number, a?: number): this;
    copy(color: { r: number; g: number; b: number; a?: number }): this;
    clone(): Color4;
    getHex(): number;
    [Symbol.iterator](): Generator<number, void, undefined>;
  }

  /** `src/renderers/common/InspectorBase.js` — lifecycle plus empty hooks. */
  export class InspectorBase {
    constructor();
    readonly isInspector: true;
    currentFrame: unknown;
    isRunning: boolean;
    enabled: boolean;
    getRenderer(): unknown;
    setRenderer(renderer: unknown): this;
    begin(): void;
    finish(): void;
    inspect(): void;
    computeAsync(): void;
    beginCompute(): void;
    finishCompute(): void;
    beginRender(): void;
    finishRender(): void;
    copyTextureToTexture(): void;
    copyFramebufferToTexture(): void;
    dispose(): void;
    addEventListener(type: string, listener: (event: unknown) => void): void;
    removeEventListener(type: string, listener: (event: unknown) => void): void;
    dispatchEvent(event: { type: string }): void;
  }

  /**
   * `src/renderers/common/RendererUtils.js` — a frozen module namespace of nine
   * functions, not nine separate `three/tsl` bindings.
   */
  export const RendererUtils: Readonly<{
    saveRendererState(
      renderer: unknown,
      state?: object,
    ): Record<string, unknown>;
    resetRendererState(
      renderer: unknown,
      state: object,
    ): Record<string, unknown>;
    restoreRendererState(renderer: unknown, state: object): void;
    saveSceneState(scene: unknown, state?: object): Record<string, unknown>;
    resetSceneState(scene: unknown, state: object): Record<string, unknown>;
    restoreSceneState(scene: unknown, state: object): void;
    saveRendererAndSceneState(
      renderer: unknown,
      scene: unknown,
      state?: object,
    ): Record<string, unknown>;
    resetRendererAndSceneState(
      renderer: unknown,
      scene: unknown,
      state: object,
    ): Record<string, unknown>;
    restoreRendererAndSceneState(
      renderer: unknown,
      scene: unknown,
      state: object,
    ): void;
  }>;
}
