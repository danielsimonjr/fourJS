import type { Viewport } from "@fourjs/scene";
import type { RenderItem, StandardRenderItem } from "./render-list.js";
import { RenderTarget, type RenderTargetFormat } from "./render-target.js";

type OpticalMaterial = StandardRenderItem["material"];
function isTransmissive(item: RenderItem): item is StandardRenderItem {
  return (
    item.kind === "standard" &&
    !item.clip?.maskPass &&
    !item.material.unlit &&
    item.material.transmission > 0
  );
}
function releaseTargets(
  targets: Map<string, RenderTarget>,
  live?: Set<string>,
): void {
  for (const [id, target] of targets)
    if (!live?.has(id)) {
      target.dispose();
      targets.delete(id);
    }
}
function captureTarget(
  targets: Map<string, RenderTarget>,
  view: Viewport,
  format: RenderTargetFormat,
  stencil: boolean,
): RenderTarget {
  let target = targets.get(view.id);
  if (!target || target.format !== format || target.stencil !== stencil) {
    target?.dispose();
    target = new RenderTarget({
      width: view.width,
      height: view.height,
      format,
      stencil,
    });
    targets.set(view.id, target);
  } else if (target.width !== view.width || target.height !== view.height)
    target.resize(view.width, view.height);
  return target;
}
/** Per-camera opaque scene color and per-material optical fields for refraction and thin films. */
export class TransmissionCapture {
  #renderingItems: RenderItem[] | null = null;
  /** Items collected by the outer frame while a capture is rendered. */
  get renderingItems() {
    return this.#renderingItems;
  }
  #opticalPass = false;
  /** True while packing independently sampled transmission, volume thickness and film maps into one image. */
  get opticalPass() {
    return this.#opticalPass;
  }
  readonly #targets = new Map<string, RenderTarget>();
  readonly #fields = new Map<OpticalMaterial, Map<string, RenderTarget>>();
  /** Releases color and optical-field attachments. */
  dispose(): void {
    releaseTargets(this.#targets);
    for (const targets of this.#fields.values()) releaseTargets(targets);
    this.#fields.clear();
  }
  /** Returns a camera's opaque color image. */
  texture(view: Viewport) {
    return this.#targets.get(view.id)?.colorTexture ?? null;
  }
  /** Returns the projected optical RGBA image for this camera and material. */
  opticalTexture(view: Viewport, material: OpticalMaterial) {
    return this.#fields.get(material)?.get(view.id)?.colorTexture ?? null;
  }
  /** Packs material optical maps before capturing the opaque background. */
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
    const needsColor = items.some(isTransmissive);
    const captureFormat =
      format === undefined || format === "rgba8" ? "rgba8" : "rgba16float";
    const volumes = new Map<OpticalMaterial, RenderItem[]>();
    for (const item of items)
      if (
        item.kind === "standard" &&
        !item.clip?.maskPass &&
        !item.material.unlit &&
        ((item.material.transmission > 0 &&
          item.material.thickness > 0 &&
          item.material.thicknessMap) ||
          (item.material.iridescence > 0 &&
            (item.material.iridescenceMap ||
              item.material.iridescenceThicknessMap)))
      ) {
        const group = volumes.get(item.material);
        if (group) group.push(item);
        else volumes.set(item.material, [item]);
      }
    if (!needsColor) releaseTargets(this.#targets);
    // Reuse the original draw order so clip masks populate the field's stencil.
    for (const [material, group] of volumes)
      if (group.some((item) => item.clip))
        volumes.set(
          material,
          items.filter(
            (item) =>
              item.clip?.maskPass ||
              (item.kind === "standard" && item.material === material),
          ),
        );
    for (const [material, targets] of this.#fields)
      if (!volumes.has(material)) {
        releaseTargets(targets);
        this.#fields.delete(material);
      }
    if (!needsColor && volumes.size === 0) return false;
    const opaque = needsColor
      ? items.filter(
          (item) =>
            item.clip?.maskPass || (!item.transparent && !isTransmissive(item)),
        )
      : [];
    const live = new Set<string>();
    try {
      for (const view of views) {
        const w = Math.round(view.width * (view.normalized ? width : 1)),
          h = Math.round(view.height * (view.normalized ? height : 1));
        if (w <= 0 || h <= 0) continue;
        live.add(view.id);
        const captureView: Viewport = {
          ...view,
          x: 0,
          y: 0,
          width: w,
          height: h,
          normalized: false,
          clearColor: view.clearColor ?? [0, 0, 0, 0],
        };
        this.#opticalPass = true;
        for (const [material, group] of volumes) {
          let targets = this.#fields.get(material);
          if (!targets) {
            targets = new Map();
            this.#fields.set(material, targets);
          }
          this.#renderingItems = group;
          draw(
            group,
            { ...captureView, clearColor: [1, 1, 1, 1] },
            captureTarget(targets, captureView, captureFormat, stencil),
          );
        }
        if (needsColor) {
          this.#renderingItems = opaque;
          this.#opticalPass = false;
          draw(
            opaque,
            captureView,
            captureTarget(this.#targets, captureView, captureFormat, stencil),
          );
        }
      }
    } finally {
      this.#renderingItems = null;
      this.#opticalPass = false;
    }
    releaseTargets(this.#targets, live);
    for (const targets of this.#fields.values()) releaseTargets(targets, live);
    return live.size > 0;
  }
}
