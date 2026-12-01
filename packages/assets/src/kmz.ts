import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import type { ColladaScene } from "./collada-visual.js";
import { parsePackagedCollada } from "./collada-mesh.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  ModelBudget,
  decodeModelXml,
  modelError,
  packageReader,
  partPath,
  visitModelXml,
} from "./model-package.js";

/** The selected COLLADA scene and lazily readable package resources, relative to that model. */
export interface KmzAsset {
  modelPath: string;
  scene: ColladaScene;
  readResource(uri: string): Promise<Uint8Array>;
}
function reject(message: string): never {
  return modelError("kmz", message);
}
function path(uri: string, base: string) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    reject("Invalid KMZ URI encoding.");
  }
  return partPath(decoded, base, reject);
}
function manifest(xml: string, manifestPath: string) {
  const tags: string[] = [],
    aliases = new Map<string, string>();
  let model = false,
    found = false,
    href = "",
    src = "",
    dst = "";
  visitModelXml(
    xml,
    reject,
    (tag) => {
      if (!tags.length && tag.name !== "kml") reject("Expected KML manifest.");
      tags.push(tag.name);
      if (!found && tag.name === "Model" && tags.includes("Placemark"))
        model = true;
      if (model && tag.name === "Alias") {
        src = "";
        dst = "";
      }
    },
    (tag) => {
      if (model && tag.name === "Alias") {
        if (!src.trim() || !dst.trim()) reject("Invalid KMZ resource alias.");
        aliases.set(src.trim(), dst.trim());
      }
      if (model && tag.name === "Model") {
        model = false;
        found = true;
      }
      tags.pop();
    },
    (tag, value) => {
      if (!model) return;
      if (tag.name === "href" && tags.slice(-3).join("/") === "Model/Link/href")
        href += value;
      if (tag.parent === "Alias" && tag.name === "sourceHref") src += value;
      if (tag.parent === "Alias" && tag.name === "targetHref") dst += value;
    },
  );
  if (!href.trim()) reject("Missing KMZ model link.");
  return { file: path(href.trim(), manifestPath), aliases };
}
/** Loads the KML placemark’s COLLADA scene or the first DAE when the archive has no manifest. */
export function createKmzLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<KmzAsset> & {
  /** Decodes an in-memory archive and retains its own bytes for later resource reads. */
  parse(buffer: ArrayBuffer): Promise<KmzAsset>;
} {
  const { decode, maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "KMZ",
  );
  async function read(buffer: ArrayBuffer): Promise<KmzAsset> {
    if (!decode) reject("KMZ exceeds input limit or lacks a text decoder.");
    const budget = new ModelBudget(maximumDecodedBytes, "kmz"),
      archive = packageReader(new Uint8Array(buffer), decode, budget);
    let modelPath = archive.names.find((p) => p.toLowerCase().endsWith(".dae")),
      aliases = new Map<string, string>();
    const manifestPath = archive.names.includes("doc.kml")
      ? "doc.kml"
      : archive.names.find((name) => name.toLowerCase().endsWith(".kml"));
    if (manifestPath) {
      const data = await archive.read(manifestPath);
      const xml = decodeModelXml(data.slice().buffer, decode, budget);
      const kml = manifest(xml, manifestPath);
      modelPath = kml.file;
      aliases = kml.aliases;
    }
    if (!modelPath) reject("Missing KMZ COLLADA model.");
    const file = modelPath,
      bytes = await archive.read(file);
    const scene = parsePackagedCollada(
      decodeModelXml(bytes.slice().buffer, decode, budget),
      budget,
    );
    const cache = new Map<string, Promise<Uint8Array>>();
    return {
      modelPath: file,
      scene,
      readResource(uri) {
        const alias = aliases.get(uri),
          name =
            alias && manifestPath ? path(alias, manifestPath) : path(uri, file);
        let read = cache.get(name);
        if (!read) {
          read = archive.read(name);
          cache.set(name, read);
        }
        return read;
      },
    };
  }
  return {
    name: "kmz",
    async parse(buffer) {
      if (buffer.byteLength > maximumBytes) reject("KMZ exceeds input limit.");
      return read(buffer.slice(0));
    },
    async load(response) {
      const bytes = await readBoundedBytes(response, maximumBytes, () =>
        reject("KMZ exceeds input limit."),
      );
      return read(bytes);
    },
  };
}
