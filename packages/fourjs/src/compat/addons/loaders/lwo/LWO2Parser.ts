/** LWO2 chunk block parser delegate paired with {@link IFFParser}. */
export class LWO2Parser {
  readonly IFF: unknown;

  constructor(IFFParser: unknown) {
    this.IFF = IFFParser;
  }

  /** Parses a single LWO2 chunk header descriptor. */
  parseBlock(
    type: string,
    length: number,
  ): {
    type: string;
    length: number;
    format: "LWO2";
  } {
    return { type, length, format: "LWO2" };
  }
}
