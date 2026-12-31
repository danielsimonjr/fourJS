import { createLuminosityHighPassEffect } from "@fourjs/render";
import { Color } from "../../basic.js";
import {
  createTypedShaderDescriptor,
  readColorUniform,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

/** Typed luminance high-pass threshold shader backed by `@fourjs/render`. */
export const LuminosityHighPassShader = createTypedShaderDescriptor(
  "LuminosityHighPassShader",
  {
    tDiffuse: { value: null as unknown },
    luminosityThreshold: { value: 1.0 },
    smoothWidth: { value: 1.0 },
    defaultColor: { value: new Color(0x000000) },
    defaultOpacity: { value: 0.0 },
  },
  (uniforms) => {
    const [r, g, b] = readColorUniform(uniforms, "defaultColor", [0, 0, 0]);
    const a = readNumberUniform(uniforms, "defaultOpacity", 0.0);
    return createLuminosityHighPassEffect(
      readNumberUniform(uniforms, "luminosityThreshold", 1.0),
      readNumberUniform(uniforms, "smoothWidth", 1.0),
      [r, g, b, a],
    );
  },
);
