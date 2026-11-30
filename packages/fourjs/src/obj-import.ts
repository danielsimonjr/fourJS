import type {
  ObjAsset,
  ObjRange,
  MtlMaterial,
  MtlTexture,
} from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import {
  StandardMaterial,
  type StandardMaterialOptions,
  type MaterialTexture,
  type TextureUvTransform,
} from "@fourjs/materials";
import { srgbToLinear } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Supplies a caller-owned texture with the sampler requested by the material file. */
export type ObjTextureResolver = (
  texture: MtlTexture,
  channel: keyof MtlMaterial["maps"],
) => MaterialTexture | undefined;
function linear(rgb: readonly number[]): [number, number, number] {
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
}
function nativeMaterial(
  material: MtlMaterial | undefined,
  resolve?: ObjTextureResolver,
) {
  const alpha = Math.max(0, Math.min(1, material?.opacity ?? 1));
  const options: StandardMaterialOptions = {
    baseColor: [...linear(material?.diffuse ?? [1, 1, 1]), alpha],
    emissive: linear(material?.emissive ?? [0, 0, 0]),
    specularColor: linear(material?.specular ?? [1, 1, 1]),
    specularIntensity: material?.illuminationModel === 1 ? 0 : 1,
    ior: Math.max(1, material?.opticalDensity ?? 1.5),
    roughness: Math.min(
      1,
      Math.sqrt(2 / (Math.max(0, material?.shininess ?? 0) + 2)),
    ),
    transparent: alpha < 1,
    metalness: 0,
    vertexColors: true,
    unlit: material?.illuminationModel === 0,
  };
  const transforms: Partial<
    Record<
      "map" | "emissiveMap" | "specularColorMap" | "normalMap",
      TextureUvTransform
    >
  > = {};
  for (const [key, slot] of [
    ["diffuse", "map"],
    ["emissive", "emissiveMap"],
    ["specular", "specularColorMap"],
    ["normal", "normalMap"],
  ] as const) {
    const binding = material?.maps[key];
    if (!binding || !resolve) continue;
    options[slot] = resolve(binding, key);
    transforms[slot] = {
      offset: [binding.offset[0], binding.offset[1]],
      repeat: [binding.scale[0], binding.scale[1]],
    };
  }
  return new StandardMaterial({ ...options, textureTransforms: transforms });
}

/** Builds native draws for OBJ triangles, lines and points, preserving the material and group ranges.
 * Disposing the instance releases its draws, geometries and materials. Supplied textures belong to the caller.
 */
export function instantiateObj(
  asset: ObjAsset,
  library: ReadonlyMap<string, MtlMaterial> = new Map(),
  resolve?: ObjTextureResolver,
) {
  const scene = new Group(),
    materials = new Map<string, StandardMaterial>();
  const draws: { mesh: Mesh<StandardMaterial>; range: ObjRange }[] = [];
  function dispose() {
    scene.parent?.remove(scene);
    for (const { mesh } of draws) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const material of materials.values()) material.dispose();
  }
  try {
    for (const data of [asset, asset.lines, asset.points]) {
      if (!data) continue;
      for (const range of data.ranges) {
        const start = range.firstVertex,
          end = start + range.vertexCount;
        let material = materials.get(range.material);
        if (!material) {
          material = nativeMaterial(library.get(range.material), resolve);
          materials.set(range.material, material);
        }
        const geometry = new BufferGeometry({
          mode: "mode" in data ? data.mode : "triangles",
          positions: data.positions.subarray(start * 3, end * 3),
          normals:
            "normals" in data
              ? data.normals.subarray(start * 3, end * 3)
              : undefined,
          colors: data.colors?.subarray(start * 4, end * 4),
          uvs:
            ("uvs" in data
              ? data.uvs?.subarray(start * 2, end * 2)
              : undefined) ??
            (material.map ||
            material.normalMap ||
            material.emissiveMap ||
            material.specularColorMap
              ? new Float32Array(range.vertexCount * 2)
              : undefined),
        });
        const mesh = new Mesh(geometry, material);
        mesh.name = range.objectName;
        draws.push({ mesh, range });
        scene.add(mesh);
      }
    }
    return { scene, draws, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
