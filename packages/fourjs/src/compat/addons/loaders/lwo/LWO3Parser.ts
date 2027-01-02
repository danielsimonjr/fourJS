import type { LwoAsset } from "@fourjs/assets";
import { parseLwoForm } from "./parse-lwo-form.js";

type BlockDescriptor = { type: string; length: number; format: "LWO3" };

/** LWO3 chunk block parser delegate paired with {@link IFFParser}. */
export class LWO3Parser {
  readonly IFF: unknown;

  constructor(IFFParser: unknown) {
    this.IFF = IFFParser;
  }

  /** Decodes a complete LWO3 form. */
  parseBlock(buffer: ArrayBuffer): LwoAsset;
  /** Returns a descriptor for callers that supply only the chunk header. */
  parseBlock(type: string, length: number): BlockDescriptor;
  parseBlock(
    block: ArrayBuffer | string,
    length = 0,
  ): LwoAsset | BlockDescriptor {
    return typeof block === "string"
      ? { type: block, length, format: "LWO3" }
      : parseLwoForm(block, "LWO3");
  }
}
