import { forwardFogZ } from "./camera-depth.js";
/** Byte offset of the per-view fog parameters in each 256-byte draw block. */
export const FOG_OFFSET = 240;

/** Size of a color draw binding that includes per-view fog. */
export const FOG_BINDING_BYTES = FOG_OFFSET + 16;

/** Extends a color shader's draw block and preserves its entry-point discard and alpha. */
export function withSceneFog(source: string): string {
  // Shaded pipelines already bind per-view lighting. Four spare scalar lanes
  // keep fog independent of standard materials' extensible draw ABI.
  if (source.includes("var<uniform> lights :")) {
    return fogFragmentEntry(
      source,
      "vec4<f32>(lights.ambientColor.w,lights.lightDirection.w,lights.lightColor.w,lights.cameraPosition.w)",
    );
  }
  const struct = /struct (Draw|Sprite|Particle)Uniforms \{([\s\S]*?)\n\};/.exec(
    source,
  );
  if (!struct) throw new Error("Color shader has no draw uniform block");
  const originalBytes = struct[1] === "Sprite" ? 144 : 192;
  const spare =
    FOG_OFFSET -
    originalBytes -
    (struct[2].includes("morphWeights :") ? 16 : 0);
  const tail =
    (spare ? `  @size(${spare}) fogPadding : u32,\n` : "") +
    "  sceneFog : vec4<f32>,";
  const withUniform = source.replace(
    struct[0],
    struct[0].replace("\n};", "\n" + tail + "\n};"),
  );
  return fogFragmentEntry(withUniform, "draw.sceneFog");
}

/** Fogs a surface fragment using the selected uniform block. */
export function fogFragmentEntry(
  withUniform: string,
  fogExpression: string,
): string {
  // Every color fragment returns one straight-alpha value. Keep the original
  // function and source lines so graph-node compiler diagnostics stay valid.
  return (
    withUniform.replace(
      /return ([^;]+);(\s*\}\s*)$/,
      (_, color: string, end: string) =>
        `return applySceneFog(${color},input.position,${fogExpression});${end}`,
    ) +
    `
fn applySceneFog(surface:vec4<f32>, position:vec4<f32>, fog:vec4<f32>) -> vec4<f32> {
  if (fog.y < 4096.0) {return surface;}
  let color = vec3<f32>(fog.x%4096.0, floor(fog.x/4096.0), fog.y%4096.0)/4095.0;
  let d = max(0.0, fog.z * ${forwardFogZ}/position.w + fog.w);
  let f = select(1.0-exp(-d*d),smoothstep(0.0,1.0,d),fog.y < 8192.0);
  return vec4<f32>(mix(surface.rgb,color,f),surface.a);
}`
  );
}
