// The two rows exercise different sides of the smooth transition.
vec4 shade(vec2 uv) {
  float blend = smoothstep(0.1, 0.9, uv.y);
  vec2 ramp = vec2(uv.x, blend);
  float wave = cos(uv.y * 2.0) * 0.25 + 0.5;
  return vec4(ramp, wave, 1.0);
}
