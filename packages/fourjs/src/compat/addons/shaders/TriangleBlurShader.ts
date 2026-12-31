import { createTriangleBlurEffect } from "@fourjs/render";
import { Vector2 } from "../../math.js";
import {
  createTypedShaderDescriptor,
  readVec2Uniform,
} from "./typed-shader-descriptor.js";

/** Typed 21-tap jittered triangle-blur shader backed by `@fourjs/render`. */
export const TriangleBlurShader = createTypedShaderDescriptor(
  "TriangleBlurShader",
  {
    texture: { value: null as unknown },
    delta: { value: new Vector2(1, 1) },
  },
  (uniforms) =>
    createTriangleBlurEffect(readVec2Uniform(uniforms, "delta", [1, 1])),
);
