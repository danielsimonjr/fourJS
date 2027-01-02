/** LWO3 chunk block parser delegate paired with {@link IFFParser}. */
export class LWO3Parser {
  readonly IFF: unknown;

  constructor(IFFParser: unknown) {
    this.IFF = IFFParser;
  }

  /** Parses a single LWO3 chunk header descriptor. */
  parseBlock(
    type: string,
    length: number,
  ): {
    type: string;
    length: number;
    format: "LWO3";
  } {
    return { type, length, format: "LWO3" };
  }
}
