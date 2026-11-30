import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { COPY_EFFECT, type ScreenEffectRenderer } from "./effect-pass.js";
import { RenderTarget, type RenderTargetOptions } from "./render-target.js";

let composite: ShaderGraph | undefined;
function afterimageGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const current = b.sampler("source"),
    history = b.sampler("history");
  // step(history, threshold) includes equality. Its complement is strictly greater.
  const keep = b.vec4(1, 1, 1, 1).subtract(history.step([0.1, 0.1, 0.1, 0.1]));
  b.output.color = current.max(
    history.multiply(keep).multiply(b.uniform("damp", "float")),
  );
  return b.graph();
}

/** Accumulates per-channel motion trails across frames, using two owned GPU history targets. */
export class AfterimagePass {
  #damp = 0.96;
  #previous?: RenderTarget;
  #next?: RenderTarget;
  #renderer?: ScreenEffectRenderer;
  #ready = false;
  #disposed = false;

  constructor(damp = 0.96) {
    this.damp = damp;
  }
  /** Per-frame retention in [0, 1]. History channels at or below 0.1 expire. */
  get damp(): number {
    return this.#damp;
  }
  set damp(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1)
      throw new RangeError("Afterimage damping must be between zero and one.");
    this.#damp = value;
  }
  /** Begin a new history on the next frame, reusing compatible targets. */
  reset(): void {
    this.#ready = false;
  }
  /** Composite a new frame and copy it into the destination, or the drawing buffer when omitted. */
  render(
    renderer: ScreenEffectRenderer,
    source: RenderTarget,
    target: RenderTarget | null = null,
  ): void {
    if (this.#disposed || source.disposed || target?.disposed)
      throw new Error(
        "Afterimage rendering requires live targets and a live pass.",
      );
    const prior = this.#previous;
    const format =
      source.format === "rgba32float" ? "rgba32float" : "rgba16float";
    if (
      !prior ||
      prior.width !== source.width ||
      prior.height !== source.height ||
      prior.colorSpace !== source.colorSpace ||
      prior.format !== format ||
      this.#renderer !== renderer
    ) {
      this.#release();
      const options: RenderTargetOptions = {
        width: source.width,
        height: source.height,
        format,
        colorSpace: source.colorSpace,
        depth: false,
      };
      this.#previous = new RenderTarget(options);
      this.#next = new RenderTarget(options);
      this.#renderer = renderer;
    }
    const read = this.#previous!,
      write = this.#next!;
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target: write,
      effect: {
        kind: "graph",
        graph: (composite ??= afterimageGraph()),
        uniforms: { damp: this.#ready ? this.#damp : 0 },
        textures: { history: (this.#ready ? read : source).colorTexture },
      },
    });
    renderer.renderEffect({
      kind: "effect",
      source: write.colorTexture,
      target,
      effect: COPY_EFFECT,
    });
    this.#previous = write;
    this.#next = read;
    this.#ready = true;
  }
  #release(): void {
    this.#previous?.dispose();
    this.#next?.dispose();
    this.#previous = undefined;
    this.#next = undefined;
    this.#renderer = undefined;
    this.reset();
  }
  /** Release both history surfaces and their backend resources. Safe to call more than once. */
  dispose(): void {
    this.#release();
    this.#disposed = true;
  }
}
