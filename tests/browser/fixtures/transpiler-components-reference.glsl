// Equivalent scalar expressions for the r187 WGSL encoder, which emits vector swizzle writes verbatim.
vec4 shade(vec2 uv) {
  float blue = 0.125 + uv.x * 0.25;
  if (uv.x > 0.5) { blue = 0.5; }
  return vec4(uv.y * 0.75, uv.y, blue, 1.0);
}
