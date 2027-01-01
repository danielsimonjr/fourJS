import { Color } from "../../basic.js";
import { Vector3 } from "../../math.js";

/** Structured RFC 0012 cel/toon lighting descriptor (`ToonShader1`). */
export const ToonShader1 = {
  name: "ToonShader1" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    uDirLightPos: { value: new Vector3() },
    uDirLightColor: { value: new Color(0xeeeeee) },
    uAmbientLightColor: { value: new Color(0x050505) },
    uBaseColor: { value: new Color(0xffffff) },
  },
};

/** Structured RFC 0012 multi-band toon descriptor (`ToonShader2`). */
export const ToonShader2 = {
  name: "ToonShader2" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    uDirLightPos: { value: new Vector3() },
    uDirLightColor: { value: new Color(0xeeeeee) },
    uAmbientLightColor: { value: new Color(0x050505) },
    uBaseColor: { value: new Color(0xeeeeee) },
    uLineColor1: { value: new Color(0x808080) },
    uLineColor2: { value: new Color(0x000000) },
    uLineColor3: { value: new Color(0x000000) },
    uLineColor4: { value: new Color(0x000000) },
  },
};

/** Structured RFC 0012 cross-hatched toon descriptor (`ToonShaderHatching`). */
export const ToonShaderHatching = {
  name: "ToonShaderHatching" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    uDirLightPos: { value: new Vector3() },
    uDirLightColor: { value: new Color(0xeeeeee) },
    uAmbientLightColor: { value: new Color(0x050505) },
    uBaseColor: { value: new Color(0xffffff) },
    uLineColor1: { value: new Color(0x000000) },
    uLineColor2: { value: new Color(0x000000) },
    uLineColor3: { value: new Color(0x000000) },
    uLineColor4: { value: new Color(0x000000) },
  },
};

/** Structured RFC 0012 polka-dot halftone toon descriptor (`ToonShaderDotted`). */
export const ToonShaderDotted = {
  name: "ToonShaderDotted" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    uDirLightPos: { value: new Vector3() },
    uDirLightColor: { value: new Color(0xeeeeee) },
    uAmbientLightColor: { value: new Color(0x050505) },
    uBaseColor: { value: new Color(0xffffff) },
    uLineColor1: { value: new Color(0x000000) },
  },
};
