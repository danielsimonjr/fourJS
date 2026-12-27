import runtime from "../van/upstream/van.debug.js";
import type { Van } from "./van.js";

export type * from "./van.js";

/** The debug build records validation errors until capture stops. */
export interface DebugVan extends Van {
  readonly capturedErrors: string[] | null | undefined;
  startCapturingErrors(): string[];
  stopCapturingErrors(): null;
}

export const van = runtime as DebugVan;

// oxlint-disable-next-line import/no-default-export -- VanJS default import compatibility.
export default van;
