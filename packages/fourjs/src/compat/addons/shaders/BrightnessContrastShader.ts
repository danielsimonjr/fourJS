import { createBrightnessContrastEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed brightness and contrast screen shader backed by `@fourjs/render`. */
export const BrightnessContrastShader = createTypedShaderDescriptor(
  "BrightnessContrastShader",
  {
    tDiffuse: { value: null as unknown },
    brightness: { value: 0 },
    contrast: { value: 0 },
  },
  (uniforms) =>
    createBrightnessContrastEffect(
      readNumberUniform(uniforms, "brightness", 0),
      readNumberUniform(uniforms, "contrast", 0),
    ),
);
