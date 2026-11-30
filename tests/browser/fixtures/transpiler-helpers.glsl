float curve(float x) {
  float t = clamp(x, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
vec3 palette(vec2 p) {
  float band = curve(p.y);
  return vec3(curve(p.x), band, 1.0 - band);
}
vec4 shade(vec2 uv) {
  return vec4(palette(uv), 1.0);
}
