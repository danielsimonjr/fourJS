import { createMirrorEffect, type MirrorSide } from "@fourjs/render";
import {
  createTypedShaderDescriptor,
  readNumberUniform,
} from "./typed-shader-descriptor.js";

const MIRROR_SIDES: readonly MirrorSide[] = ["left", "right", "top", "bottom"];

/** Typed mirror-reflection screen shader backed by `@fourjs/render`. */
export const MirrorShader = createTypedShaderDescriptor(
  "MirrorShader",
  {
    tDiffuse: { value: null as unknown },
    side: { value: 1 },
  },
  (uniforms) => {
    const index = Math.trunc(readNumberUniform(uniforms, "side", 1));
    const side = MIRROR_SIDES[index] ?? "right";
    return createMirrorEffect(side);
  },
);
