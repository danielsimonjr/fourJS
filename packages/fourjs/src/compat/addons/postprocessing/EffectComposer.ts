import {
  COPY_EFFECT,
  type RenderTarget,
  type RenderTargetTexture,
} from "@fourjs/render";
import { FrameTimer } from "../../../frame-timer.js";
import { HalfFloatType } from "../../constants.js";
import { checkRaster } from "../../image-utils.js";
import { Vector2 } from "../../math.js";
import { WebGLRenderTarget } from "../../render-target.js";
import {
  Pass,
  restoreAfter,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { compositeCoverageMask, ensureLinearTarget } from "./depth-helpers.js";

interface ActiveMaskPass extends Pass {
  readonly isMaskPass: true;
  readonly inverse: boolean;
  readonly coverageTexture: RenderTargetTexture | undefined;
}

interface Buffers {
  first: PassTarget;
  second: PassTarget;
  borrowed: boolean;
  width: number;
  height: number;
  ratio: number;
}

function dimensions(
  renderer: PassRenderer,
  width: number,
  height: number,
  ratio: number,
  half: boolean,
  samples: number,
) {
  if (
    !Number.isFinite(ratio) ||
    ratio <= 0 ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 0 ||
    height < 0
  )
    throw new RangeError("Invalid composer size or pixel ratio.");
  const w = Math.max(1, Math.floor(width * ratio)),
    h = Math.max(1, Math.floor(height * ratio));
  if (
    samples > (renderer.capabilities.maxSamples ?? 4) ||
    (samples !== 1 && samples !== 4)
  )
    throw new RangeError("Unsupported sample count for a composer surface.");
  if (half && !renderer.capabilities.floatRenderTargets)
    throw new Error(
      "The renderer does not support half-float composer surfaces.",
    );
  checkRaster(w, h, (half ? 8 : 4) * samples);
  const limit = renderer.capabilities.maxTextureSize;
  if (limit > 0 && (w > limit || h > limit))
    throw new RangeError(
      "Composer surface exceeds the renderer texture limit.",
    );
  return { w, h };
}
function buffers(renderer: PassRenderer, target?: PassTarget): Buffers {
  if (
    target &&
    (!(target instanceof WebGLRenderTarget) ||
      target.layers ||
      "isWebGLCubeRenderTarget" in target ||
      target.native.disposed ||
      target.depthTexture)
  )
    throw new TypeError(
      "Supply a live 2D WebGLRenderTarget without a sampled depth attachment.",
    );
  const half = target
    ? target.native.format === "rgba16float"
    : !!renderer.capabilities.floatRenderTargets;
  const size = renderer.getSize(new Vector2());
  const ratio = target ? 1 : renderer.getPixelRatio();
  const width = target?.width ?? size.x,
    height = target?.height ?? size.y;
  const { w, h } = dimensions(
    renderer,
    width,
    height,
    ratio,
    half,
    target?.native.samples ?? 1,
  );
  const create = () =>
    new WebGLRenderTarget(w, h, {
      type: half ? HalfFloatType : undefined,
      depthBuffer: target?.depthBuffer,
      stencilBuffer: target?.native.stencil,
      samples: target?.native.samples,
    });
  return {
    width,
    height,
    ratio,
    first: target ?? create(),
    second: create(),
    borrowed: !!target,
  };
}
function release(pair: Buffers, keep?: PassTarget) {
  if (!pair.borrowed && pair.first !== keep) pair.first.dispose();
  if (pair.second !== keep) pair.second.dispose();
}
/** Synchronous pass scheduling with two persistent, linear render targets. */
export class EffectComposer {
  readonly passes: Pass[] = [];
  renderToScreen = true;
  #pair: Buffers;
  #maskScratch?: RenderTarget;
  #running = false;
  #disposed = false;
  readonly #timer = new FrameTimer();
  readBuffer: PassTarget;
  writeBuffer: PassTarget;
  constructor(
    readonly renderer: PassRenderer,
    renderTarget?: PassTarget,
  ) {
    this.#pair = buffers(renderer, renderTarget);
    this.writeBuffer = this.renderTarget1;
    this.readBuffer = this.renderTarget2;
  }
  get renderTarget1() {
    return this.#pair.first;
  }
  get renderTarget2() {
    return this.#pair.second;
  }
  #idle() {
    if (this.#disposed) throw new Error("EffectComposer is disposed.");
    if (this.#running)
      throw new Error("Cannot modify or re-enter a running EffectComposer.");
  }
  swapBuffers() {
    this.#idle();
    this.#swapBuffers();
  }
  #swapBuffers() {
    const current = this.readBuffer;
    this.readBuffer = this.writeBuffer;
    this.writeBuffer = current;
  }
  addPass(pass: Pass) {
    this.insertPass(pass, this.passes.length);
  }
  insertPass(pass: Pass, index: number) {
    this.#idle();
    if (!Number.isInteger(index) || index < 0 || index > this.passes.length)
      throw new RangeError("Invalid pass index.");
    if (!(pass instanceof Pass) || pass.disposed)
      throw new TypeError("Expected a live Pass.");
    this.#running = true;
    try {
      pass.setSize(this.renderTarget1.width, this.renderTarget1.height);
    } finally {
      this.#running = false;
    }
    this.passes.splice(index, 0, pass);
  }
  removePass(pass: Pass) {
    this.#idle();
    const index = this.passes.indexOf(pass);
    if (index >= 0) this.passes.splice(index, 1);
  }
  isLastEnabledPass(index: number) {
    for (let i = index + 1; i < this.passes.length; i++)
      if (this.passes[i].enabled) return false;
    return true;
  }
  render(deltaTime?: number) {
    this.#idle();
    this.#timer.update();
    const delta = deltaTime ?? this.#timer.delta;
    if (!Number.isFinite(delta) || delta < 0)
      throw new RangeError("Invalid composer frame delta.");
    if (!this.#pair.width || !this.#pair.height) return;
    const { readBuffer, writeBuffer } = this;
    const active = this.passes.filter((p) => p.enabled);
    this.#running = true;
    try {
      restoreAfter(this.renderer, () => {
        let activeMask: ActiveMaskPass | null = null;
        for (const [index, pass] of active.entries()) {
          if (pass.disposed)
            throw new Error("Remove disposed passes before rendering.");
          const isMask = "isMaskPass" in pass && pass.isMaskPass === true;
          const isClearMask =
            "isClearMaskPass" in pass && pass.isClearMaskPass === true;
          const renderToScreen =
            this.renderToScreen && index === active.length - 1;
          if (isMask) {
            pass.renderToScreen = false;
            pass.render(
              this.renderer,
              this.writeBuffer,
              this.readBuffer,
              delta,
              false,
            );
            activeMask = pass as ActiveMaskPass;
            continue;
          }
          if (isClearMask) {
            pass.renderToScreen = false;
            pass.render(
              this.renderer,
              this.writeBuffer,
              this.readBuffer,
              delta,
              false,
            );
            activeMask = null;
            continue;
          }
          const coverage = activeMask?.coverageTexture;
          if (activeMask && coverage && pass.needsSwap) {
            pass.renderToScreen = false;
            pass.render(
              this.renderer,
              this.writeBuffer,
              this.readBuffer,
              delta,
              false,
            );
            if (renderToScreen) {
              compositeCoverageMask(
                this.renderer,
                this.readBuffer.native,
                this.writeBuffer.native,
                coverage,
                activeMask.inverse,
                null,
              );
            } else {
              this.#maskScratch = ensureLinearTarget(
                this.#maskScratch,
                this.writeBuffer.width,
                this.writeBuffer.height,
                { float: this.writeBuffer.native.format === "rgba16float" },
              );
              compositeCoverageMask(
                this.renderer,
                this.readBuffer.native,
                this.writeBuffer.native,
                coverage,
                activeMask.inverse,
                this.#maskScratch,
              );
              this.renderer.native.renderEffect({
                kind: "effect",
                source: this.#maskScratch.colorTexture,
                target: this.writeBuffer.native,
                effect: COPY_EFFECT,
              });
            }
            this.#swapBuffers();
            continue;
          }
          pass.renderToScreen = renderToScreen;
          pass.render(
            this.renderer,
            this.writeBuffer,
            this.readBuffer,
            delta,
            false,
          );
          if (pass.needsSwap) this.#swapBuffers();
        }
      });
    } catch (error) {
      this.readBuffer = readBuffer;
      this.writeBuffer = writeBuffer;
      throw error;
    } finally {
      this.#running = false;
    }
  }
  reset(renderTarget?: PassTarget) {
    this.#idle();
    const next = buffers(this.renderer, renderTarget);
    try {
      this.#sizePasses(next.first.width, next.first.height);
    } catch (error) {
      release(next);
      throw error;
    }
    // Reusing an active buffer never transfers ownership to the caller.
    if (
      next.first === this.renderTarget2 ||
      (!this.#pair.borrowed && next.first === this.renderTarget1)
    )
      next.borrowed = false;
    release(this.#pair, next.first);
    this.#pair = next;
    this.writeBuffer = next.first;
    this.readBuffer = next.second;
  }
  setPixelRatio(ratio: number) {
    this.#resize(this.#pair.width, this.#pair.height, ratio);
  }
  setSize(width: number, height: number) {
    this.#resize(width, height, this.#pair.ratio);
  }
  #resize(width: number, height: number, ratio: number) {
    this.#idle();
    if (
      this.renderTarget1.native.disposed ||
      this.renderTarget2.native.disposed
    )
      throw new Error("Cannot resize disposed composer buffers.");
    const { w, h } = dimensions(
      this.renderer,
      width,
      height,
      ratio,
      this.renderTarget1.native.format === "rgba16float",
      this.renderTarget1.native.samples,
    );
    this.#sizePasses(w, h, [this.renderTarget1, this.renderTarget2]);
    Object.assign(this.#pair, { width, height, ratio });
  }
  // Let passes reject dimensions before changing live attachments. A custom
  // setSize may update its own state before throwing, so include it in undo.
  #sizePasses(width: number, height: number, targets: PassTarget[] = []) {
    const { width: oldWidth, height: oldHeight } = this.renderTarget2;
    const undo: (() => void)[] = [];
    this.#running = true;
    try {
      for (const pass of this.passes) {
        undo.push(() => pass.setSize(oldWidth, oldHeight));
        pass.setSize(width, height);
      }
      for (const target of targets) {
        const { width: w, height: h } = target;
        if (w === width && h === height) continue;
        undo.push(() => target.setSize(w, h));
        target.setSize(width, height);
      }
    } catch (error) {
      for (const restore of undo.reverse()) {
        try {
          restore();
        } catch {
          // Restore remaining passes even if a callback refuses both sizes.
        }
      }
      throw error;
    } finally {
      this.#running = false;
    }
  }
  dispose() {
    if (this.#disposed) return;
    this.#idle();
    this.#disposed = true;
    this.#timer.dispose();
    this.#maskScratch?.dispose();
    this.#maskScratch = undefined;
    release(this.#pair);
    this.passes.length = 0;
  }
}
