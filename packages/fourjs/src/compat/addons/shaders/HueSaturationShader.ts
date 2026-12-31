import { createHueSaturationEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed hue rotation and saturation screen shader backed by `@fourjs/render`. */
export const HueSaturationShader = createTypedShaderDescriptor(
  "HueSaturationShader",
  {
    tDiffuse: { value: null as unknown },
    hue: { value: 0 },
    saturation: { value: 0 },
  },
  (uniforms) =>
    createHueSaturationEffect(
      readNumberUniform(uniforms, "hue", 0),
      readNumberUniform(uniforms, "saturation", 0),
    ),
);
