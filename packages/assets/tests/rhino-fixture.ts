import { readFileSync } from "node:fs";

/** Reads a committed 3DM archive. See fixtures/README.md for how each was made. */
export function rhinoFixture(name: string): ArrayBuffer {
  const file = new URL(`./fixtures/rhino/${name}.3dm`, import.meta.url);
  return Uint8Array.from(readFileSync(file)).buffer;
}
