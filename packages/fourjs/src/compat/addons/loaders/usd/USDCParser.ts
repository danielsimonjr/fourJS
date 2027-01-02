import { parseUsdBuffer, type UsdLayer } from "@fourjs/assets";

/** Binary USDC crate layer parser backed by native `@fourjs/assets`. */
export class USDCParser {
  /** Parses binary USDC crate bytes (`Uint8Array` or `ArrayBuffer`) into a {@link UsdLayer}. */
  parseData(data: Uint8Array | ArrayBuffer): UsdLayer {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    return parseUsdBuffer(bytes);
  }
}
