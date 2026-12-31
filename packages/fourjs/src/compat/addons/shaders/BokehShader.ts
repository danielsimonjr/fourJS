/** Structured RFC 0012 depth-of-field bokeh descriptor (`BokehShader`). */
export const BokehShader = {
  name: "BokehShader",
  rfc0012ClosedIR: true,
  defines: {
    DEPTH_PACKING: 1,
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tColor: { value: null as unknown },
    tDepth: { value: null as unknown },
    focus: { value: 1.0 },
    aspect: { value: 1.0 },
    aperture: { value: 0.025 },
    maxblur: { value: 0.01 },
    nearClip: { value: 1.0 },
    farClip: { value: 1000.0 },
  },
} as const;
