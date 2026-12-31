import { Texture } from "fourJS/render";
import type { MapSampling } from "./texture-uv.js";
import { decodeHDR, isHDR } from "./panorama.js";

/** Decode local project images to bottom-up RGBA for fourJS and GLB export. */
async function decode(source: string) {
  if (isHDR(source)) return decodeHDR(source);
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    2048 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const width = (canvas.width = Math.max(
    1,
    Math.round(image.naturalWidth * scale),
  ));
  const height = (canvas.height = Math.max(
    1,
    Math.round(image.naturalHeight * scale),
  ));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cannot decode image texture.");
  ctx.translate(0, height);
  ctx.scale(1, -1);
  ctx.drawImage(image, 0, 0, width, height);
  const data = new Uint8Array(ctx.getImageData(0, 0, width, height).data);
  return new Texture({ width, height, data, filter: "linear" });
}

/** Decode once per local image. Samplers share CPU pixels and follow material lifetimes. */
export function textureCache(refresh: () => void) {
  const entries = new Map<
    string,
    { map: Texture | null; pending: Promise<void> }
  >();
  const variants = new Map<Texture, Map<string, Texture>>();
  const activeSamplers = new Set<Texture>();
  function get(source?: string, binding?: MapSampling) {
    const base = source ? entries.get(source)?.map : null;
    if (!base) return null;
    if (!binding) return base;
    const {
      wrapS = "clamp-to-edge",
      wrapT = "clamp-to-edge",
      filter = "linear",
      minFilter = filter,
    } = binding;
    if (
      wrapS === base.wrapS &&
      wrapT === base.wrapT &&
      filter === base.filter &&
      minFilter === base.minFilter
    )
      return base;
    const key = [wrapS, wrapT, filter, minFilter].join("/");
    let set = variants.get(base);
    if (!set) {
      set = new Map<string, Texture>();
      variants.set(base, set);
    }
    let variant = set.get(key);
    if (!variant) {
      variant = new Texture({
        ...base.source,
        wrapS,
        wrapT,
        filter,
        minFilter,
        mipmaps: minFilter.includes("mipmap"),
      });
      set.set(key, variant);
    }
    activeSamplers.add(variant);
    return variant;
  }
  function prune() {
    for (const [base, set] of variants) {
      for (const [key, variant] of set)
        if (base.disposed || !activeSamplers.has(variant)) {
          variant.dispose();
          set.delete(key);
        }
      if (!set.size) variants.delete(base);
    }
    activeSamplers.clear();
  }
  function sync(sources: (string | undefined)[]) {
    const active = new Set(sources);
    for (const [source, entry] of entries) {
      if (active.has(source)) continue;
      entry.map?.dispose();
      entries.delete(source);
    }
    if (!sources.length) prune();
    for (const source of active) {
      if (
        !source ||
        entries.has(source) ||
        (!isHDR(source) &&
          !/^data:image\/(png|jpeg|webp|gif|avif);base64,/i.test(source))
      )
        continue;
      const entry = { map: null as Texture | null, pending: Promise.resolve() };
      entries.set(source, entry);
      entry.pending = decode(source).then(
        (texture) => {
          if (entries.get(source) !== entry) {
            texture.dispose();
            return;
          }
          entry.map = texture;
          refresh();
        },
        () => {
          console.warn("A scene texture could not be decoded.");
        },
      );
    }
  }
  return {
    sync,
    get,
    prune,
    ready: () =>
      Promise.all(Array.from(entries.values(), (entry) => entry.pending)),
  };
}
