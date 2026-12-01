vec4 shade(vec2 uv) {
  float count = 0.0;
  for (int i = 0; i < 6 && float(i) < uv.y * 6.0 && count < 4.0; ++i) {
    if (float(i) == 2.0) { continue; }
    count += 1.0;
  }
  return vec4(count * 0.25, uv.y, 0.5, 1.0);
}
