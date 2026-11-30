vec4 shade(vec2 uv) {
  vec3 pigment = vec3(0.125,0.0,0.0);
  float gain = 1.0;
  if (uv.x > 0.25) {
    if (uv.y > 0.5) {
      pigment = vec3(0.0,1.0,0.0);
    } else {
      pigment = vec3(1.0,0.0,0.0);
      gain = 0.5;
    }
  }
  return vec4(pigment * gain,1.0);
}
