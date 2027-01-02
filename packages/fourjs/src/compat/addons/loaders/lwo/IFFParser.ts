import {
  parseLwoBuffer,
  type LwoAsset,
  type LwoLayer,
  type LwoSurface,
} from "@fourjs/assets";
import { LWO2Parser } from "./LWO2Parser.js";
import { LWO3Parser } from "./LWO3Parser.js";

/** Parsed LightWave IFF tree produced by {@link IFFParser.parse}. */
export interface IFFTree {
  /** Detected LightWave container format (`"LWO2"` or `"LWO3"`). */
  format: "LWO2" | "LWO3";
  /** Decoded native LightWave layers. */
  layers: readonly LwoLayer[];
  /** Named surface colors and LWO3 surface descriptors. */
  materials: Record<
    string,
    { color: [number, number, number]; surface?: LwoSurface }
  >;
  /** Raw native `@fourjs/assets` decoded asset. */
  asset: LwoAsset;
}

/** LightWave IFF container parser backed by native `@fourjs/assets` `parseLwoBuffer`. */
export class IFFParser {
  readonly lwo2Parser: LWO2Parser;
  readonly lwo3Parser: LWO3Parser;
  currentFormEnd = 0;

  constructor() {
    this.lwo2Parser = new LWO2Parser(this);
    this.lwo3Parser = new LWO3Parser(this);
  }

  /** Parses an LWO2 or LWO3 binary `ArrayBuffer` into a structured IFF tree. */
  parse(buffer: ArrayBuffer): IFFTree {
    const view = new DataView(buffer);
    const version =
      buffer.byteLength >= 12
        ? String.fromCharCode(
            view.getUint8(8),
            view.getUint8(9),
            view.getUint8(10),
            view.getUint8(11),
          )
        : "";
    const parser =
      version === "LWO2"
        ? this.lwo2Parser
        : version === "LWO3"
          ? this.lwo3Parser
          : undefined;
    const asset = parser ? parser.parseBlock(buffer) : parseLwoBuffer(buffer);
    const materials: IFFTree["materials"] = Object.fromEntries(
      Array.from(asset.surfaces, ([name, color]) => {
        const surface = asset.surfaceNodes?.get(name);
        return [
          name,
          {
            color: [color[0], color[1], color[2]],
            ...(surface !== undefined && { surface }),
          },
        ];
      }),
    );
    this.currentFormEnd = buffer.byteLength;
    return {
      format: version === "LWO3" ? "LWO3" : "LWO2",
      layers: asset.layers,
      materials,
      asset,
    };
  }
}
