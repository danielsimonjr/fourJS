uniform float cap;
float weight(vec2 pos, float bound) {
  float t = 0.;
  for (float i = 0.; i < min(bound, 3.); i++) {
    if (pos.x < .5 && i >= 1.) continue;
    t += .0625;
  }
  return t;
}
float bend(vec2 p) {
  vec2 incoming = normalize(vec2(p.x - .5, -.75));
  vec2 axis = vec2(0., 1.);
  vec2 normal = faceforward(axis, incoming, axis);
  vec2 ray = refract(incoming, normal, .75);
  return .5 + ray.x * inversesqrt(2. + p.x) + ray.y * .125;
}
void mainImage(out vec4 color, in vec2 fragCoord) {
  vec2 p = fragCoord / iResolution;
  vec2 swapped = p;
  swapped.xy = p.yx;
  float base = texture2D(iChannel0, p).r;
  float coarse = textureLod(iChannel0, p, 1.).r;
  float biased = texture(iChannel0, p, 1.).r;
  float grad = textureGrad(iChannel0, p, dFdx(p), dFdy(p)).r;
  color = vec4(
    base * .5 + weight(p, cap), coarse, biased * .5 + iTime * .125,
    grad * .25 + swapped.x * .25 + bend(p) * .25
  );
}
