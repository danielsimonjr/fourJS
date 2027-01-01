import { Vector2 } from "../../math.js";
import { createTypedShaderDescriptor } from "./typed-shader-descriptor.js";

/** Typed FXAA screen-space antialiasing shader backed by `@fourjs/render`. */
export const FXAAShader = createTypedShaderDescriptor(
  "FXAAShader",
  {
    tDiffuse: { value: null },
    resolution: { value: new Vector2(1 / 1024, 1 / 512) },
  },
  () => ({ kind: "fxaa", variant: "r187" }),
);
