export interface EmbeddingLevelsResult {
  readonly paragraphs: ReadonlyArray<{
    readonly start: number;
    readonly end: number;
    readonly level: number;
  }>;
  readonly levels: Uint8Array;
}

export function getEmbeddingLevels(
  string: string,
  baseDirection?: "ltr" | "rtl" | "auto",
): EmbeddingLevelsResult;
