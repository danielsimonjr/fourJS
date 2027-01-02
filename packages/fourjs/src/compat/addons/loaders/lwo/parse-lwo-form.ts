import { parseLwoBuffer } from "@fourjs/assets";

/** Decodes one complete LightWave form of the requested version. */
export function parseLwoForm(buffer: ArrayBuffer, format: "LWO2" | "LWO3") {
  const version = new DataView(buffer).getUint32(8);
  if (version !== (format === "LWO2" ? 0x4c574f32 : 0x4c574f33))
    throw new RangeError("Expected a " + format + " form.");
  return parseLwoBuffer(buffer);
}
