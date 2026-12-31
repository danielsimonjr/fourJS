import { Matrix4, Vector2, Vector3 } from "../../math.js";

/** Structured RFC 0012 Poisson disk joint-bilateral denoiser descriptor. */
export const PoissonDenoiseShader = {
  name: "PoissonDenoiseShader",
  rfc0012ClosedIR: true,
  defines: {
    SAMPLES: 16,
    SAMPLE_VECTORS: "",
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
} as const;

/**
 * Computes deterministic concentric Poisson-disk spiral sample vectors
 * `(x, y, weight)` inside the unit disk for {@link PoissonDenoiseShader}.
 */
export function generatePdSamplePointInitializer(
  samples: number,
  rings: number,
): Vector3[] {
  const count = Math.max(1, Math.floor(samples));
  const ringCount = Math.max(1, rings);
  const points: Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const radius = Math.sqrt(t);
    const angle = 2.0 * Math.PI * ringCount * t;
    const weight = Math.exp(-2.0 * radius * radius);
    points.push(
      new Vector3(radius * Math.cos(angle), radius * Math.sin(angle), weight),
    );
  }
  return points;
}
