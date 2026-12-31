import { Vector2 } from "../../math.js";

/** Structured RFC 0012 monochrome dot-screen halftone descriptor (`DotScreenShader`). */
export const DotScreenShader = {
  name: "DotScreenShader",
  rfc0012ClosedIR: true,
  uniforms: {
    tDiffuse: { value: null as unknown },
    tSize: { value: new Vector2(256, 256) },
    center: { value: new Vector2(0.5, 0.5) },
    angle: { value: 1.57 },
    scale: { value: 1.0 },
  },
} as const;
