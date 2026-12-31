import { createColorCorrectionEffect } from "@fourjs/render";
import { Vector3 } from "../../math.js";
import {
  createTypedShaderDescriptor,
  readVec3Uniform,
} from "./typed-shader-descriptor.js";

/** Typed per-channel RGB color-correction screen shader backed by `@fourjs/render`. */
export const ColorCorrectionShader = createTypedShaderDescriptor(
  "ColorCorrectionShader",
  {
    tDiffuse: { value: null as unknown },
    powRGB: { value: new Vector3(2, 2, 2) },
    mulRGB: { value: new Vector3(1, 1, 1) },
    addRGB: { value: new Vector3(0, 0, 0) },
  },
  (uniforms) =>
    createColorCorrectionEffect(
      readVec3Uniform(uniforms, "powRGB", [2, 2, 2]),
      readVec3Uniform(uniforms, "mulRGB", [1, 1, 1]),
      readVec3Uniform(uniforms, "addRGB", [0, 0, 0]),
    ),
);
