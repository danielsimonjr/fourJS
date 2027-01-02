import type { DecodedTexels } from "fourJS/assets";
import { probeMaterialImage, tgaBitmap } from "./model-images.js";
import { inCollection, modelPath } from "./model-folders.js";
import type { ModelSnapshot } from "./model-snapshot.js";

const local = "https://fourjs.invalid/";
const limit = 64 * 1024 * 1024;

const key = (path: string) => path.toLowerCase().normalize("NFC");

// URL conversion must not turn malformed input into another file's replacement character.
function validUnicode(path: string) {
  if (/[\ud800-\udfff]/u.test(path))
    throw new Error("Invalid Unicode in a model path.");
}

/** A loose file name is not a path: ":" and "\\" are legal in it. */
function validatePath(path: string, loose = false) {
  if (
    path.length > 4096 ||
    path.split("/").some((part) => !part || part === "." || part === "..") ||
    (!loose && /[\\:]/.test(path)) ||
    Array.from(path).some((c) => c.charCodeAt(0) < 32)
  )
    throw new Error("Expected a relative model file path.");
  validUnicode(path);
  if (new TextEncoder().encode(path).length > 4096)
    throw new Error("A model path exceeds 4096 UTF-8 bytes.");
}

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
  readonly #root: URL;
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
    // A retained prefix catches references that leave the supplied collection after URL resolution.
    this.#root = new URL(files.some(inCollection) ? "selection/" : "", local);
    for (const file of files) {
      const path = modelPath(file);
      validatePath(path, !inCollection(file));
      const id = key(path);
      if (this.#entries.has(id))
        throw new Error("Choose files with distinct relative paths.");
      this.#entries.set(id, file);
    }
  }

  /** Give the parser a base for relative references without making network requests. */
  url(file: File) {
    return (
      this.#root.href +
      modelPath(file).split("/").map(encodeURIComponent).join("/")
    );
  }

  /** For OBJ files with no library declaration, consider only adjacent material libraries. */
  adjacent(file: File, other: File) {
    const dir = (f: File) => {
      const path = modelPath(f);
      return key(path.slice(0, path.lastIndexOf("/") + 1));
    };
    return dir(file) === dir(other);
  }

  /** Resolve a companion relative to its referencing file. Loose selections lack directories. */
  find(reference: string, source?: File | string) {
    validUnicode(reference);
    const path = reference.replaceAll("\\", "/");
    if (
      (source || !path.startsWith(this.#root.href)) &&
      /^([a-z][\w+.-]*:|\/)/i.test(path.trimStart())
    )
      throw new Error("External model resources are disabled.");
    const base =
      typeof source === "string"
        ? source
        : source
          ? this.url(source)
          : this.#root;
    // A file name can hold characters that URL syntax reads as its own: try
    // the name as written first, then the reference as a URL.
    const name = path.replace(/%(?![\da-f]{2})|[#?]/gi, encodeURIComponent);
    const found = this.#lookup(name, base);
    return found || name === path ? found : this.#lookup(path, base);
  }

  #lookup(path: string, base: URL | string) {
    const target = new URL(path, base);
    if (
      !target.href.startsWith(this.#root.href) ||
      /%2f|%5c/i.test(target.pathname)
    )
      throw new Error(
        "Only relative paths within the selected files can be opened.",
      );
    const relative = target.pathname.slice(this.#root.pathname.length);
    const decoded = decodeURIComponent(relative);
    validatePath(decoded);
    return this.#entries.get(
      key(
        this.#root.href === local
          ? decoded.slice(decoded.lastIndexOf("/") + 1)
          : decoded,
      ),
    );
  }

  /** Resolve a required companion or report exactly which local file is missing. */
  require(reference: string, source?: File | string) {
    const file = this.find(reference, source);
    if (!file)
      throw new Error(
        "Select the missing companion file: " + reference.slice(0, 120),
      );
    return file;
  }

  /** Read a companion with the same lookup policy for each native loader. */
  readonly read = (reference: string, source?: File | string) =>
    this.bytes(this.require(reference, source));

  /** Charge repeated references, including material libraries shared by many models. */
  async bytes(file: File) {
    this.#reads += file.size;
    if (this.#reads > limit * 2)
      throw new Error("Too many repeated model references.");
    return new Uint8Array(await file.arrayBuffer());
  }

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
  async image(reference: string, source?: File) {
    if (!reference.startsWith("data:"))
      return this.decode((await this.read(reference, source)).buffer);
    if (
      reference.length > 4 * 1024 * 1024 ||
      !/^data:image\/(png|jpeg|webp|gif|bmp|x-tga|tga);base64,/i.test(reference)
    )
      throw new Error("Unsupported embedded material image.");
    const bytes = atob(reference.slice(reference.indexOf(",") + 1));
    return this.decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)).buffer);
  }
}
