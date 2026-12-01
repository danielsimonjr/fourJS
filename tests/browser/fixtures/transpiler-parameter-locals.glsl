vec2 rescale(in vec2 p, float strength) {
  strength += 0.25;
  if (p.x > 0.5) { p *= strength; } else { p += vec2(0.125); }
  return p;
}
vec4 shade(vec2 uv) {
  vec2 scaled = rescale(uv, 0.25);
  return vec4(scaled.x, uv.y, scaled.y, uv.x);
}
