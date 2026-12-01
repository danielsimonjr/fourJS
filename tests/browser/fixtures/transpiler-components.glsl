vec4 shade(vec2 uv) {
  vec4 color = vec4(uv, 0.125, 1.0);
  color.yx = color.xy;
  color.rg *= vec2(0.75, 0.25);
  color.b += color.g;
  if (uv.x > 0.5) { color.b = 0.5; }
  return vec4(color.x, uv.y, color.b, color.w);
}
