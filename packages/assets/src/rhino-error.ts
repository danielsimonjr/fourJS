import { FourError } from "@fourjs/core";

/** Refuses a 3DM archive that is damaged, unsupported or over a caller limit. */
export function rhinoError(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "rhino3dm" },
  });
}
