void plant(out float x) {
  x = 0.25;
}
void grow(inout float z, in float delta) {
  z += delta;
}
void split(in vec2 point, out float low, out float high) {
  low = point.x * 0.5;
  high = 1.0 - low;
}
vec4 shade(vec2 uv) {
  float y;
  plant(y);
  float z = 0.5;
  grow(z, 0.25);
  vec2 halves;
  split(uv, halves.x, halves.y);
  return vec4(y, z, halves.x * uv.y + halves.y * uv.x, 1.0);
}
