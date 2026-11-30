float waveAt(vec2 uv) {
  return cos(uv.y * 2.0) * 0.25 + 0.5;
}
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord.xy / iResolution.xy;
  float wave = waveAt(uv);
  fragColor = vec4(uv, wave, 1.0);
}
