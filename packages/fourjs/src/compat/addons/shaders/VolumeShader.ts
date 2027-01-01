import { Vector2, Vector3 } from "../../math.js";

/** Structured RFC 0012 3D volume raymarching descriptor (`VolumeRenderShader1`). */
export const VolumeRenderShader1 = {
  name: "VolumeRenderShader1" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    u_size: { value: new Vector3(1, 1, 1) },
    u_renderstyle: { value: 0 },
    u_renderthreshold: { value: 0.5 },
    u_clim: { value: new Vector2(1, 1) },
    u_data: { value: null as unknown },
    u_cmdata: { value: null as unknown },
  },
};
