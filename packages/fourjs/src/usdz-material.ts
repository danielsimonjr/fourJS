import { textureBlockLayouts } from "@fourjs/core";
import type {
  DeferTexturePixels,
  ExportTexturePixels,
} from "./export-texture-pixels.js";
import { resizeRgba8 } from "./resize-rgba8.js";
import { decomposeTextureAxes } from "./texture-transform-export.js";
import { isNormalizedByteFormat, expandNormalizedTexels } from "@fourjs/render";
import { srgbToLinear } from "@fourjs/math";
import { encodeRgbaPng } from "@fourjs/geometry";
import {
  LitMaterial,
  StandardMaterial,
  type MaterialTexture,
  type UnlitMaterial,
} from "@fourjs/materials";
import type { UsdzEntry } from "./usdz-package.js";

const wraps = {
  "clamp-to-edge": "clamp",
  repeat: "repeat",
  "mirrored-repeat": "mirror",
} as const;
const tuple = (values: ArrayLike<number>) =>
  "(" + Array.from(values).join(", ") + ")";

/** Creates a Preview Surface writer that reuses packaged images throughout one USDZ export. */
export function usdMaterialWriter(
  images: UsdzEntry[],
  maxTextureSize?: number,
  quickLookCompatible = false,
  deferPixels?: DeferTexturePixels,
) {
  if (
    maxTextureSize !== undefined &&
    (!Number.isSafeInteger(maxTextureSize) || maxTextureSize < 1)
  )
    throw new RangeError(
      "USDZ maxTextureSize must be a positive safe integer.",
    );
  let imageCount = 0;
  const files = new Map<MaterialTexture, Map<string, string>>();
  function image(
    texture: MaterialTexture,
    normal?: readonly [number, number],
  ): string {
    const convert =
      texture.format && Object.hasOwn(textureBlockLayouts, texture.format)
        ? deferPixels
        : undefined;
    if (
      texture.disposed ||
      (!convert &&
        (!texture.data || !isNormalizedByteFormat(texture.format))) ||
      (texture.dimension ?? "2d") !== "2d"
    )
      throw new RangeError(
        "USDZ image export requires a live CPU-backed 2D R8, RG8 or RGBA8 texture, or an async converter for a live 2D block-compressed texture.",
      );
    const srgb = texture.colorSpace === "srgb";
    const scaledNormal =
      normal && (normal[0] !== 1 || normal[1] !== 1 || srgb)
        ? normal
        : undefined;
    const key = scaledNormal?.join(",") ?? "original";
    let encodings = files.get(texture);
    if (!encodings) {
      encodings = new Map();
      files.set(texture, encodings);
    }
    const cached = encodings.get(key);
    if (cached) return cached;
    const name = "textures/image" + imageCount++ + ".png";
    encodings.set(key, name);
    function encode(
      { width, height, data }: ExportTexturePixels,
      format?: string,
    ) {
      let pixels = expandNormalizedTexels(data, format);
      if (scaledNormal) {
        // A single common divisor preserves the normal direction after filtering
        // while keeping all components representable in the raw 8-bit image.
        const divisor = Math.max(
          1,
          Math.abs(scaledNormal[0]),
          Math.abs(scaledNormal[1]),
        );
        const factors = [
          scaledNormal[0] / divisor,
          scaledNormal[1] / divisor,
          1 / divisor,
        ];
        pixels = pixels.map((byte, i) => {
          const channel = i % 4;
          if (channel === 3) return byte;
          const value = srgb ? srgbToLinear(byte / 255) : byte / 255;
          return Math.round(((2 * value - 1) * factors[channel] + 1) * 127.5);
        });
      }
      const sourceWidth = width,
        sourceHeight = height;
      const longest = Math.max(width, height);
      if (maxTextureSize !== undefined && longest > maxTextureSize) {
        width = Math.max(
          1,
          Math.floor((sourceWidth * maxTextureSize) / longest),
        );
        height = Math.max(
          1,
          Math.floor((sourceHeight * maxTextureSize) / longest),
        );
        pixels = resizeRgba8(pixels, sourceWidth, sourceHeight, width, height);
      }
      images.push({ name, data: encodeRgbaPng(width, height, pixels) });
    }
    if (convert) convert(texture, encode);
    else
      encode(
        { width: texture.width, height: texture.height, data: texture.data! },
        texture.format,
      );
    return name;
  }
  return (
    material: LitMaterial | StandardMaterial | UnlitMaterial,
    path: string,
  ): string[] => {
    const standard =
      material instanceof StandardMaterial ? material : undefined;
    const physical = standard && !standard.unlit ? standard : undefined;
    const diffuse = !!physical || material instanceof LitMaterial;
    const color =
      material instanceof StandardMaterial
        ? material.baseColor
        : material.color;
    const opacity = color[3] * material.opacity;
    const rgb = tuple(color.slice(0, 3)),
      black = "(0, 0, 0)";
    const inputs = new Map<string, string>([
      ["color3f inputs:diffuseColor", " = " + (diffuse ? rgb : black)],
      [
        "color3f inputs:emissiveColor",
        " = " + (physical ? tuple(physical.emissive) : diffuse ? black : rgb),
      ],
      ["float inputs:opacity", " = " + opacity],
      ["float inputs:roughness", " = " + (physical?.roughness ?? 1)],
      ["float inputs:metallic", " = " + (physical?.metalness ?? 0)],
      ["float inputs:ior", " = " + (physical?.ior ?? 1)],
    ]);
    if (material.transparent)
      inputs.set("token inputs:opacityMode", ' = "presence"');
    if (standard?.alphaCutoff != null)
      inputs.set("float inputs:opacityThreshold", " = " + standard.alphaCutoff);
    if (physical) {
      inputs.set("float inputs:clearcoat", " = " + physical.clearcoat);
      inputs.set(
        "float inputs:clearcoatRoughness",
        " = " + physical.clearcoatRoughness,
      );
    }
    const shaders: string[] = [];
    const coordinates = new Set<string>();
    const rows = standard?.textureTransformRows;
    function source(name: string, slot: number): string {
      const i = slot * 8,
        primvar = rows?.[i + 3] === 1 ? "st1" : "st";
      const reader = path + "/Read_" + primvar + ".outputs:result";
      if (!coordinates.has(primvar)) {
        coordinates.add(primvar);
        shaders.push(
          'def Shader "Read_' + primvar + '"',
          "{",
          'uniform token info:id = "UsdPrimvarReader_float2"',
          'string inputs:varname = "' + primvar + '"',
          "float2 outputs:result",
          "}",
        );
      }
      if (
        !rows ||
        !rows.subarray(i, i + 7).some((value, j) => j !== 3 && value !== 0)
      )
        return reader;
      const a = 1 + rows[i],
        b = rows[i + 1],
        c = rows[i + 4],
        d = 1 + rows[i + 5];
      const { rotation: angle, sx, sy } = decomposeTextureAxes(a, b, c, d);
      let tx = rows[i + 2],
        ty = rows[i + 6];
      if (quickLookCompatible) {
        // Native rows already contain the ordinary USD translation. Undo the
        // ordinary rotation offset before applying Quick Look's repeat order.
        // A collapsed axis has no inverse scale; keep its finite coordinate.
        if (sx !== 0) tx = (tx + Math.sin(angle) * (1 - sx)) / sx;
        if (sy !== 0) ty = ty / sy + 2 * (Math.cos(angle) - 1);
      }
      shaders.push(
        'def Shader "' + name + 'Transform"',
        "{",
        'uniform token info:id = "UsdTransform2d"',
        "float2 inputs:in.connect = <" + reader + ">",
        "float2 inputs:scale = " + tuple([sx, sy]),
        "float inputs:rotation = " + (angle * 180) / Math.PI,
        "float2 inputs:translation = " + tuple([tx, ty]),
        "float2 outputs:result",
        "}",
      );
      return path + "/" + name + "Transform.outputs:result";
    }
    function sample(
      name: string,
      slot: number,
      texture: MaterialTexture | null | undefined,
      channels: ReadonlyArray<readonly [string, string]>,
      scale: number[],
      bias: number[] = [0, 0, 0, 0],
      normal?: readonly [number, number],
    ) {
      if (!texture) return;
      const uv = source(name, slot);
      shaders.push(
        'def Shader "' + name + '"',
        "{",
        'uniform token info:id = "UsdUVTexture"',
        "asset inputs:file = @" + image(texture, normal) + "@",
        "float2 inputs:st.connect = <" + uv + ">",
        'token inputs:sourceColorSpace = "' +
          (!normal && texture.colorSpace === "srgb" ? "sRGB" : "raw") +
          '"',
        'token inputs:wrapS = "' +
          wraps[texture.wrapS ?? texture.wrap ?? "clamp-to-edge"] +
          '"',
        'token inputs:wrapT = "' +
          wraps[texture.wrapT ?? texture.wrap ?? "clamp-to-edge"] +
          '"',
        "float4 inputs:scale = " + tuple(scale),
        "float4 inputs:bias = " + tuple(bias),
      );
      for (const [input, channel] of channels) {
        inputs.set(
          input,
          ".connect = <" + path + "/" + name + ".outputs:" + channel + ">",
        );
        shaders.push(
          (channel === "rgb" ? "float3" : "float") + " outputs:" + channel,
        );
      }
      shaders.push("}");
    }
    sample(
      "BaseColor",
      0,
      material.map,
      [
        [
          diffuse
            ? "color3f inputs:diffuseColor"
            : "color3f inputs:emissiveColor",
          "rgb",
        ],
        ["float inputs:opacity", "a"],
      ],
      [color[0], color[1], color[2], opacity],
    );
    if (physical) {
      if (physical.roughnessMap || physical.metalnessMap) {
        sample(
          "Roughness",
          1,
          physical.roughnessMap,
          [["float inputs:roughness", "g"]],
          [1, physical.roughness, 1, 1],
        );
        sample(
          "Metalness",
          20,
          physical.metalnessMap,
          [["float inputs:metallic", "b"]],
          [1, 1, physical.metalness, 1],
        );
      } else
        sample(
          "MetalRoughness",
          1,
          physical.metalRoughnessMap,
          [
            ["float inputs:roughness", "g"],
            ["float inputs:metallic", "b"],
          ],
          [1, physical.roughness, physical.metalness, 1],
        );
      sample(
        "Emission",
        2,
        physical.emissiveMap,
        [["color3f inputs:emissiveColor", "rgb"]],
        [...physical.emissive, 1],
      );
      const x = physical.normalScale,
        y = physical.normalMapFlipY
          ? -physical.normalScaleY
          : physical.normalScaleY;
      sample(
        "Normal",
        3,
        physical.heightMapped ? null : physical.normalMap,
        [["normal3f inputs:normal", "rgb"]],
        [2, 2, 2, 1],
        [-1, -1, -1, 0],
        [x, y],
      );
      sample(
        "Occlusion",
        4,
        physical.occlusionMap,
        [["float inputs:occlusion", "r"]],
        [physical.occlusionStrength, 1, 1, 1],
        [1 - physical.occlusionStrength, 0, 0, 0],
      );
      sample(
        "Clearcoat",
        7,
        physical.clearcoatMap,
        [["float inputs:clearcoat", "r"]],
        [physical.clearcoat, 1, 1, 1],
      );
      sample(
        "CoatRoughness",
        8,
        physical.clearcoatRoughnessMap,
        [["float inputs:clearcoatRoughness", "g"]],
        [1, physical.clearcoatRoughness, 1, 1],
      );
    }
    return [
      'def Material "' + path.slice(path.lastIndexOf("/") + 1) + '"',
      "{",
      "token outputs:surface.connect = <" + path + "/Shader.outputs:surface>",
      'def Shader "Shader"',
      "{",
      'uniform token info:id = "UsdPreviewSurface"',
      ...Array.from(inputs, ([key, value]) => key + value),
      "token outputs:surface",
      "}",
      ...shaders,
      "}",
    ];
  };
}
