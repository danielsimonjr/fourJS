import {
  binaryLoader,
  createRhinoLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateRhino } from "../../../rhino.js";
import { reportLoadFailure } from "../../console.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Load OpenNURBS `.3dm` files purely natively via createRhinoLoader and instantiateRhino. */
export class Rhino3dmLoader extends ModelLoader<Group> {
  libraryPath = "";
  workerLimit = 4;
  subdivisionLevel = 0;

  #disposed = false;

  protected override discard(model: Group): void {
    disposeCompatTree(model);
  }

  #assertActive(): void {
    if (this.#disposed) throw new Error("Rhino3dmLoader has been disposed.");
  }

  setLibraryPath(path: string): this {
    if (typeof path !== "string")
      throw new TypeError("Rhino3dmLoader library path must be a string.");
    this.libraryPath = path;
    return this;
  }

  setWorkerLimit(workerLimit: number): this {
    if (!Number.isSafeInteger(workerLimit) || workerLimit < 1)
      throw new RangeError(
        "Rhino3dmLoader worker limit must be a positive integer.",
      );
    this.workerLimit = workerLimit;
    return this;
  }

  setSubdivisionLevel(level: number): this {
    if (!Number.isSafeInteger(level) || level < 0)
      throw new RangeError(
        "Rhino3dmLoader subdivision level must be a non-negative integer.",
      );
    this.subdivisionLevel = level;
    return this;
  }

  debug(): void {
    // Diagnostic hook matching Three.js r187 Rhino3dmLoader.debug().
  }

  async decodeObjects(
    buffer: ArrayBuffer | ArrayBufferView,
    url = "scene.3dm",
  ): Promise<Group> {
    this.#assertActive();
    const loader = createRhinoLoader({
      subdivisionLevel: this.subdivisionLevel,
    });
    const asset = await loader.load(new Response(toResponseBody(buffer)), url);
    const instance = instantiateRhino(asset);
    try {
      const group = convertNativeScene(instance.scene);
      group.userData.layers = asset.layers.map((layer) => ({
        id: layer.id,
        name: layer.name,
        visible: layer.visible,
      }));
      return group;
    } finally {
      instance.dispose();
    }
  }

  async parseAsync(
    data: ArrayBuffer | ArrayBufferView,
    url = "scene.3dm",
  ): Promise<Group> {
    return this.decodeObjects(data, url);
  }

  parse(
    data: ArrayBuffer | ArrayBufferView,
    onLoad?: (object: Group) => void,
    onError: (error: unknown) => void = reportLoadFailure,
  ): void {
    void this.decodeObjects(data).then((group) => {
      if (onLoad) onLoad(group);
      else disposeCompatTree(group);
    }, onError);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.decodeObjects(bytes, url);
  }

  dispose(): this {
    this.#disposed = true;
    return this;
  }
}
