import { Vector2 } from "../../math.js";

/**
 * Structured RFC 0012 Cascaded Shadow Maps shader descriptor.
 *
 * Per RFC 0012 (`docs/rfcs/0012-shader-source-compatibility.md`), fourJS does
 * not compile arbitrary GLSL chunk overrides at runtime; cascaded shadows execute
 * through {@link CSM} and `@fourjs/render`'s closed shadow pass.
 */
export const CSMShader = {
  name: "CSMShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    CSM_cascades: { value: [] as Vector2[] },
    cameraNear: { value: 0.1 },
    shadowFar: { value: 1000 },
  },
};
