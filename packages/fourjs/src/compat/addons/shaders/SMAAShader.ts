import { Vector2 } from "../../math.js";

/** Structured RFC 0012 SMAA luma edge-detection pass descriptor. */
export const SMAAEdgesShader = {
  name: "SMAAEdgesShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    SMAA_THRESHOLD: "0.1",
  },
  uniforms: {
    tDiffuse: { value: null as unknown },
    resolution: { value: new Vector2(1 / 1024, 1 / 512) },
  },
};

/** Structured RFC 0012 SMAA blending-weight calculation pass descriptor. */
export const SMAAWeightsShader = {
  name: "SMAAWeightsShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    SMAA_MAX_SEARCH_STEPS: "8",
    SMAA_AREATEX_MAX_DISTANCE: "16",
    SMAA_AREATEX_PIXEL_SIZE: "( 1.0 / vec2( 160.0, 560.0 ) )",
    SMAA_AREATEX_SUBTEX_SIZE: "( 1.0 / 7.0 )",
  },
  uniforms: {
    tDiffuse: { value: null as unknown },
    tArea: { value: null as unknown },
    tSearch: { value: null as unknown },
    resolution: { value: new Vector2(1 / 1024, 1 / 512) },
  },
};

/** Structured RFC 0012 SMAA neighborhood-blending pass descriptor. */
export const SMAABlendShader = {
  name: "SMAABlendShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    tDiffuse: { value: null as unknown },
    tColor: { value: null as unknown },
    resolution: { value: new Vector2(1 / 1024, 1 / 512) },
  },
};
