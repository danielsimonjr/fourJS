import { createDirectionalBlurEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed 9-tap vertical Gaussian blur shader backed by `@fourjs/render`. */
export const VerticalBlurShader = createTypedShaderDescriptor(
  "VerticalBlurShader",
  {
    tDiffuse: { value: null as unknown },
    v: { value: 1.0 / 512.0 },
  },
  (uniforms) =>
    createDirectionalBlurEffect(
      "vertical",
      readNumberUniform(uniforms, "v", 1.0 / 512.0),
    ),
);
