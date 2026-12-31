import { createExposureEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed linear exposure screen shader backed by `@fourjs/render`. */
export const ExposureShader = createTypedShaderDescriptor(
  "ExposureShader",
  {
    tDiffuse: { value: null as unknown },
    exposure: { value: 1.0 },
  },
  (uniforms) =>
    createExposureEffect(readNumberUniform(uniforms, "exposure", 1.0)),
);
