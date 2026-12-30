import {
  createMtlLoader,
  DEFAULT_MAXIMUM_BYTES,
  type MtlLoaderOptions,
  type MtlMaterial,
  type MtlTexture,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { Color, type MeshBasicMaterialParameters } from "../../basic.js";
import { SRGBColorSpace, type Texture } from "../../texture.js";
import { Loader } from "../../file-loader.js";
import { LoaderUtils } from "../../loader-utils.js";
import { MeshStandardMaterial } from "../../standard.js";

/** Wavefront color and transparency conventions and optional texture lookup. */
export interface WavefrontMaterialOptions extends MtlLoaderOptions {
  side?: MeshBasicMaterialParameters["side"];
  /** Resolve diffuse maps from caller-owned resources. No companion requests are implicit. */
  resolveMap?: (
    url: string,
    reference: Readonly<MtlTexture>,
  ) => Texture | undefined;
}

function working(rgb: [number, number, number]) {
  return new Color().setRGB(...rgb, SRGBColorSpace);
}

/** A parsed library. The cache owns the materials it creates and borrows resolved textures. */
class MaterialCreator {
  readonly materials: Record<string, MeshStandardMaterial> = Object.create(
    null,
  ) as Record<string, MeshStandardMaterial>;
  readonly materialsInfo: Record<string, MtlMaterial>;
  readonly #indices = new Map<string, number>();
  constructor(
    readonly baseUrl: string,
    library: ReadonlyMap<string, MtlMaterial>,
    readonly options: WavefrontMaterialOptions,
  ) {
    if (library.size > 10000)
      throw new RangeError("MTL exceeds 10000 named materials.");
    this.materialsInfo = Object.fromEntries(library);
    for (const name of library.keys())
      this.#indices.set(name, this.#indices.size);
  }

  create(name: string) {
    if (this.materials[name]) return this.materials[name];
    const record = this.#indices.has(name)
      ? this.materialsInfo[name]
      : undefined;
    const opacity = Math.max(0, Math.min(1, record?.opacity ?? 1));
    const map = record?.maps.diffuse;
    const material = new MeshStandardMaterial({
      name,
      side: this.options.side,
      color: record?.diffuse ? working(record.diffuse) : 0xffffff,
      emissive: record?.emissive ? working(record.emissive) : 0,
      metalness: 0,
      roughness: Math.sqrt(2 / (2 + Math.max(0, record?.shininess ?? 0))),
      transparent: opacity < 1,
      opacity,
      map: map
        ? this.options.resolveMap?.(
            LoaderUtils.resolveURL(map.uri, this.baseUrl),
            map,
          )
        : undefined,
    });
    this.materials[name] = material;
    return material;
  }
  preload() {
    for (const name of this.#indices.keys()) this.create(name);
  }
  getIndex(name: string) {
    return this.#indices.get(name);
  }
  getAsArray() {
    return Array.from(this.#indices.keys(), (name) => this.create(name));
  }
  /** Release the material cache without touching borrowed images. */
  dispose() {
    for (const name of Object.keys(this.materials)) {
      this.materials[name].dispose();
      delete this.materials[name];
    }
  }
}

/** Read bounded MTL files into a reusable library of native standard materials. */
export class MTLLoader extends Loader<MaterialCreator> {
  materialOptions: WavefrontMaterialOptions = {};
  setMaterialOptions(options: WavefrontMaterialOptions) {
    this.materialOptions = { ...options };
    return this;
  }
  parse(text: string, path = "") {
    if (
      text.length > (this.materialOptions.maximumBytes ?? DEFAULT_MAXIMUM_BYTES)
    )
      throw new RangeError("MTL exceeds input limit.");
    const data = createMtlLoader(this.materialOptions).parse(
      new TextEncoder().encode(text).buffer,
    );
    return new MaterialCreator(this.resourcePath || path, data, {
      ...this.materialOptions,
    });
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
    sourcePath: string,
  ) {
    const settings = { ...this.materialOptions };
    const path = this.resourcePath || LoaderUtils.extractUrlBase(sourcePath);
    const data = await assets.load(url, createMtlLoader(settings), options);
    return new MaterialCreator(path, data, settings);
  }
}
