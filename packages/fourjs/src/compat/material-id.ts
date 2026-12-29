import { createMulberry32, sampleUuid } from "@fourjs/math";

// Isolate serializable material and texture identities from simulation draws.
const ids = /* @__PURE__ */ createMulberry32(0x4d6174);
/** Generate a material or texture identifier independently of simulation draws. */
export function materialResourceUuid(): string {
  return sampleUuid(ids);
}
