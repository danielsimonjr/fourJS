import { Matrix4, Vector2, Vector3 } from "../../math.js";

const MAX_SAMPLES = 65_536;

/** Structured RFC 0012 Poisson disk joint-bilateral denoiser descriptor. */
export const PoissonDenoiseShader = {
  name: "PoissonDenoiseShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    SAMPLES: 16,
    SAMPLE_VECTORS: generatePdSamplePointInitializer(16, 2, 1),
    NORMAL_VECTOR_TYPE: 1,
    DEPTH_VALUE_SOURCE: 0,
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tDiffuse: { value: null as unknown },
    tNormal: { value: null as unknown },
    tDepth: { value: null as unknown },
    tNoise: { value: null as unknown },
    resolution: { value: new Vector2() },
    cameraProjectionMatrixInverse: { value: new Matrix4() },
    lumaPhi: { value: 5.0 },
    depthPhi: { value: 5.0 },
    normalPhi: { value: 5.0 },
    radius: { value: 4.0 },
    index: { value: 0 },
  },
};

/** Returns the original two-argument disk sample vectors for existing callers. */
export function generatePdSamplePointInitializer(
  samples: number,
  rings: number,
): Vector3[];
/** Returns the r187 shader initializer for the specified number of spiral turns and radial exponent. */
export function generatePdSamplePointInitializer(
  samples: number,
  rings: number,
  radiusExponent: number,
): string;
export function generatePdSamplePointInitializer(
  samples: number,
  rings: number,
  radiusExponent?: number,
): string | Vector3[] {
  const count = Math.max(1, samples);
  if (
    !Number.isInteger(samples) ||
    count > MAX_SAMPLES ||
    !Number.isFinite(rings)
  ) {
    throw new RangeError(
      "Poisson sample count and rings must be finite and the sample count bounded",
    );
  }
  if (radiusExponent === undefined) {
    const ringCount = Math.max(1, rings);
    const points: Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const radius = Math.sqrt(t);
      const angle = 2 * Math.PI * ringCount * t;
      points.push(
        new Vector3(
          radius * Math.cos(angle),
          radius * Math.sin(angle),
          Math.exp(-2 * radius * radius),
        ),
      );
    }
    return points;
  }
  if (
    samples < 1 ||
    !Number.isFinite(radiusExponent) ||
    radiusExponent < 0 ||
    !Number.isFinite(2 * Math.PI * rings * count)
  ) {
    throw new RangeError(
      "Poisson initializer requires a positive sample count and finite radius exponent and angles",
    );
  }
  const points = poissonSamples(count, rings, radiusExponent);
  return `vec3[SAMPLES](${points.map(([x, y, radius]) => `vec3(${x}, ${y}, ${radius})`).join(",")})`;
}

function poissonSamples(
  count: number,
  rings: number,
  exponent: number,
): [number, number, number][] {
  const points: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const angle = (2 * Math.PI * rings * i) / count;
    const radius = Math.pow(i / Math.max(1, count - 1), exponent);
    points.push([Math.cos(angle), Math.sin(angle), radius]);
  }
  return points;
}
