import { createDirectionalBlurEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed 9-tap horizontal Gaussian blur shader backed by `@fourjs/render`. */
export const HorizontalBlurShader = createTypedShaderDescriptor(
  "HorizontalBlurShader",
  {
    tDiffuse: { value: null as unknown },
    h: { value: 1.0 / 512.0 },
  },
  (uniforms) =>
    createDirectionalBlurEffect(
      "horizontal",
      readNumberUniform(uniforms, "h", 1.0 / 512.0),
    ),
);
