/** Structured RFC 0012 animated film grain descriptor (`FilmShader`). */
export const FilmShader = {
  name: "FilmShader",
  rfc0012ClosedIR: true,
  uniforms: {
    tDiffuse: { value: null as unknown },
    time: { value: 0.0 },
    intensity: { value: 0.5 },
    grayscale: { value: false },
  },
} as const;
