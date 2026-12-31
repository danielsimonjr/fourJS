import { exportDraco, type DracoEncoderModule } from "@fourjs/geometry";
import type { BufferGeometry } from "../../geometry.js";
import type { Mesh } from "../../mesh.js";
import type { Points } from "../../primitives.js";

/** Options accepted by {@link DRACOExporter.parse} and {@link DRACOExporter.parseAsync}. */
export interface DRACOExporterOptions {
  decodeSpeed?: number;
  encodeSpeed?: number;
  encoderMethod?: number;
  /** Quantization bits in r187 order `[position, normal, color, texCoord, generic]` or keyed record. */
  quantization?:
    | readonly number[]
    | Partial<
        Record<
          "POSITION" | "NORMAL" | "COLOR" | "TEX_COORD" | "GENERIC",
          number
        >
      >;
  exportUvs?: boolean;
  exportNormals?: boolean;
  exportColor?: boolean;
  /** Optional Google Draco encoder module override for this call. */
  module?: DracoEncoderModule;
}

type DracoTarget = Mesh | Points | BufferGeometry;

function isGeometry(value: DracoTarget): value is BufferGeometry {
  return "native" in value && !("geometry" in value);
}

function normalizeQuantization(
  input: DRACOExporterOptions["quantization"],
):
  | Partial<
      Record<"POSITION" | "NORMAL" | "COLOR" | "TEX_COORD" | "GENERIC", number>
    >
  | undefined {
  if (!input) return undefined;
  if (Array.isArray(input)) {
    const out: Partial<
      Record<"POSITION" | "NORMAL" | "COLOR" | "TEX_COORD" | "GENERIC", number>
    > = {};
    if (input[0] !== undefined) out.POSITION = input[0];
    if (input[1] !== undefined) out.NORMAL = input[1];
    if (input[2] !== undefined) out.COLOR = input[2];
    if (input[3] !== undefined) out.TEX_COORD = input[3];
    if (input[4] !== undefined) out.GENERIC = input[4];
    return out;
  }
  return input as Partial<
    Record<"POSITION" | "NORMAL" | "COLOR" | "TEX_COORD" | "GENERIC", number>
  >;
}

/**
 * Exports a compatibility Mesh, Points, or BufferGeometry to standalone Draco bytes
 * backed by native {@link exportDraco} and an application-supplied encoder module.
 */
export class DRACOExporter {
  static readonly MESH_EDGEBREAKER_ENCODING = 1;
  static readonly MESH_SEQUENTIAL_ENCODING = 0;

  #module?: DracoEncoderModule;

  constructor(module?: DracoEncoderModule) {
    this.#module = module;
  }

  /** Supply or replace the initialized Google Draco encoder module. */
  setEncoderModule(module: DracoEncoderModule): this {
    this.#module = module;
    return this;
  }

  #resolveModule(override?: DracoEncoderModule): DracoEncoderModule {
    const resolved =
      override ??
      this.#module ??
      (globalThis as { DracoEncoderModule?: DracoEncoderModule })
        .DracoEncoderModule;
    if (!resolved || typeof resolved !== "object" || !("Encoder" in resolved)) {
      throw new Error(
        "DRACOExporter requires an initialized Google Draco encoder module via constructor, setEncoderModule(module), or options.module.",
      );
    }
    return resolved;
  }

  parse(object: DracoTarget, options: DRACOExporterOptions = {}): Int8Array {
    const module = this.#resolveModule(options.module);
    const geometry = isGeometry(object) ? object : object.geometry;
    const bytes = exportDraco(geometry.native, module, {
      encodeSpeed: options.encodeSpeed,
      decodeSpeed: options.decodeSpeed,
      method: options.encoderMethod,
      quantization: normalizeQuantization(options.quantization),
      normals: options.exportNormals,
      uvs: options.exportUvs,
      colors: options.exportColor,
    });
    return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  parseAsync(
    object: DracoTarget,
    options: DRACOExporterOptions = {},
  ): Promise<Int8Array> {
    try {
      return Promise.resolve(this.parse(object, options));
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }
}
