vec4 shade(vec2 uv) {
  vec2 incident = normalize(vec2(uv.x - 0.5, -0.75));
  vec2 normal = faceforward(vec2(0.0, 1.0), incident, vec2(0.0, 1.0));
  vec2 ray = refract(incident, normal, 0.75);
  float scale = inversesqrt(2.0 + uv.x);
  return vec4(ray.x * scale + 0.5, uv.y, normal.y * 0.75, 1.0);
}
