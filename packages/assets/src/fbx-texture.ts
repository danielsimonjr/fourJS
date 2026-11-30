import { ModelBudget, modelError } from "./model-package.js";

/** Texture roles exposed by FBX Lambert and Phong material connections. */
export type FbxTextureSlot =
  "map" | "specularColorMap" | "emissiveMap" | "normalMap" | "occlusionMap";
/** A texture reference with FBX sampler settings and optional embedded image data. */
export interface FbxTexture {
  readonly id: string;
  readonly filename: string;
  readonly content?: Uint8Array | string;
  readonly offset: readonly [number, number];
  readonly repeat: readonly [number, number];
  readonly wrapU: "clamp-to-edge" | "repeat";
  readonly wrapV: "clamp-to-edge" | "repeat";
}
const slots = new Map<string, FbxTextureSlot>([
  ["DiffuseColor", "map"],
  ["Maya|TEX_color_map", "map"],
  ["SpecularColor", "specularColorMap"],
  ["EmissiveColor", "emissiveMap"],
  ["NormalMap", "normalMap"],
  ["Maya|TEX_normal_map", "normalMap"],
  ["Maya|TEX_ao_map", "occlusionMap"],
]);
/** Connects Texture and Video objects to material properties after all records are known. */
export class FbxTextureTable {
  private readonly images = new Map<
    string,
    { filename: string; content?: Uint8Array | string }
  >();
  private readonly textures = new Map<string, FbxTexture>();
  private readonly sources = new Map<string, string>();
  private readonly links: {
    source: string;
    material: string;
    slot: FbxTextureSlot;
  }[] = [];
  constructor(private readonly budget: ModelBudget) {}
  /** Whether a video or texture already owns this FBX object identifier. */
  has(id: string): boolean {
    return this.images.has(id) || this.textures.has(id);
  }
  resource(
    kind: string,
    id: string,
    filename: string,
    props: string[][],
    content?: Uint8Array | string,
  ) {
    if (!/^-?\d+$/.test(id) || this.has(id))
      modelError("fbx", "Invalid FBX texture or video identifier.");
    this.budget.take(192 + filename.length * 2);
    const name = filename.replace(/\\/g, "/");
    if (kind === "Video") {
      this.images.set(id, { filename: name, content });
      return;
    }
    const values = new Map(
      props
        .filter((p) => p.length >= 5)
        .map((p) => [p[0], p.slice(4).map(Number)]),
    );
    const pair = (key: string, fallback: number): [number, number] => {
      const v = values.get(key);
      if (!v) return [fallback, fallback];
      if (v.length < 2 || !v.every(Number.isFinite))
        modelError("fbx", "Invalid FBX texture transform.");
      return [v[0], v[1]];
    };
    this.textures.set(id, {
      id,
      filename: name,
      offset: pair("Translation", 0),
      repeat: pair("Scaling", 1),
      wrapU: values.get("WrapModeU")?.[0] === 1 ? "clamp-to-edge" : "repeat",
      wrapV: values.get("WrapModeV")?.[0] === 1 ? "clamp-to-edge" : "repeat",
    });
  }
  connect(child: string, parent: string, property?: string) {
    if (property === undefined) {
      if (this.images.has(child) && this.textures.has(parent))
        this.sources.set(parent, child);
      return;
    }
    const slot = slots.get(property);
    if (slot) {
      this.budget.take(48);
      this.links.push({ source: child, material: parent, slot });
    }
  }
  finish() {
    const bindings = new Map<string, Map<FbxTextureSlot, FbxTexture>>();
    for (const { source, material, slot } of this.links) {
      const texture = this.textures.get(source);
      if (!texture) continue;
      const video = this.images.get(this.sources.get(source) ?? "");
      let maps = bindings.get(material);
      if (!maps) {
        maps = new Map();
        bindings.set(material, maps);
      }
      maps.set(
        slot,
        video
          ? {
              ...texture,
              filename: video.filename || texture.filename,
              content: video.content,
            }
          : texture,
      );
    }
    return bindings;
  }
}
