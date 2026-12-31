/** Structured RFC 0012 temporal trail feedback descriptor (`AfterimageShader`). */
export const AfterimageShader = {
  name: "AfterimageShader",
  rfc0012ClosedIR: true,
  uniforms: {
    damp: { value: 0.96 },
    tOld: { value: null as unknown },
    tNew: { value: null as unknown },
  },
} as const;
