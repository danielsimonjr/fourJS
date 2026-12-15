import { resolveViewRect } from "./viewport-pixels.js";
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
function addFieldItem(
  groups: Map<OpticalMaterial, RenderItem[]>,
  item: StandardRenderItem,
): void {
  const group = groups.get(item.material);
  if (group) group.push(item);
  else groups.set(item.material, [item]);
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
  readonly #rect = { x: 0, y: 0, width: 0, height: 0 };
  #renderingItems: RenderItem[] | null = null;
  /** Items collected by the outer frame while a capture is rendered. */
  get renderingItems() {
    return this.#renderingItems;
  }
  #diffusePass: "color" | "auxiliary" | "irradiance" | null = null;
  /** Current projected diffuse color/strength or occlusion/thickness pass. */
  get diffusePass() {
    return this.#diffusePass;
  }
  #directionPass = false;
  /** True while packing the RG direction, blue anisotropy and alpha sheen roughness. */
  get directionPass() {
    return this.#directionPass;
  }
  #opticalPass = false;
  /** True while packing independently sampled transmission, volume thickness and film maps into one image. */
  get opticalPass() {
    return this.#opticalPass;
  }
  readonly #targets = new Map<string, RenderTarget>();
  readonly #fields = new Map<OpticalMaterial, Map<string, RenderTarget>>();
  readonly #diffuse = new Map<OpticalMaterial, Map<string, RenderTarget>>();
  readonly #directions = new Map<OpticalMaterial, Map<string, RenderTarget>>();
  /** Releases color and optical-field attachments. */
  dispose(): void {
    releaseTargets(this.#targets);
    for (const cache of [this.#fields, this.#directions, this.#diffuse]) {
      for (const targets of cache.values()) releaseTargets(targets);
      cache.clear();
    }
  }
  /** Returns a camera's opaque color image. */
  texture(view: Viewport) {
    return this.#targets.get(view.id)?.colorTexture ?? null;
  }
  /** Returns the projected optical RGBA image for this camera and material. */
  opticalTexture(view: Viewport, material: OpticalMaterial) {
    return this.#fields.get(material)?.get(view.id)?.colorTexture ?? null;
  }
  /** Projected color/strength atlas. An optional second panel holds ambient occlusion and thickness. */
  diffuseTexture(view: Viewport, material: OpticalMaterial) {
    return this.#diffuse.get(material)?.get(view.id)?.colorTexture ?? null;
  }
  /** Projected tangent-space anisotropy and sheen roughness for a mapped material. */
  directionTexture(view: Viewport, material: OpticalMaterial) {
    return this.#directions.get(material)?.get(view.id)?.colorTexture ?? null;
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
    maxTextureSize = Infinity,
  ): boolean {
    if (this.#renderingItems !== null) return false;
    const needsColor = items.some(isTransmissive);
    const captureFormat =
      format === undefined || format === "rgba8" ? "rgba8" : "rgba16float";
    const volumes = new Map<OpticalMaterial, RenderItem[]>();
    const diffuse = new Map<OpticalMaterial, RenderItem[]>();
    const directions = new Map<OpticalMaterial, RenderItem[]>();
    for (const item of items) {
      if (
        item.kind !== "standard" ||
        item.clip?.maskPass ||
        item.material.unlit
      )
        continue;
      const material = item.material;
      if (
        (material.transmission > 0 &&
          material.thickness > 0 &&
          material.thicknessMap) ||
        (material.iridescence > 0 &&
          (material.iridescenceMap || material.iridescenceThicknessMap))
      )
        addFieldItem(volumes, item);
      if (
        (material.lightMap && material.occlusionMap) ||
        (material.diffuseRoughness > 0 && material.diffuseRoughnessMap) ||
        (material.diffuseTransmission > 0 &&
          (material.diffuseTransmissionMap ||
            material.diffuseTransmissionColorMap ||
            (material.thickness > 0 && material.thicknessMap)))
      )
        addFieldItem(diffuse, item);
      if (material.anisotropy > 0 && material.anisotropyMap)
        addFieldItem(directions, item);
    }
    if (!needsColor) releaseTargets(this.#targets);
    const passes = [
      [volumes, this.#fields],
      [directions, this.#directions],
      [diffuse, this.#diffuse],
    ] as const;
    for (const [groups, cache] of passes) {
      for (const [material, group] of groups)
        if (group.some((item) => item.clip))
          groups.set(
            material,
            items.filter(
              (item) =>
                item.clip?.maskPass ||
                (item.kind === "standard" && item.material === material),
            ),
          );
      for (const [material, targets] of cache)
        if (!groups.has(material)) {
          releaseTargets(targets);
          cache.delete(material);
        }
    }
    if (!needsColor && !volumes.size && !directions.size && !diffuse.size)
      return false;
    const opaque = needsColor
      ? items.filter(
          (item) =>
            item.clip?.maskPass || (!item.transparent && !isTransmissive(item)),
        )
      : [];
    const live = new Set<string>();
    try {
      for (const view of views) {
        const { width: w, height: h } = resolveViewRect(
          view,
          width,
          height,
          this.#rect,
        );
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
        for (const [groups, cache] of passes)
          for (const [material, group] of groups) {
            this.#directionPass = cache === this.#directions;
            let targets = cache.get(material);
            if (!targets) {
              targets = new Map();
              cache.set(material, targets);
            }
            this.#renderingItems = group;
            const diffuse = cache === this.#diffuse;
            const paired =
              diffuse &&
              !!(
                material.diffuseRoughnessMap ||
                material.occlusionMap ||
                (material.thickness > 0 && material.thicknessMap)
              );
            const baked = diffuse && !!material.lightMap;
            const panels = 1 + Number(paired) + Number(baked);
            const width = Math.min(
              w,
              Math.floor((maxTextureSize || Infinity) / panels),
            );
            const tile: Viewport = {
              ...captureView,
              width,
              clearColor: [1, 1, 1, 1],
            };
            const target = captureTarget(
              targets,
              { ...tile, width: width * panels },
              captureFormat,
              stencil,
            );
            this.#diffusePass = diffuse ? "color" : null;
            draw(group, tile, target);
            if (paired) {
              this.#diffusePass = "auxiliary";
              draw(group, { ...tile, x: width }, target);
            }
            if (baked) {
              this.#diffusePass = "irradiance";
              draw(
                group,
                { ...tile, x: (panels - 1) * width, clearColor: [0, 0, 0, 0] },
                target,
              );
            }
          }
        this.#directionPass = false;
        this.#diffusePass = null;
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
      this.#diffusePass = null;
      this.#directionPass = false;
      this.#renderingItems = null;
      this.#opticalPass = false;
    }
    releaseTargets(this.#targets, live);
    for (const [, cache] of passes)
      for (const targets of cache.values()) releaseTargets(targets, live);
    return live.size > 0;
  }
}
