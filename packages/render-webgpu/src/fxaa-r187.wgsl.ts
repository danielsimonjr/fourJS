/** WGSL body of r187 `FXAAShader.js`, sampling `sourceTexture` at `uv`. */
export const FXAA_R187_WGSL = `
const FXAA_EDGE_STEPS: array<f32, 6> = array<f32, 6>(1.0, 1.5, 2.0, 2.0, 2.0, 4.0);
const FXAA_EDGE_GUESS: f32 = 8.0;
const FXAA_LUMA: vec3<f32> = vec3<f32>(0.3, 0.59, 0.11);

fn fxaaR187Luma(uv: vec2<f32>) -> f32 {
  return dot(textureSampleLevel(sourceTexture, sourceSampler, uv, 0.0).rgb, FXAA_LUMA);
}

fn fxaaR187LumaOffset(texSize: vec2<f32>, uv: vec2<f32>, uo: f32, vo: f32) -> f32 {
  return fxaaR187Luma(uv + texSize * vec2<f32>(uo, vo));
}

fn fxaaR187(uv: vec2<f32>) -> vec3<f32> {
  let texSize = vec2<f32>(1.0) / vec2<f32>(textureDimensions(sourceTexture));
  let m = fxaaR187Luma(uv);
  let n = fxaaR187LumaOffset(texSize, uv, 0.0, 1.0);
  let e = fxaaR187LumaOffset(texSize, uv, 1.0, 0.0);
  let s = fxaaR187LumaOffset(texSize, uv, 0.0, -1.0);
  let w = fxaaR187LumaOffset(texSize, uv, -1.0, 0.0);
  let ne = fxaaR187LumaOffset(texSize, uv, 1.0, 1.0);
  let nw = fxaaR187LumaOffset(texSize, uv, -1.0, 1.0);
  let se = fxaaR187LumaOffset(texSize, uv, 1.0, -1.0);
  let sw = fxaaR187LumaOffset(texSize, uv, -1.0, -1.0);
  let highest = max(max(max(max(n, e), s), w), m);
  let lowest = min(min(min(min(n, e), s), w), m);
  let contrast = highest - lowest;
  let threshold = max(0.0312, 0.063 * highest);
  if (contrast < threshold) {
    return textureSampleLevel(sourceTexture, sourceSampler, uv, 0.0).rgb;
  }
  var f = 2.0 * (n + e + s + w);
  f += ne + nw + se + sw;
  f *= 1.0 / 12.0;
  f = abs(f - m);
  f = clamp(f / contrast, 0.0, 1.0);
  let blendFactor = f * f * (3.0 - 2.0 * f);
  let pixelBlend = blendFactor * blendFactor;
  let horizontal = abs(n + s - 2.0 * m) * 2.0 + abs(ne + se - 2.0 * e) + abs(nw + sw - 2.0 * w);
  let vertical = abs(e + w - 2.0 * m) * 2.0 + abs(ne + nw - 2.0 * n) + abs(se + sw - 2.0 * s);
  let isHorizontal = horizontal >= vertical;
  let pLuminance = select(e, n, isHorizontal);
  let nLuminance = select(w, s, isHorizontal);
  let pGradient = abs(pLuminance - m);
  let nGradient = abs(nLuminance - m);
  var pixelStep = select(texSize.x, texSize.y, !isHorizontal);
  var oppositeLuminance: f32;
  var gradient: f32;
  if (pGradient < nGradient) {
    pixelStep = -pixelStep;
    oppositeLuminance = nLuminance;
    gradient = nGradient;
  } else {
    oppositeLuminance = pLuminance;
    gradient = pGradient;
  }
  var uvEdge = uv;
  let edgeStep = select(vec2<f32>(0.0, texSize.y), vec2<f32>(texSize.x, 0.0), isHorizontal);
  if (isHorizontal) { uvEdge.y += pixelStep * 0.5; } else { uvEdge.x += pixelStep * 0.5; }
  let edgeLuminance = (m + oppositeLuminance) * 0.5;
  let gradientThreshold = gradient * 0.25;
  var puv = uvEdge + edgeStep * FXAA_EDGE_STEPS[0];
  var pDelta = fxaaR187Luma(puv) - edgeLuminance;
  var pAtEnd = abs(pDelta) >= gradientThreshold;
  for (var i: i32 = 1; i < 6 && !pAtEnd; i++) {
    puv += edgeStep * FXAA_EDGE_STEPS[i];
    pDelta = fxaaR187Luma(puv) - edgeLuminance;
    pAtEnd = abs(pDelta) >= gradientThreshold;
  }
  if (!pAtEnd) { puv += edgeStep * FXAA_EDGE_GUESS; }
  var nuv = uvEdge - edgeStep * FXAA_EDGE_STEPS[0];
  var nDelta = fxaaR187Luma(nuv) - edgeLuminance;
  var nAtEnd = abs(nDelta) >= gradientThreshold;
  for (var j: i32 = 1; j < 6 && !nAtEnd; j++) {
    nuv -= edgeStep * FXAA_EDGE_STEPS[j];
    nDelta = fxaaR187Luma(nuv) - edgeLuminance;
    nAtEnd = abs(nDelta) >= gradientThreshold;
  }
  if (!nAtEnd) { nuv -= edgeStep * FXAA_EDGE_GUESS; }
  let pDistance = select(puv.y - uv.y, puv.x - uv.x, isHorizontal);
  let nDistance = select(uv.y - nuv.y, uv.x - nuv.x, isHorizontal);
  var shortestDistance: f32;
  var deltaSign: bool;
  if (pDistance <= nDistance) {
    shortestDistance = pDistance;
    deltaSign = pDelta >= 0.0;
  } else {
    shortestDistance = nDistance;
    deltaSign = nDelta >= 0.0;
  }
  var edgeBlend: f32 = 0.0;
  if (deltaSign != (m - edgeLuminance >= 0.0)) {
    edgeBlend = 0.5 - shortestDistance / (pDistance + nDistance);
  }
  let finalBlend = max(pixelBlend, edgeBlend);
  var outUv = uv;
  if (isHorizontal) { outUv.y += pixelStep * finalBlend; } else { outUv.x += pixelStep * finalBlend; }
  return textureSampleLevel(sourceTexture, sourceSampler, outUv, 0.0).rgb;
}
`;
