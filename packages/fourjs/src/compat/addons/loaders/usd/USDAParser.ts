import { parseUsdBuffer, type UsdLayer } from "@fourjs/assets";

/** ASCII USDA layer parser backed by native `@fourjs/assets`. */
export class USDAParser {
  /** Parses UTF-8 USDA text into a native {@link UsdLayer}. */
  parseText(text: string): UsdLayer {
    return parseUsdBuffer(new TextEncoder().encode(text));
  }

  /** Parses binary UTF-8 USDA bytes (`Uint8Array` or `ArrayBuffer`) into a {@link UsdLayer}. */
  parseData(data: Uint8Array | ArrayBuffer): UsdLayer {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    return parseUsdBuffer(bytes);
  }
}
