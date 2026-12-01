/** Column-major RGB transforms shared by typed graph and stock output operators. @internal */
export const filmicMatrices = {
  acesInput: [
    [0.59719, 0.076, 0.0284],
    [0.35458, 0.90834, 0.13383],
    [0.04823, 0.01566, 0.83777],
  ],
  acesOutput: [
    [1.60475, -0.10208, -0.00327],
    [-0.53108, 1.10813, -0.07276],
    [-0.07367, -0.00605, 1.07602],
  ],
  to2020: [
    [0.6274, 0.0691, 0.0164],
    [0.3293, 0.9195, 0.088],
    [0.0433, 0.0113, 0.8956],
  ],
  toSRGB: [
    [1.6605, -0.1246, -0.0182],
    [-0.5876, 1.1329, -0.1006],
    [-0.0728, -0.0083, 1.1187],
  ],
  inset: [
    [0.8566271533, 0.1373189729, 0.111898213],
    [0.0951212405, 0.7612419906, 0.0767994186],
    [0.0482516061, 0.1014390365, 0.8113023684],
  ],
  outset: [
    [1.1271005818, -0.1413297635, -0.1413297635],
    [-0.1106066431, 1.1578237022, -0.1106066431],
    [-0.0164939387, -0.0164939387, 1.2519364066],
  ],
} as const;

/** Emits the r187 linear-sRGB ACES filmic fit and AgX display transform shared by the GPU backends. */
export function filmicToneShader(language: "glsl" | "wgsl"): string {
  const gl = language === "glsl",
    vec = gl ? "vec3" : "vec3f",
    mat = gl ? "mat3" : "mat3x3f";
  const local = gl ? "vec3" : "var";
  const matrix = (columns: readonly (readonly number[])[]) =>
    mat +
    "(" +
    columns.map((column) => vec + "(" + column.join(",") + ")").join(",") +
    ")";
  return `${gl ? "vec3 filmicTone(vec3 color, float op)" : "fn filmicTone(color:vec3f, op:f32)->vec3f"} {
    ${local} v = color;
    if(op == 6.0) {
      v = ${matrix(filmicMatrices.acesInput)} * (v / 0.6);
      v = (v*(v+0.0245786)-0.000090537)/(v*(0.983729*v+0.4329510)+0.238081);
      v = ${matrix(filmicMatrices.acesOutput)} * v;
    } else if(op == 7.0) {
      v = ${matrix(filmicMatrices.inset)} * (${matrix(filmicMatrices.to2020)} * v);
      v = clamp((log2(max(v,${vec}(1e-10)))+12.47393)/16.499999,${vec}(0.0),${vec}(1.0));
      ${local} x2 = v*v;
      ${local} x4 = x2*x2;
      v = 15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+0.4298*x2+0.1191*v-0.00232;
      v = ${matrix(filmicMatrices.outset)} * v;
      v = ${matrix(filmicMatrices.toSRGB)} * pow(max(v,${vec}(0.0)),${vec}(2.2));
    }
    return clamp(v,${vec}(0.0),${vec}(1.0));
  }`;
}
