uniform float phase;
void mainImage(out vec4 color, in vec2 pixel) {
  float x = floor(pixel.x) / 4.0;
  color = vec4(x, phase, 1.0 - x, 1.0);
  if (x == 0.0) return;
  if (x < phase) {
    color = vec4(phase, x, 0.0, 1.0);
    return;
  }
  color = vec4(0.0, x, phase, 1.0);
}
