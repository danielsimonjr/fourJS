import { createKaleidoscopeEffect } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed kaleidoscope angular-reflection shader backed by `@fourjs/render`. */
export const KaleidoShader = createTypedShaderDescriptor(
  "KaleidoShader",
  {
    tDiffuse: { value: null as unknown },
    sides: { value: 6.0 },
    angle: { value: 0.0 },
  },
  (uniforms) =>
    createKaleidoscopeEffect(
      readNumberUniform(uniforms, "sides", 6.0),
      readNumberUniform(uniforms, "angle", 0.0),
    ),
);
