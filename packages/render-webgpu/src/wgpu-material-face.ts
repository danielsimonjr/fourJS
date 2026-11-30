/** Triangle rasterization state shared by material color, ID and caster pipelines. */
export function wgpuPrimitive(
  topology: "triangle-list" | "line-list" | "point-list",
  face = 0,
) {
  if (!face || topology !== "triangle-list") return { topology };
  return {
    topology,
    frontFace: face >= 3 ? "cw" : "ccw",
    cullMode: ["none", "back", "front"][face % 3],
  };
}
