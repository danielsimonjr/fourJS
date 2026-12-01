uniform float limit;
const int MAX_TAPS = 6;
vec4 march(vec2 uv, float samples) {
  float total = 0.0;
  float remaining = samples + uv.x * 2.0;
  for(float i = 0.0; i < min(remaining, float(MAX_TAPS)); i++) {
    total += 1.0;
    remaining -= 0.5;
  }
  float down = 0.0;
  for(float j = 4.0; j >= max(-2.0, samples - 2.0 + uv.x); j -= 2.0) {
    down += 1.0;
  }
  float stride = 0.0;
  for(float k = 0.0; k <= min(4.0, samples) && k < uv.x * 12.0; k += 2.0) {
    if(k == 2.0) {continue;}
    stride += 1.0;
  }
  return vec4(total / 8.0, down / 4.0, stride / 2.0, 1.0);
}
vec4 shade(vec2 pixel) { return march(pixel, limit); }
