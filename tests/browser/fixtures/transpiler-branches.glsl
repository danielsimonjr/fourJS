vec4 palette(vec2 uv) {
  if (uv.y >= 0.5 && uv.x > 0.2) {
    float green = uv.y > 0.7 ? 1.0 : 0.5;
    return vec4(0.0,green,0.0,1.0);
  } else if (uv.x < 0.2) {
    return vec4(0.0,0.0,1.0,1.0);
  }
  return vec4(1.0,0.0,0.0,1.0);
}
vec4 shade(vec2 uv) { return palette(uv); }
