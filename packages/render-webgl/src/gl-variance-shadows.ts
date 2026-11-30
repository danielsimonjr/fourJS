import { setVarianceReceiver } from "./gl-variance-registry.js";

const moments = `uniform vec3 varianceFilter;
float filteredShadowVisibility(vec2 uv, vec2 stepSize, vec2 lo, vec2 hi, float receiver) {
  int radius = int(varianceFilter.x);
  vec2 moments = vec2(0.0);
  for (int y = -radius; y <= radius; ++y) {
    for (int x = -radius; x <= radius; ++x) {
      float weight = float((radius + 1 - abs(x)) * (radius + 1 - abs(y)));
      vec2 tap = clamp(uv + vec2(x, y) * stepSize, lo, hi);
      float depth = textureLod(shadowMap, tap, 0.0).r;
      moments += weight * vec2(depth, depth * depth);
    }
  }
  float axisWeight = float((radius + 1) * (radius + 1));
  moments /= axisWeight * axisWeight;
  if (receiver <= moments.x) return 1.0;
  float variance = max(moments.y - moments.x * moments.x, varianceFilter.y);
  float delta = receiver - moments.x;
  float bound = variance / (variance + delta * delta);
  return clamp((bound - varianceFilter.z) / (1.0 - varianceFilter.z), 0.0, 1.0);
}`;

/** Enables scene-selectable variance shadow maps on subsequently initialized WebGL renderers. */
export function registerGlVarianceShadows(): void {
  const disabled = new Float32Array(3);
  setVarianceReceiver({
    bind(gl, program, atlas) {
      const location = gl.getUniformLocation(program, "varianceFilter");
      return (lights) => {
        atlas?.(lights);
        if (location)
          gl.uniform3fv(location, lights.varianceShadows ?? disabled);
      };
    },
    shader: (source) =>
      source
        .replace(
          "uniform sampler2D shadowMap;",
          (match) => match + "\n" + moments,
        )
        .replace(
          "float receiver = c.z - shadowBias;",
          (match) =>
            match +
            `
  if (varianceFilter.x > 0.0) return filteredShadowVisibility(c.xy, vec2(shadowTexelSize), vec2(0.0), vec2(1.0), receiver);`,
        )
        .replace(
          "vec2 base = origin + uv / grid;",
          (match) =>
            match +
            `
  if (varianceFilter.x > 0.0) return filteredShadowVisibility(base, texel, lo, hi, receiver);`,
        ),
  });
}
