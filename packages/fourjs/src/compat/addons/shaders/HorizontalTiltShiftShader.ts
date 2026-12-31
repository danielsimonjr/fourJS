import { createTiltShiftEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed horizontal tilt-shift blur shader backed by `@fourjs/render`. */
export const HorizontalTiltShiftShader = createTypedShaderDescriptor(
  "HorizontalTiltShiftShader",
  {
    tDiffuse: { value: null as unknown },
    h: { value: 1.0 / 512.0 },
    r: { value: 0.35 },
  },
  (uniforms) =>
    createTiltShiftEffect(
      "horizontal",
      readNumberUniform(uniforms, "h", 1.0 / 512.0),
      readNumberUniform(uniforms, "r", 0.35),
    ),
);
