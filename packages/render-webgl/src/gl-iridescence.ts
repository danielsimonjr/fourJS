/**
 * Thin-film Fresnel interference using the Fourier sensitivity fit of Belcour and Barla (2017).
 * Optical path difference is in nanometres. The fitted CIE XYZ functions are normalized and
 * converted to linear Rec. 709. The phase jumps account for reflection at both interfaces.
 * https://belcour.github.io/blog/research/2017/05/01/brdf-thin-film.html
 */
export const IRIDESCENCE_GLSL = `vec3 filmSensitivity(float opd, vec3 shift) {
  vec3 xyz = vec3(0.8465900023, 1.000221894, 1.001122486) * cos(vec3(0.0105620345, 0.01128020258, 0.01387578643) * opd + shift) * exp(-vec3(1.708546957e-07, 3.673308844e-07, 2.61035245e-07) * opd * opd);
  xyz.x += 0.1538683065 * cos(0.01407370677 * opd + shift.x) * exp(-1.787661706e-07 * opd * opd);
  return vec3(dot(xyz, vec3(3.2404542, -1.5371385, -0.4985314)),
              dot(xyz, vec3(-0.969266, 1.8760108, 0.041556)),
              dot(xyz, vec3(0.0556434, -0.2040259, 1.0572252)));
}

vec3 filmReflectance(float filmIOR, float cosView, float thickness, vec3 baseF0) {
  float eta = mix(1.0, filmIOR, smoothstep(0.0, 0.03, thickness));
  float cosFilm = sqrt(max(0.0, 1.0 - (1.0 - cosView * cosView) / (eta * eta)));
  float surfaceAmplitude = (eta - 1.0) / (eta + 1.0);
  float r12 = mix(surfaceAmplitude * surfaceAmplitude, 1.0, pow(1.0 - cosView, 5.0));
  vec3 rootF0 = sqrt(clamp(baseF0, vec3(0.0), vec3(0.9999)));
  vec3 substrate = (vec3(1.0) + rootF0) / (vec3(1.0) - rootF0);
  vec3 amplitude = (substrate - vec3(eta)) / (substrate + vec3(eta));
  vec3 r23 = mix(amplitude * amplitude, vec3(1.0), pow(1.0 - cosFilm, 5.0));
  vec3 product = clamp(r12 * r23, vec3(0.00001), vec3(0.9999));
  vec3 internal = (1.0 - r12) * (1.0 - r12) * r23 / (vec3(1.0) - product);
  vec3 result = vec3(r12) + internal;
  vec3 coefficient = internal - vec3(1.0 - r12);
  vec3 phase = vec3(3.14159265) * (vec3(1.0) + (vec3(1.0) - step(vec3(eta), substrate)));
  float opd = 2.0 * eta * thickness * cosFilm;
  // The two lowest interference orders dominate the visible response.
  for (int order = 1; order <= 2; order++) {
    coefficient *= sqrt(product);
    result += 2.0 * coefficient * filmSensitivity(float(order) * opd, float(order) * phase);
  }
  return max(result, vec3(0.0));
}`;
