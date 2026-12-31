import { createTiltShiftEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed vertical tilt-shift blur shader backed by `@fourjs/render`. */
export const VerticalTiltShiftShader = createTypedShaderDescriptor(
  "VerticalTiltShiftShader",
  {
    tDiffuse: { value: null as unknown },
    v: { value: 1.0 / 512.0 },
    r: { value: 0.35 },
  },
  (uniforms) =>
    createTiltShiftEffect(
      "vertical",
      readNumberUniform(uniforms, "v", 1.0 / 512.0),
      readNumberUniform(uniforms, "r", 0.35),
    ),
);
