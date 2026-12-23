import type { recorded } from "../../../tools/reference/recorded.mjs";

/** The JSON of an exported glTF or GLB, with the numbers its accessors hold. */
export function gltfDocument(written: string | ArrayBuffer): {
  json: Record<string, unknown>;
  accessors: number[][];
};

/**
 * Check an exported glTF like readByThree, then return what GLTFLoader read from it.
 * The recorded values have a different shape for each test.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readGltfByThree<T = any>(
  reference: ReturnType<typeof recorded>,
  name: string,
  written: string | ArrayBuffer,
): T;
