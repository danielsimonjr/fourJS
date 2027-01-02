import { createConvolutionEffect, createGaussianKernel } from "@fourjs/render";
import { Vector2 } from "../../math.js";
import {
  createTypedShaderDescriptor,
  readVec2Uniform,
} from "./typed-shader-descriptor.js";

function readKernel(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [1];
  }
  const values: number[] = [];
  for (const entry of raw) {
    values.push(
      typeof entry === "number" && Number.isFinite(entry) ? entry : 0,
    );
  }
  return values;
}

/** Typed 1D separable convolution screen shader backed by `@fourjs/render`. */
export const ConvolutionShader = createTypedShaderDescriptor(
  "ConvolutionShader",
  {
    tDiffuse: { value: null },
    uImageIncrement: { value: new Vector2(0.001953125, 0.0) },
    cKernel: { value: [] as number[] },
  },
  (uniforms) =>
    createConvolutionEffect(
      readKernel(uniforms.cKernel?.value),
      readVec2Uniform(uniforms, "uImageIncrement", [0.001953125, 0.0]),
    ),
  {
    /**
     * Builds a normalised Gaussian kernel for a standard deviation in texels.
     */
    buildKernel(sigma: number): number[] {
      return createGaussianKernel(sigma);
    },
  },
);
