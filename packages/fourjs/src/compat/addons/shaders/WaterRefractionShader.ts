import { Color } from "../../basic.js";
import { Matrix4 } from "../../math.js";

/** Structured RFC 0012 planar water refraction descriptor (`WaterRefractionShader`). */
export const WaterRefractionShader = {
  name: "WaterRefractionShader",
  rfc0012ClosedIR: true,
  uniforms: {
    color: { value: new Color(0xffffff) },
    time: { value: 0 },
    tDiffuse: { value: null as unknown },
    tDudv: { value: null as unknown },
    textureMatrix: { value: new Matrix4() },
  },
} as const;
