/** Structured RFC 0012 digital glitch displacement descriptor (`DigitalGlitch`). */
export const DigitalGlitch = {
  name: "DigitalGlitch",
  rfc0012ClosedIR: true,
  uniforms: {
    tDiffuse: { value: null as unknown },
    tDisp: { value: null as unknown },
    byp: { value: 0 },
    amount: { value: 0.08 },
    angle: { value: 0.02 },
    seed: { value: 0.02 },
    seed_x: { value: 0.02 },
    seed_y: { value: 0.02 },
    distortion_x: { value: 0.5 },
    distortion_y: { value: 0.6 },
    col_s: { value: 0.05 },
  },
} as const;
