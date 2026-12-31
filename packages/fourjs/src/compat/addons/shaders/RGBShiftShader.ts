import { createRgbShiftEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed RGB chromatic-shift screen shader backed by `@fourjs/render`. */
export const RGBShiftShader = createTypedShaderDescriptor(
  "RGBShiftShader",
  {
    tDiffuse: { value: null as unknown },
    amount: { value: 0.005 },
    angle: { value: 0.0 },
  },
  (uniforms) =>
    createRgbShiftEffect(
      readNumberUniform(uniforms, "amount", 0.005),
      readNumberUniform(uniforms, "angle", 0.0),
    ),
);
