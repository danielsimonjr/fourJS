import { createColorifyEffect } from "@fourjs/render";
import { Color } from "../../basic.js";
import {
  createTypedShaderDescriptor,
  readColorUniform,
} from "./typed-shader-descriptor.js";

/** Typed luminance color-tint screen shader backed by `@fourjs/render`. */
export const ColorifyShader = createTypedShaderDescriptor(
  "ColorifyShader",
  {
    tDiffuse: { value: null as unknown },
    color: { value: new Color(0xffffff) },
  },
  (uniforms) =>
    createColorifyEffect(readColorUniform(uniforms, "color", [1, 1, 1])),
);
