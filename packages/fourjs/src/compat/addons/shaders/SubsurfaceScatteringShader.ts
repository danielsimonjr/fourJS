import { Color } from "../../basic.js";

/**
 * Structured RFC 0012 translucent subsurface scattering descriptor.
 *
 * Exposes the r187 subsurface uniform parameters without arbitrary runtime
 * GLSL compilation.
 */
export const SubsurfaceScatteringShader = {
  name: "SubsurfaceScatteringShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    diffuse: { value: new Color(0xffffff) },
    opacity: { value: 1.0 },
    specular: { value: new Color(0x111111) },
    shininess: { value: 30 },
    thicknessMap: { value: null as unknown },
    thicknessColor: { value: new Color(0xffffff) },
    thicknessDistortion: { value: 0.1 },
    thicknessAmbient: { value: 0.0 },
    thicknessAttenuation: { value: 0.1 },
    thicknessPower: { value: 2.0 },
    thicknessScale: { value: 16.0 },
  },
};
