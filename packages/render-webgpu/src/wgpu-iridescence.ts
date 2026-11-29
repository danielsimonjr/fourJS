/**
 * Thin-film Fresnel interference using the Fourier sensitivity fit of Belcour and Barla (2017).
 * Optical path difference is in nanometres. The fitted CIE XYZ functions are normalized and
 * converted to linear Rec. 709. The phase jumps account for reflection at both interfaces.
 * https://belcour.github.io/blog/research/2017/05/01/brdf-thin-film.html
 */
export const IRIDESCENCE_WGSL = `fn filmSensitivity(opd: f32, shift: vec3<f32>) -> vec3<f32> {
  var xyz = vec3<f32>(0.8465900023, 1.000221894, 1.001122486) * cos(vec3<f32>(0.0105620345, 0.01128020258, 0.01387578643) * opd + shift) * exp(-vec3<f32>(1.708546957e-07, 3.673308844e-07, 2.61035245e-07) * opd * opd);
  xyz.x += 0.1538683065 * cos(0.01407370677 * opd + shift.x) * exp(-1.787661706e-07 * opd * opd);
  return vec3<f32>(dot(xyz, vec3<f32>(3.2404542, -1.5371385, -0.4985314)),
              dot(xyz, vec3<f32>(-0.969266, 1.8760108, 0.041556)),
              dot(xyz, vec3<f32>(0.0556434, -0.2040259, 1.0572252)));
}

fn filmReflectance(filmIOR: f32, cosView: f32, thickness: f32, baseF0: vec3<f32>) -> vec3<f32> {
  let eta = mix(1.0, filmIOR, smoothstep(0.0, 0.03, thickness));
  let cosFilm = sqrt(max(0.0, 1.0 - (1.0 - cosView * cosView) / (eta * eta)));
  let surfaceAmplitude = (eta - 1.0) / (eta + 1.0);
  let r12 = mix(surfaceAmplitude * surfaceAmplitude, 1.0, pow(1.0 - cosView, 5.0));
  let rootF0 = sqrt(clamp(baseF0, vec3<f32>(0.0), vec3<f32>(0.9999)));
  let substrate = (vec3<f32>(1.0) + rootF0) / (vec3<f32>(1.0) - rootF0);
  let amplitude = (substrate - vec3<f32>(eta)) / (substrate + vec3<f32>(eta));
  let r23 = mix(amplitude * amplitude, vec3<f32>(1.0), pow(1.0 - cosFilm, 5.0));
  let product = clamp(r12 * r23, vec3<f32>(0.00001), vec3<f32>(0.9999));
  let internal = (1.0 - r12) * (1.0 - r12) * r23 / (vec3<f32>(1.0) - product);
  var result = vec3<f32>(r12) + internal;
  var coefficient = internal - vec3<f32>(1.0 - r12);
  let phase = vec3<f32>(3.14159265) * (vec3<f32>(1.0) + (vec3<f32>(1.0) - step(vec3<f32>(eta), substrate)));
  let opd = 2.0 * eta * thickness * cosFilm;
  // The two lowest interference orders dominate the visible response.
  for (var order = 1; order <= 2; order++) {
    coefficient *= sqrt(product);
    result += 2.0 * coefficient * filmSensitivity(f32(order) * opd, f32(order) * phase);
  }
  return max(result, vec3<f32>(0.0));
}`;
