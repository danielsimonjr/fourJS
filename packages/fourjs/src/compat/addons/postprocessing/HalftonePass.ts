import {
  createRgbHalftonePasses,
  type HalftoneBlendMode,
  type HalftoneShape,
  type RenderTarget,
} from "@fourjs/render";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { ensureScratchPair, submitPasses } from "./depth-helpers.js";

/** Parameters accepted by `HalftonePass`, matching Three.js r187 `HalftoneShader` uniforms. */
export interface HalftonePassParams {
  shape?: number;
  radius?: number;
  rotateR?: number;
  rotateG?: number;
  rotateB?: number;
  scatter?: number;
  blending?: number;
  blendingMode?: number;
  greyscale?: boolean;
  disable?: boolean;
}

const SHAPES: Record<number, HalftoneShape> = {
  1: "dot",
  2: "ellipse",
  3: "line",
  4: "square",
  5: "diamond",
};

const BLEND_MODES: Record<number, HalftoneBlendMode> = {
  1: "linear",
  2: "multiply",
  3: "add",
  4: "lighter",
  5: "darker",
};

/** RGB halftone screening pass backed by native `@fourjs/render` `createRgbHalftonePasses`. */
export class HalftonePass extends Pass {
  readonly uniforms: {
    tDiffuse: { value: PassTarget["texture"] | null };
    shape: { value: number };
    radius: { value: number };
    rotateR: { value: number };
    rotateG: { value: number };
    rotateB: { value: number };
    scatter: { value: number };
    width: { value: number };
    height: { value: number };
    blending: { value: number };
    blendingMode: { value: number };
    greyscale: { value: boolean };
    disable: { value: boolean };
  };
  #scratch?: [RenderTarget, RenderTarget];

  constructor(width = 1, height = 1, params: HalftonePassParams = {}) {
    super();
    this.uniforms = {
      tDiffuse: { value: null },
      shape: { value: params.shape ?? 1 },
      radius: { value: params.radius ?? 4 },
      rotateR: { value: params.rotateR ?? (Math.PI / 12) * 1 },
      rotateG: { value: params.rotateG ?? (Math.PI / 12) * 2 },
      rotateB: { value: params.rotateB ?? (Math.PI / 12) * 3 },
      scatter: { value: params.scatter ?? 0 },
      width: { value: width },
      height: { value: height },
      blending: { value: params.blending ?? 1 },
      blendingMode: { value: params.blendingMode ?? 1 },
      greyscale: { value: params.greyscale ?? false },
      disable: { value: params.disable ?? false },
    };
  }

  override setSize(width: number, height: number): void {
    this.assertLive();
    this.uniforms.width.value = width;
    this.uniforms.height.value = height;
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    checkBuffers(renderer, readBuffer, target);
    const u = this.uniforms;
    const shape = SHAPES[u.shape.value] ?? "dot";
    const blendMode = BLEND_MODES[u.blendingMode.value] ?? "linear";
    this.#scratch = ensureScratchPair(
      this.#scratch,
      readBuffer.width,
      readBuffer.height,
      false,
    );
    submitPasses(
      renderer,
      createRgbHalftonePasses({
        source: readBuffer.native,
        scratch: this.#scratch,
        target: target?.native ?? null,
        shape,
        radius: u.radius.value,
        rotations: [u.rotateR.value, u.rotateG.value, u.rotateB.value],
        scatter: u.scatter.value,
        blendMode,
        blending: u.blending.value,
        greyscale: u.greyscale.value,
        disabled: u.disable.value,
      }),
    );
    u.tDiffuse.value = readBuffer.texture;
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#scratch?.[0].dispose();
    this.#scratch?.[1].dispose();
    this.#scratch = undefined;
    this.uniforms.tDiffuse.value = null;
    super.dispose();
  }
}
