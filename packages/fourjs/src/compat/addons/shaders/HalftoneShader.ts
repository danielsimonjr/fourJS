/** Structured RFC 0012 RGB halftone screen descriptor (`HalftoneShader`). */
export const HalftoneShader = {
  name: "HalftoneShader",
  rfc0012ClosedIR: true,
  uniforms: {
    tDiffuse: { value: null as unknown },
    shape: { value: 1 },
    radius: { value: 4 },
    rotateR: { value: (Math.PI / 12) * 1 },
    rotateG: { value: (Math.PI / 12) * 2 },
    rotateB: { value: (Math.PI / 12) * 3 },
    scatter: { value: 0 },
    width: { value: 1 },
    height: { value: 1 },
    blending: { value: 1 },
    blendingMode: { value: 1 },
    greyscale: { value: false },
    disable: { value: false },
  },
} as const;
