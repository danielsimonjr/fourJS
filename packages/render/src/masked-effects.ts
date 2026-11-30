import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import {
  COPY_EFFECT,
  type GraphEffect,
  type ScreenEffect,
  type ScreenEffectRenderer,
} from "./effect-pass.js";
import { RenderTarget, type RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** Scope changes take effect at their position in the sequence. Mask texels select coverage via red >= 0.5. */
export type MaskedEffectStep =
  | ScreenEffect
  | {
      readonly kind: "mask";
      readonly coverage: Texture | RenderTargetTexture;
      readonly inverse?: boolean;
    }
  | { readonly kind: "clear-mask" };

let selection: ShaderGraph | undefined;
function maskEffect(
  filtered: RenderTarget,
  scope: Extract<MaskedEffectStep, { kind: "mask" }>,
): GraphEffect {
  if (!selection) {
    const b = new ShaderGraphBuilder("screen");
    const inside = b.constant(0.5).step(b.sampler("coverage").swizzle("x"));
    const weight = inside.mix(
      b.constant(1).subtract(inside),
      b.uniform("inverse", "float"),
    );
    b.output.color = b.sampler("source").mix(b.sampler("filtered"), weight);
    selection = b.graph();
  }
  return {
    kind: "graph",
    graph: selection,
    textures: { filtered: filtered.colorTexture, coverage: scope.coverage },
    uniforms: { inverse: Number(scope.inverse ?? false) },
  };
}

/** Executes scoped fullscreen effects while preserving the previous frame color outside each active mask. */
export class MaskedEffectSequence {
  #disposed = false;
  #scratch?: RenderTarget[];
  render(
    renderer: ScreenEffectRenderer,
    source: RenderTarget,
    steps: readonly MaskedEffectStep[],
    target: RenderTarget | null = null,
  ): void {
    if (
      this.#disposed ||
      source.disposed ||
      target?.disposed ||
      source === target
    )
      throw new Error(
        "Masked effects require a live pass and distinct live input and output targets.",
      );
    if (
      !this.#scratch ||
      this.#scratch[0].width !== source.width ||
      this.#scratch[0].height !== source.height ||
      this.#scratch[0].format !== source.format ||
      this.#scratch[0].colorSpace !== source.colorSpace
    ) {
      this.#release();
      this.#scratch = Array.from(
        { length: 3 },
        () =>
          new RenderTarget({
            width: source.width,
            height: source.height,
            format: source.format,
            colorSpace: source.colorSpace,
            depth: false,
          }),
      );
    }
    let read = source;
    let scope: Extract<MaskedEffectStep, { kind: "mask" }> | undefined;
    const [a, b, filtered] = this.#scratch;
    const draw = (
      from: RenderTarget,
      to: RenderTarget | null,
      effect: ScreenEffect,
    ) =>
      renderer.renderEffect({
        kind: "effect",
        source: from.colorTexture,
        target: to,
        effect,
      });
    for (const step of steps) {
      if (step.kind === "mask") {
        scope = step;
        continue;
      }
      if (step.kind === "clear-mask") {
        scope = undefined;
        continue;
      }
      const write = read === a ? b : a;
      if (scope) {
        draw(read, filtered, step);
        draw(read, write, maskEffect(filtered, scope));
      } else draw(read, write, step);
      read = write;
    }
    draw(read, target, COPY_EFFECT);
  }
  #release(): void {
    for (const buffer of this.#scratch ?? []) buffer.dispose();
    this.#scratch = undefined;
  }
  /** Releases scratch colors. The caller owns the source, coverage, and destination. */
  dispose(): void {
    this.#release();
    this.#disposed = true;
  }
}
