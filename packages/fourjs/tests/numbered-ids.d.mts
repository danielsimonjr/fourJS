import type { writeThreeObject } from "../src/index.js";

/**
 * Number the geometry, material and image source IDs of an exported document by
 * document order. The counters behind them run on across the tests in a file.
 */
export function numberIds(
  document: unknown,
): ReturnType<typeof writeThreeObject>;
