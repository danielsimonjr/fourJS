import { Vector2 } from "../../math.js";

/** Structured RFC 0012 physical depth-of-field bokeh descriptor (`BokehShader2`). */
const BokehShader2 = {
  name: "BokehShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    RINGS: 3,
    SAMPLES: 4,
  },
  uniforms: {
    textureWidth: { value: 1.0 },
    textureHeight: { value: 1.0 },
    focalDepth: { value: 1.0 },
    focalLength: { value: 24.0 },
    fstop: { value: 2.8 },
    tColor: { value: null as unknown },
    tDepth: { value: null as unknown },
    maxblur: { value: 1.0 },
    showFocus: { value: 0 },
    manualdof: { value: 0 },
    vignetting: { value: 0 },
    depthblur: { value: 0 },
    threshold: { value: 0.5 },
    gain: { value: 2.0 },
    bias: { value: 0.5 },
    fringe: { value: 0.7 },
    znear: { value: 0.1 },
    zfar: { value: 100 },
    noise: { value: 1 },
    dithering: { value: 0.0001 },
    pentagon: { value: 0 },
    shaderFocus: { value: 1 },
    focusCoords: { value: new Vector2() },
  },
};

/** Structured RFC 0012 linear depth pre-pass descriptor paired with `BokehShader`. */
export const BokehDepthShader = {
  name: "BokehDepthShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    mNear: { value: 1.0 },
    mFar: { value: 1000.0 },
  },
};

export { BokehShader2 as BokehShader };
