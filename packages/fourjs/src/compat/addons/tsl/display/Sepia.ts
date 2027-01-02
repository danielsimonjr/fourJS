import { dot, vec3, vec4, type TslNode } from "../../../tsl.js";

/** Apply the sepia transform to RGB and preserve the input alpha. */
export function sepia(color: TslNode): TslNode {
  const rgb = color.rgb;
  return vec4(
    dot(rgb, vec3(0.393, 0.769, 0.189)),
    dot(rgb, vec3(0.349, 0.686, 0.168)),
    dot(rgb, vec3(0.272, 0.534, 0.131)),
    color.a,
  );
}
