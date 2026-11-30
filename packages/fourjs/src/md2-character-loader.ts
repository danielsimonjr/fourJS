import {
  createMd2Loader,
  createTextureLoader,
  type AssetLoader,
  type AssetLoadOptions,
  type AssetManager,
  type TextureLoaderOptions,
} from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import type { Md2CharacterParts } from "./md2-character.js";

/** Loads one reusable character parts collection. Dispose after all character instances are finished. */
export async function loadMd2CharacterParts(
  manager: Pick<AssetManager, "load" | "release">,
  config: {
    baseUrl: string;
    body: string;
    skins: readonly string[];
    weapons: readonly (readonly [model: string, skin: string])[];
    scale?: number;
  },
  textures: TextureLoaderOptions,
  request?: AssetLoadOptions,
): Promise<Md2CharacterParts & { dispose(): void }> {
  const models = createMd2Loader(),
    images = createTextureLoader({ ...textures, colorSpace: "srgb" });
  const releases: (() => void)[] = [];
  const owned: Texture[] = [];
  async function load<T>(url: string, loader: AssetLoader<T>) {
    const result = await manager.load(url, loader, request);
    releases.push(() => manager.release(url, loader));
    return result;
  }
  const modelPaths = [config.body, ...config.weapons.map(([url]) => url)];
  const skinPaths = [
    ...new Set([...config.skins, ...config.weapons.map(([, url]) => url)]),
  ];
  const [modelsDone, skinsDone] = await Promise.all([
    Promise.allSettled(
      modelPaths.map((url) => load(config.baseUrl + url, models)),
    ),
    Promise.allSettled(
      skinPaths.map((url) => load(config.baseUrl + "skins/" + url, images)),
    ),
  ]);
  try {
    const modelsLoaded = modelsDone.map((r) => {
      if (r.status === "rejected") throw r.reason;
      return r.value;
    });
    const skins = new Map(
      skinsDone.map((r, i) => {
        if (r.status === "rejected") throw r.reason;
        const texture = new Texture(r.value);
        owned.push(texture);
        return [skinPaths[i], texture];
      }),
    );
    return {
      body: modelsLoaded[0],
      skins: config.skins.map((name) => skins.get(name)!),
      scale: config.scale,
      weapons: config.weapons.map(([name, url], i) => ({
        asset: modelsLoaded[i + 1],
        name,
        skin: skins.get(url),
      })),
      dispose() {
        for (const texture of owned.splice(0)) texture.dispose();
      },
    };
  } catch (error) {
    for (const texture of owned) texture.dispose();
    throw error;
  } finally {
    for (const release of releases) release();
  }
}
