/**
 * GLSL ES 3.0 body of r187 `FXAAShader.js` `ApplyFXAA`, sampling `source` at `vUv`
 * with texel size `1.0 / vec2(textureSize(source, 0))`.
 */
export const FXAA_R187_GLSL = `
const float FXAA_EDGE_STEPS[6] = float[6](1.0, 1.5, 2.0, 2.0, 2.0, 4.0);
const float FXAA_EDGE_GUESS = 8.0;
const vec3 FXAA_LUMA = vec3(0.3, 0.59, 0.11);

float fxaaR187Luma(vec2 uv) {
  return dot(textureLod(source, uv, 0.0).rgb, FXAA_LUMA);
}

float fxaaR187LumaOffset(vec2 texSize, vec2 uv, float uo, float vo) {
  return fxaaR187Luma(uv + texSize * vec2(uo, vo));
}

vec3 fxaaR187(vec2 uv) {
  vec2 texSize = vec2(1.0) / vec2(textureSize(source, 0));
  float m = fxaaR187Luma(uv);
  float n = fxaaR187LumaOffset(texSize, uv, 0.0, 1.0);
  float e = fxaaR187LumaOffset(texSize, uv, 1.0, 0.0);
  float s = fxaaR187LumaOffset(texSize, uv, 0.0, -1.0);
  float w = fxaaR187LumaOffset(texSize, uv, -1.0, 0.0);
  float ne = fxaaR187LumaOffset(texSize, uv, 1.0, 1.0);
  float nw = fxaaR187LumaOffset(texSize, uv, -1.0, 1.0);
  float se = fxaaR187LumaOffset(texSize, uv, 1.0, -1.0);
  float sw = fxaaR187LumaOffset(texSize, uv, -1.0, -1.0);
  float highest = max(max(max(max(n, e), s), w), m);
  float lowest = min(min(min(min(n, e), s), w), m);
  float contrast = highest - lowest;
  float threshold = max(0.0312, 0.063 * highest);
  if (contrast < threshold) return textureLod(source, uv, 0.0).rgb;
  float f = 2.0 * (n + e + s + w);
  f += ne + nw + se + sw;
  f *= 1.0 / 12.0;
  f = abs(f - m);
  f = clamp(f / contrast, 0.0, 1.0);
  float blendFactor = f * f * (3.0 - 2.0 * f);
  float pixelBlend = blendFactor * blendFactor;
  float horizontal = abs(n + s - 2.0 * m) * 2.0 + abs(ne + se - 2.0 * e) + abs(nw + sw - 2.0 * w);
  float vertical = abs(e + w - 2.0 * m) * 2.0 + abs(ne + nw - 2.0 * n) + abs(se + sw - 2.0 * s);
  bool isHorizontal = horizontal >= vertical;
  float pLuminance = isHorizontal ? n : e;
  float nLuminance = isHorizontal ? s : w;
  float pGradient = abs(pLuminance - m);
  float nGradient = abs(nLuminance - m);
  float pixelStep = isHorizontal ? texSize.y : texSize.x;
  float oppositeLuminance;
  float gradient;
  if (pGradient < nGradient) {
    pixelStep = -pixelStep;
    oppositeLuminance = nLuminance;
    gradient = nGradient;
  } else {
    oppositeLuminance = pLuminance;
    gradient = pGradient;
  }
  vec2 uvEdge = uv;
  vec2 edgeStep = isHorizontal ? vec2(texSize.x, 0.0) : vec2(0.0, texSize.y);
  if (isHorizontal) uvEdge.y += pixelStep * 0.5;
  else uvEdge.x += pixelStep * 0.5;
  float edgeLuminance = (m + oppositeLuminance) * 0.5;
  float gradientThreshold = gradient * 0.25;
  vec2 puv = uvEdge + edgeStep * FXAA_EDGE_STEPS[0];
  float pDelta = fxaaR187Luma(puv) - edgeLuminance;
  bool pAtEnd = abs(pDelta) >= gradientThreshold;
  for (int i = 1; i < 6 && !pAtEnd; i++) {
    puv += edgeStep * FXAA_EDGE_STEPS[i];
    pDelta = fxaaR187Luma(puv) - edgeLuminance;
    pAtEnd = abs(pDelta) >= gradientThreshold;
  }
  if (!pAtEnd) puv += edgeStep * FXAA_EDGE_GUESS;
  vec2 nuv = uvEdge - edgeStep * FXAA_EDGE_STEPS[0];
  float nDelta = fxaaR187Luma(nuv) - edgeLuminance;
  bool nAtEnd = abs(nDelta) >= gradientThreshold;
  for (int i = 1; i < 6 && !nAtEnd; i++) {
    nuv -= edgeStep * FXAA_EDGE_STEPS[i];
    nDelta = fxaaR187Luma(nuv) - edgeLuminance;
    nAtEnd = abs(nDelta) >= gradientThreshold;
  }
  if (!nAtEnd) nuv -= edgeStep * FXAA_EDGE_GUESS;
  float pDistance = isHorizontal ? (puv.x - uv.x) : (puv.y - uv.y);
  float nDistance = isHorizontal ? (uv.x - nuv.x) : (uv.y - nuv.y);
  float shortestDistance;
  bool deltaSign;
  if (pDistance <= nDistance) {
    shortestDistance = pDistance;
    deltaSign = pDelta >= 0.0;
  } else {
    shortestDistance = nDistance;
    deltaSign = nDelta >= 0.0;
  }
  float edgeBlend = 0.0;
  if (deltaSign != (m - edgeLuminance >= 0.0)) {
    edgeBlend = 0.5 - shortestDistance / (pDistance + nDistance);
  }
  float finalBlend = max(pixelBlend, edgeBlend);
  if (isHorizontal) uv.y += pixelStep * finalBlend;
  else uv.x += pixelStep * finalBlend;
  return textureLod(source, uv, 0.0).rgb;
}
`;
