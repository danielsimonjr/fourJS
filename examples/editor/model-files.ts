import type { DecodedTexels } from "fourJS/assets";
import { probeMaterialImage, tgaBitmap } from "./model-images.js";
import type { ModelSnapshot } from "./model-snapshot.js";

const local = "https://fourjs.invalid/";
const limit = 64 * 1024 * 1024;

function imageUrl(type: string, data: ArrayBuffer) {
  if (data.byteLength > 3 * 1024 * 1024 - 64)
    throw new Error(
      "A material image exceeds the 4 MiB encoded texture limit.",
    );
  const bytes = new Uint8Array(data);
  let text = "";
  for (let start = 0; start < bytes.length; start += 8192)
    text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return "data:" + type + ";base64," + btoa(text);
}

/** File selection scoped to one import. Only user-supplied bytes enter native loaders. */
export class ModelFiles {
  readonly #entries = new Map<string, File>();
  readonly #snapshot: ModelSnapshot;
  #pixels = 0;
  #reads = 0;

  constructor(files: File[], snapshot: ModelSnapshot) {
    if (
      !files.length ||
      files.length > 256 ||
      files.reduce((sum, f) => sum + f.size, 0) > limit
    )
      throw new Error("Select up to 256 files totalling at most 64 MiB.");
    this.#snapshot = snapshot;
    for (const file of files) {
      const key = file.name.toLowerCase();
      if (this.#entries.has(key))
        throw new Error("Choose files with distinct names.");
      this.#entries.set(key, file);
    }
  }

  /** Give the parser a base for relative references without making network requests. */
  url(file: File) {
    return local + encodeURIComponent(file.name);
  }

  /** Match a dropped companion by basename, rejecting external locations. */
  find(reference: string) {
    const path = reference.replaceAll("\\", "/");
    if (!path.startsWith(local) && /^([a-z][\w+.-]*:|\/)/i.test(path))
      throw new Error("External model resources are disabled.");
    const target = new URL(path, local);
    if (target.origin !== local.slice(0, -1))
      throw new Error("Only local model files can be opened.");
    return this.#entries.get(
      decodeURIComponent(target.pathname.split("/").at(-1) ?? "").toLowerCase(),
    );
  }

  /** Read a required companion or report exactly which local file is missing. */
  readonly read = async (reference: string) => {
    const file = this.find(reference);
    if (!file)
      throw new Error(
        "Select the missing companion file: " + reference.slice(0, 120),
      );
    this.#reads += file.size;
    if (this.#reads > limit * 2)
      throw new Error("Too many repeated model references.");
    return new Uint8Array(await file.arrayBuffer());
  };

  /** Charge both browser-decoded and transcoded material images to one batch budget. */
  readonly reservePixels = (width: number, height: number) => {
    if (width < 1 || height < 1 || width > 4096 || height > 4096)
      throw new Error("Model texture dimensions exceed the editor limit.");
    this.#pixels += width * height;
    if (this.#pixels > 16_777_216)
      throw new Error("Model texture dimensions exceed the editor limit.");
  };

  /** Check image dimensions before decoding and preserve the encoded bytes for project saves. */
  readonly decode = async (data: ArrayBuffer): Promise<DecodedTexels> => {
    const info = probeMaterialImage(data);
    if (!info)
      throw new Error(
        "Use a local PNG, JPEG, WebP, TGA, GIF or BMP material image.",
      );
    const { width, height, type } = info;
    const convert = ["image/x-tga", "image/gif", "image/bmp"].includes(type);
    if (!convert && data.byteLength > 3 * 1024 * 1024 - 64)
      throw new Error(
        "A material image exceeds the 4 MiB encoded texture limit.",
      );
    this.reservePixels(width, height);
    const image =
      type === "image/x-tga"
        ? await tgaBitmap(data)
        : await createImageBitmap(new Blob([data], { type }));
    try {
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Unable to decode local material images.");
      ctx.drawImage(image, 0, 0);
      const rgba = ctx.getImageData(0, 0, image.width, image.height);
      const pixels = new Uint8Array(rgba.data.buffer);
      // A GIF contributes its first frame. Convert formats outside the project's image allowlist.
      const url = convert
        ? imageUrl(
            "image/png",
            await (
              await canvas.convertToBlob({ type: "image/png" })
            ).arrayBuffer(),
          )
        : imageUrl(type, data);
      this.#snapshot.textures.set(pixels, url);
      return { width: image.width, height: image.height, data: pixels };
    } finally {
      image.close();
    }
  };

  /** Find the validated encoded image for a previously decoded host bitmap. */
  readonly original = (image: DecodedTexels) =>
    this.#snapshot.textures.get(image.data);

  /** Decode embedded image data or a reference to an accompanying local image. */
  async image(reference: string) {
    if (!reference.startsWith("data:"))
      return this.decode((await this.read(reference)).buffer);
    if (
      reference.length > 4 * 1024 * 1024 ||
      !/^data:image\/(png|jpeg|webp|gif|bmp|x-tga|tga);base64,/i.test(reference)
    )
      throw new Error("Unsupported embedded material image.");
    const bytes = atob(reference.slice(reference.indexOf(",") + 1));
    return this.decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)).buffer);
  }
}
