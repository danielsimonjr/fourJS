import type { Viewport } from "@fourjs/scene";
import type { RenderItem } from "./render-list.js";
import { RenderTarget, type RenderTargetFormat } from "./render-target.js";

function isTransmissive(item: RenderItem): boolean {
  return (
    item.kind === "standard" &&
    !item.material.unlit &&
    item.material.transmission > 0
  );
}

/** Per-camera opaque color attachments used to shade transmissive surfaces. */
export class TransmissionCapture {
  #renderingItems: RenderItem[] | null = null;
  /** Opaque items already collected by the outer draw during a capture. */
  get renderingItems(): RenderItem[] | null {
    return this.#renderingItems;
  }
  readonly #targets = new Map<string, RenderTarget>();

  /** Releases captures when the renderer stops drawing glass or is disposed. */
  dispose(): void {
    for (const target of this.#targets.values()) target.dispose();
    this.#targets.clear();
  }

  /** Returns the camera's opaque color image for a transmissive draw. */
  texture(view: Viewport) {
    return this.#targets.get(view.id)?.colorTexture ?? null;
  }

  /** Draws each viewport's opaque geometry into an independently sized attachment. */
  prepare(
    items: RenderItem[],
    views: readonly Viewport[],
    width: number,
    height: number,
    format: RenderTargetFormat | undefined,
    stencil: boolean,
    draw: (items: RenderItem[], view: Viewport, target: RenderTarget) => void,
  ): boolean {
    if (this.#renderingItems !== null) return false;
    if (!items.some(isTransmissive)) {
      this.dispose();
      return false;
    }
    // Four-channel half floats can be filtered on both GPU backends.
    const captureFormat =
      format === undefined || format === "rgba8" ? "rgba8" : "rgba16float";
    const opaque = items.filter(
      (item) => !item.transparent && !isTransmissive(item),
    );
    const live = new Set<string>();
    for (const view of views) {
      const w = Math.round(view.width * (view.normalized ? width : 1));
      const h = Math.round(view.height * (view.normalized ? height : 1));
      if (w <= 0 || h <= 0) continue;
      live.add(view.id);
      let target = this.#targets.get(view.id);
      if (
        !target ||
        target.format !== captureFormat ||
        target.stencil !== stencil
      ) {
        target?.dispose();
        target = new RenderTarget({
          width: w,
          height: h,
          format: captureFormat,
          stencil,
        });
        this.#targets.set(view.id, target);
      } else if (target.width !== w || target.height !== h) target.resize(w, h);
      this.#renderingItems = opaque;
      try {
        draw(
          opaque,
          {
            ...view,
            x: 0,
            y: 0,
            width: w,
            height: h,
            normalized: false,
            clearColor: view.clearColor ?? [0, 0, 0, 0],
          },
          target,
        );
      } finally {
        this.#renderingItems = null;
      }
    }
    for (const [id, target] of this.#targets)
      if (!live.has(id)) {
        target.dispose();
        this.#targets.delete(id);
      }
    return live.size > 0;
  }
}
