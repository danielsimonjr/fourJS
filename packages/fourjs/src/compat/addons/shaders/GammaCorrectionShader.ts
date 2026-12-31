import { OUTPUT_TRANSFORM_EFFECT } from "@fourjs/render";
import { createTypedShaderDescriptor } from "./typed-shader-descriptor.js";

/** Typed linear-to-sRGB gamma correction shader backed by `@fourjs/render`. */
export const GammaCorrectionShader = createTypedShaderDescriptor(
  "GammaCorrectionShader",
  {
    tDiffuse: { value: null as unknown },
  },
  () => OUTPUT_TRANSFORM_EFFECT,
);
