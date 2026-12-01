const int coords = 1;
float band(float x) {
  return x * float(coords) * 0.25;
}
vec3 palette(vec2 p) {
  float v = band(p.x);
  return vec3(p.x, v, 1.0 - v);
}
vec4 shade(vec2 coords) {
  return vec4(palette(coords), 1.0);
}
