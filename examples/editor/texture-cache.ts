import { Texture } from "fourJS/render";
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

/** Own a texture once for all uses, releasing it when its last item is removed. */
export function textureCache(refresh: () => void) {
  const entries = new Map<
    string,
    { map: Texture | null; pending: Promise<void> }
  >();
  function sync(sources: (string | undefined)[]) {
    const active = new Set(sources);
    for (const [source, entry] of entries) {
      if (active.has(source)) continue;
      entry.map?.dispose();
      entries.delete(source);
    }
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
    get: (source?: string) =>
      source ? (entries.get(source)?.map ?? null) : null,
    ready: () =>
      Promise.all(Array.from(entries.values(), (entry) => entry.pending)),
  };
}
