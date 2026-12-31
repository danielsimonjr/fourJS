import {
  binaryLoader,
  createDracoLoader,
  createDracoPrimitiveDecoder,
  DEFAULT_MAXIMUM_BYTES,
  type AssetLoadOptions,
  type AssetManager,
  type DracoAttributeIds,
  type DracoDecoder,
  type DracoFileDecoderModule,
} from "@fourjs/assets";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { reportLoadFailure } from "../../console.js";
import { LinearSRGBColorSpace, SRGBColorSpace } from "../../texture.js";
import { ModelLoader } from "./geometry-loader.js";

/** Default glTF attribute mapping shared by Three.js r187 DRACOLoader callers. */
export const DRACO_GLTF_CONFIG = Object.freeze({
  attributeIDs: Object.freeze({
    position: "POSITION",
    normal: "NORMAL",
    color: "COLOR",
    uv: "TEX_COORD",
  }),
  attributeTypes: Object.freeze({
    position: "Float32Array",
    normal: "Float32Array",
    color: "Float32Array",
    uv: "Float32Array",
  }),
  useUniqueIDs: false,
});

/** Configuration accepted by {@link DRACOLoader.setDecoderConfig}. */
export interface DracoDecoderConfig {
  type?: string;
  /** Application-supplied Google Draco WebAssembly decoder module. */
  module?: DracoFileDecoderModule;
  /** Lazy factory producing a Draco decoder module. */
  createModule?: () => DracoFileDecoderModule | Promise<DracoFileDecoderModule>;
  /** Prebuilt native primitive decoder for glTF KHR_draco_mesh_compression. */
  decoder?: DracoDecoder;
  maximumBytes?: number;
  maximumDecodedBytes?: number;
}

/** Task configuration for {@link DRACOLoader.decodeGeometry}. */
export interface DracoTaskConfig {
  attributeIDs?: Record<string, string | number>;
  attributeTypes?: Record<string, string>;
  useUniqueIDs?: boolean;
  vertexColorSpace?: string;
}

function toCompatGeometry(
  decoded: {
    positions: Float32Array;
    normals?: Float32Array;
    uvs?: Float32Array;
    uvs1?: Float32Array;
    colors?: Float32Array;
    tangents?: Float32Array;
    joints?: Uint16Array;
    weights?: Float32Array;
    indices?: Uint16Array | Uint32Array;
  },
  vertexColorSpace: string,
): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(decoded.positions, 3));
  if (decoded.normals)
    geometry.setAttribute("normal", new BufferAttribute(decoded.normals, 3));
  if (decoded.uvs)
    geometry.setAttribute("uv", new BufferAttribute(decoded.uvs, 2));
  if (decoded.uvs1)
    geometry.setAttribute("uv1", new BufferAttribute(decoded.uvs1, 2));
  if (decoded.tangents)
    geometry.setAttribute("tangent", new BufferAttribute(decoded.tangents, 4));
  if (decoded.joints)
    geometry.setAttribute("skinIndex", new BufferAttribute(decoded.joints, 4));
  if (decoded.weights)
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(decoded.weights, 4),
    );
  if (decoded.colors) {
    const count = decoded.positions.length / 3;
    const hasAlpha = decoded.colors.some((v, i) => i % 4 === 3 && v !== 1);
    const width = hasAlpha ? 4 : 3;
    const out = new Float32Array(count * width);
    const toLinear = vertexColorSpace === LinearSRGBColorSpace;
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < width; c++) {
        let value = decoded.colors[i * 4 + c];
        if (!toLinear && c < 3 && vertexColorSpace === SRGBColorSpace) {
          // createDracoLoader already converts standalone vertex colors to linear.
          value =
            value <= 0.0031308
              ? value * 12.92
              : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
        }
        out[i * width + c] = value;
      }
    }
    geometry.setAttribute("color", new BufferAttribute(out, width));
  }
  if (decoded.indices)
    geometry.setIndex(new BufferAttribute(decoded.indices, 1));
  return geometry;
}

/**
 * Decodes standalone `.drc` meshes/point clouds and glTF `KHR_draco_mesh_compression`
 * primitives using an application-supplied Google Draco decoder module.
 */
export class DRACOLoader extends ModelLoader<BufferGeometry> {
  decoderPath = "";
  decoderConfig: DracoDecoderConfig = {};
  workerLimit = 4;

  #modulePromise?: Promise<DracoFileDecoderModule>;
  #disposed = false;

  protected override discard(geometry: BufferGeometry) {
    geometry.dispose();
  }

  #assertActive() {
    if (this.#disposed) throw new Error("DRACOLoader has been disposed.");
  }

  setDecoderPath(path: string): this {
    if (typeof path !== "string")
      throw new TypeError("DRACOLoader decoder path must be a string.");
    this.decoderPath = path;
    return this;
  }

  setDecoderConfig(config: DracoDecoderConfig): this {
    this.#assertActive();
    this.decoderConfig = { ...config };
    this.#modulePromise = undefined;
    return this;
  }

  setWorkerLimit(workerLimit: number): this {
    if (!Number.isSafeInteger(workerLimit) || workerLimit < 1)
      throw new RangeError(
        "DRACOLoader worker limit must be a positive integer.",
      );
    this.workerLimit = workerLimit;
    return this;
  }

  preload(): this {
    this.#assertActive();
    if (this.decoderConfig.module || this.decoderConfig.createModule) {
      void this.ready().catch(() => {});
    }
    return this;
  }

  debug(): void {
    // Diagnostic hook matching Three.js r187 DRACOLoader.debug().
  }

  /** Resolves the configured Draco decoder module, if any. */
  async ready(): Promise<DracoFileDecoderModule | undefined> {
    this.#assertActive();
    if (this.decoderConfig.module) return this.decoderConfig.module;
    if (this.decoderConfig.createModule) {
      this.#modulePromise ??= Promise.resolve(
        this.decoderConfig.createModule(),
      );
      return this.#modulePromise;
    }
    return undefined;
  }

  /** Builds a bounded glTF primitive decoder for {@link GLTFLoader.setDRACOLoader}. */
  async createPrimitiveDecoder(): Promise<DracoDecoder> {
    this.#assertActive();
    if (this.decoderConfig.decoder) return this.decoderConfig.decoder;
    const module = await this.ready();
    if (!module) {
      throw new Error(
        "DRACOLoader requires a Google Draco decoder module via setDecoderConfig({ module }) or setDecoderConfig({ createModule }).",
      );
    }
    return createDracoPrimitiveDecoder(module, {
      maximumBytes: this.decoderConfig.maximumBytes ?? DEFAULT_MAXIMUM_BYTES,
      maximumDecodedBytes: this.decoderConfig.maximumDecodedBytes,
    });
  }

  async decodeGeometry(
    buffer: ArrayBuffer,
    taskConfig?: DracoTaskConfig,
  ): Promise<BufferGeometry> {
    this.#assertActive();
    const module = await this.ready();
    if (!module) {
      throw new Error(
        "DRACOLoader requires a Google Draco decoder module via setDecoderConfig({ module }) or setDecoderConfig({ createModule }).",
      );
    }
    const bounds = {
      maximumBytes: this.decoderConfig.maximumBytes ?? DEFAULT_MAXIMUM_BYTES,
      maximumDecodedBytes: this.decoderConfig.maximumDecodedBytes,
    };
    const colorSpace = taskConfig?.vertexColorSpace ?? LinearSRGBColorSpace;
    if (taskConfig?.useUniqueIDs && taskConfig.attributeIDs) {
      const ids: Partial<Record<keyof DracoAttributeIds, number>> = {};
      const map: Record<string, keyof DracoAttributeIds> = {
        position: "POSITION",
        normal: "NORMAL",
        uv: "TEXCOORD_0",
        uv1: "TEXCOORD_1",
        color: "COLOR_0",
        tangent: "TANGENT",
        skinIndex: "JOINTS_0",
        skinWeight: "WEIGHTS_0",
      };
      for (const [attr, id] of Object.entries(taskConfig.attributeIDs)) {
        const key = map[attr] ?? (attr as keyof DracoAttributeIds);
        if (typeof id === "number") ids[key] = id;
      }
      const decode = createDracoPrimitiveDecoder(module, bounds);
      const streams = decode(new Uint8Array(buffer), ids as DracoAttributeIds);
      return toCompatGeometry(streams, colorSpace);
    }
    const asset = await createDracoLoader(module, bounds).load(
      new Response(buffer),
      "geometry.drc",
    );
    return toCompatGeometry(asset, colorSpace);
  }

  decodeDracoFile(
    buffer: ArrayBuffer,
    callback: (geometry: BufferGeometry) => void,
    attributeIDs?: Record<string, string | number>,
    attributeTypes?: Record<string, string>,
    vertexColorSpace: string = LinearSRGBColorSpace,
    onError: (error: unknown) => void = reportLoadFailure,
  ): void {
    const useUniqueIDs =
      attributeIDs !== undefined &&
      Object.values(attributeIDs).some((v) => typeof v === "number");
    void this.decodeGeometry(buffer, {
      attributeIDs,
      attributeTypes,
      useUniqueIDs,
      vertexColorSpace,
    }).then(callback, onError);
  }

  parse(
    buffer: ArrayBuffer,
    onLoad: (geometry: BufferGeometry) => void,
    onError: (error: unknown) => void = reportLoadFailure,
  ): void {
    void this.decodeGeometry(buffer).then(onLoad, onError);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<BufferGeometry> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.decodeGeometry(bytes);
  }

  dispose(): this {
    this.#disposed = true;
    this.#modulePromise = undefined;
    this.decoderConfig = {};
    return this;
  }
}
