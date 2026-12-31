import {
  createMaterialXLoader,
  textLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { StandardMaterial } from "@fourjs/materials";
import { instantiateMaterialXSurface } from "../../../materialx.js";
import { Color } from "../../basic.js";
import { Loader } from "../../file-loader.js";
import { MeshPhysicalMaterial } from "../../standard.js";

/** Result returned by {@link MaterialXLoader}. */
export interface MaterialXLoaderResult {
  readonly materials: Record<string, MeshPhysicalMaterial>;
}

function toCompatPhysicalMaterial(
  name: string,
  native: StandardMaterial,
): MeshPhysicalMaterial {
  const [r, g, b, a] = native.baseColor;
  const mat = new MeshPhysicalMaterial({
    color: new Color(r, g, b),
    opacity: a * native.opacity,
    transparent: native.transparent || a * native.opacity < 1,
    roughness: native.roughness,
    metalness: native.metalness,
    emissive: native.emissive
      ? new Color(native.emissive[0], native.emissive[1], native.emissive[2])
      : new Color(0),
    ior: native.ior,
    specularIntensity: native.specularIntensity,
    specularColor: native.specularColor
      ? new Color(
          native.specularColor[0],
          native.specularColor[1],
          native.specularColor[2],
        )
      : new Color(1, 1, 1),
    clearcoat: native.clearcoat,
    clearcoatRoughness: native.clearcoatRoughness,
    sheenColor: native.sheenColor
      ? new Color(
          native.sheenColor[0],
          native.sheenColor[1],
          native.sheenColor[2],
        )
      : new Color(0),
    sheenRoughness: native.sheenRoughness,
    transmission: native.transmission,
    thickness: native.thickness,
    attenuationColor: native.attenuationColor
      ? new Color(
          native.attenuationColor[0],
          native.attenuationColor[1],
          native.attenuationColor[2],
        )
      : new Color(1, 1, 1),
    attenuationDistance: native.attenuationDistance,
    dispersion: native.dispersion,
    iridescence: native.iridescence,
    iridescenceIOR: native.iridescenceIOR,
    anisotropy: native.anisotropy,
    anisotropyRotation: native.anisotropyRotation,
  });
  mat.name = name;
  return mat;
}

/** Load MaterialX `.mtlx` documents backed by native createMaterialXLoader and instantiateMaterialXSurface. */
export class MaterialXLoader extends Loader<MaterialXLoaderResult> {
  #disposed = false;

  #assertActive(): void {
    if (this.#disposed) throw new Error("MaterialXLoader has been disposed.");
  }

  async parse(
    text: string,
    resourcePath = "material.mtlx",
  ): Promise<MaterialXLoaderResult> {
    this.#assertActive();
    const loader = createMaterialXLoader();
    const doc = await loader.load(new Response(text), resourcePath);
    const materials: Record<string, MeshPhysicalMaterial> = Object.create(
      null,
    ) as Record<string, MeshPhysicalMaterial>;
    for (const surface of doc.materials) {
      const native = instantiateMaterialXSurface(surface);
      try {
        materials[surface.name] = toCompatPhysicalMaterial(
          surface.name,
          native,
        );
      } finally {
        native.dispose();
      }
    }
    return { materials };
  }

  async parseBuffer(
    buffer: ArrayBuffer | ArrayBufferView,
    resourcePath = "material.mtlx",
  ): Promise<MaterialXLoaderResult> {
    const bytes = ArrayBuffer.isView(buffer)
      ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new Uint8Array(buffer);
    return this.parse(new TextDecoder().decode(bytes), resourcePath);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<MaterialXLoaderResult> {
    const text = await assets.load(url, textLoader, options);
    return this.parse(text, url);
  }

  dispose(): this {
    this.#disposed = true;
    return this;
  }
}
