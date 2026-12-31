import {
  createMipDepthOfFieldEffect,
  type Texture as NativeTexture,
} from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
  resolveNativeTexture,
} from "./typed-shader-descriptor.js";

function isNative2DTexture(value: unknown): value is NativeTexture {
  return (
    typeof value === "object" &&
    value !== null &&
    "dimension" in value &&
    (value as { dimension: unknown }).dimension === "2d"
  );
}

/** Typed mipmap depth-of-field screen shader backed by `@fourjs/render`. */
export const DOFMipMapShader = createTypedShaderDescriptor(
  "DOFMipMapShader",
  {
    tColor: { value: null as unknown },
    tDepth: { value: null as unknown },
    focus: { value: 1.0 },
    maxblur: { value: 1.0 },
  },
  (uniforms) => {
    const colorTex = resolveNativeTexture(uniforms.tColor?.value);
    if (!isNative2DTexture(colorTex)) {
      throw new RangeError(
        "DOFMipMapShader requires a native 2D texture in uniforms.tColor.value.",
      );
    }
    return createMipDepthOfFieldEffect(
      colorTex,
      readNumberUniform(uniforms, "focus", 1.0),
      readNumberUniform(uniforms, "maxblur", 1.0),
    );
  },
);
