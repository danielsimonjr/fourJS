import {
  writeThreeObject,
  writeThreeTexture,
  type ThreeTextureJSONMeta,
} from "fourJS";
import {
  StandardMaterial,
  UnlitMaterial,
  type Material,
} from "fourJS/materials";
import type { AnimationClip } from "fourJS/animation";
import { computeLineDistances } from "fourJS/geometry";
import { linearToSrgb } from "fourJS/math";
import { Mesh, Texture } from "fourJS/render";
import type { Group } from "fourJS/scene";
import { dashPattern, lineWarning } from "./line-display.js";
import { objectUV, type UvSlot } from "./texture-uv.js";
import { EditorSprite } from "./sprite-display.js";
import { factorMaps, pointStyle } from "./material-options.js";
import type { Item } from "./types.js";

function color(channels: readonly number[]) {
  return channels
    .slice(0, 3)
    .reduce(
      (rgb, n) =>
        rgb * 256 + Math.round(linearToSrgb(Math.min(1, Math.max(0, n))) * 255),
      0,
    );
}

/** Convert native bottom-up RGBA texels to a portable top-down PNG image. */
export function textureImage(texture: Texture) {
  const { width, height, data } = texture;
  if (
    !data ||
    data.length !== width * height * 4 ||
    typeof document === "undefined"
  )
    return;
  if (width > 4096 || height > 4096)
    throw new Error("Image dimensions exceed the texture budget.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to encode a material image.");
  const image = context.createImageData(width, height);
  const stride = width * 4;
  for (let row = 0; row < height; row++) {
    const start = (height - row - 1) * stride;
    image.data.set(data.subarray(start, start + stride), row * stride);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

type DrawStyle = ReturnType<typeof dashPattern> | ReturnType<typeof pointStyle>;

/** Give Three's dashed line shader cumulative distances on a temporary copy.
 * A shared indexed vertex can occur at multiple distances in the draw order. */
export function sceneJson(
  scene: Group,
  animations: readonly AnimationClip[] = [],
  items: readonly Item[] = [],
) {
  const styles = new Map(items.map((item) => [item.id, item.surface]));
  const draws = new Map<Material, DrawStyle>();
  const restore: (() => void)[] = [];
  let available = 1_000_000;
  try {
    scene.traverse((node) => {
      if (
        !(node instanceof Mesh) ||
        node.bindGeometry.mode === "triangles" ||
        !(
          node.material instanceof StandardMaterial ||
          node.material instanceof UnlitMaterial
        )
      )
        return;
      const id = node.metadata.editorId ?? node.parent?.metadata.editorId;
      const surface = typeof id === "string" ? styles.get(id) : undefined;
      const source = node.bindGeometry;
      if (source.mode === "points") {
        draws.set(node.material, pointStyle(surface));
        return;
      }
      if (surface?.lineStyle !== "dashed" || lineWarning(source, surface))
        return;
      const pattern = dashPattern(surface);
      draws.set(node.material, pattern);
      if (pattern.gapSize === 0) return;
      available -= source.indices?.length ?? source.vertexCount;
      if (available < 0)
        throw new Error("Too many line vertices for a dashed JSON export.");
      const copy = source.indices ? source.toNonIndexed() : source.clone();
      restore.push(() => {
        node.geometry = source;
        copy.dispose();
      });
      node.geometry = computeLineDistances(copy);
    });
    return writeScene(scene, animations, draws);
  } finally {
    for (const reset of restore) reset();
  }
}

function writeScene(
  scene: Group,
  animations: readonly AnimationClip[],
  draws: Map<Material, DrawStyle>,
) {
  const nodeAnimations = animations.length
    ? new Map([[scene, animations]])
    : undefined;
  const meta: ThreeTextureJSONMeta = { images: {}, textures: {} };
  const mapped = new Map<Material, Record<string, unknown>>();
  const modes = new Map<Material, string>();
  const sprites = new Map<Material, EditorSprite>();
  function register(material: Material, mode: string) {
    modes.set(material, mode);
    const maps: Record<string, unknown> = {};
    function add(slot: string, texture: unknown, role: UvSlot) {
      if (!(texture instanceof Texture)) return;
      // One decoded image can supply a sprite color and a mesh data map.
      // Give the color binding an sRGB view without retagging the other use.
      const sprite = mode === "sprite";
      const options =
        material instanceof StandardMaterial
          ? objectUV(material, role)
          : undefined;
      const key = sprite
        ? texture.id + "-sprite"
        : options
          ? texture.id + JSON.stringify(options)
          : texture.id;
      let record = meta.textures[key];
      if (!record) {
        const uri = textureImage(texture);
        if (uri) {
          record = writeThreeTexture(texture, undefined, options);
          record.flipY = true;
          if (sprite && uri.length > 4 * 1024 * 1024)
            throw new Error(
              "The sprite image exceeds the 4 MiB texture limit.",
            );
          const image = String(record.image);
          meta.images[image] = { uuid: image, url: uri };
        } else
          record = writeThreeTexture(
            texture,
            {
              images: meta.images,
              textures: {},
            },
            options,
          );
        if (options)
          record.uuid =
            texture.id + "-binding-" + Object.keys(meta.textures).length;
        if (sprite) {
          record.uuid = key;
          record.colorSpace = "srgb";
        }
        meta.textures[key] = record;
      }
      maps[slot] = record.uuid;
      mapped.set(material, maps);
    }
    const sprite = sprites.get(material);
    if (sprite) add("map", sprite.colorMap, "texture");
    if (
      material instanceof StandardMaterial ||
      material instanceof UnlitMaterial
    )
      add("map", material.map, "texture");
    if (material instanceof StandardMaterial) {
      const factors = factorMaps(material);
      add(
        material.heightMapped ? "bumpMap" : "normalMap",
        material.normalMap,
        material.heightMapped ? "bump" : "normal",
      );
      if (maps.normalMap)
        maps.normalScale = [
          material.normalScale,
          material.normalScaleY * (material.normalMapFlipY ? -1 : 1),
        ];
      if (maps.bumpMap) maps.bumpScale = material.normalScale;
      add("roughnessMap", factors.roughness, "roughness");
      add("metalnessMap", factors.metalness, "metalness");
      add("emissiveMap", material.emissiveMap, "emissive");
      add("aoMap", material.occlusionMap, "ao");
      add("lightMap", material.lightMap, "light");
      if (maps.aoMap) maps.aoMapIntensity = material.occlusionStrength;
      if (maps.lightMap) maps.lightMapIntensity = material.lightMapIntensity;
      if (!material.unlit) {
        add("specularColorMap", material.specularColorMap, "specular");
        add("clearcoatMap", material.clearcoatMap, "clearcoat");
        add(
          "clearcoatNormalMap",
          material.clearcoatNormalMap,
          "clearcoatNormal",
        );
        add(
          "clearcoatRoughnessMap",
          material.clearcoatRoughnessMap,
          "clearcoatRoughness",
        );
        add("sheenColorMap", material.sheenColorMap, "sheenColor");
        add("sheenRoughnessMap", material.sheenRoughnessMap, "sheenRoughness");
        add("iridescenceMap", material.iridescenceMap, "iridescence");
        add(
          "iridescenceThicknessMap",
          material.iridescenceThicknessMap,
          "iridescenceThickness",
        );
        add("transmissionMap", material.transmissionMap, "transmission");
        add("thicknessMap", material.thicknessMap, "thickness");
      }
    }
  }
  scene.traverse((node) => {
    if (node instanceof EditorSprite) {
      sprites.set(node.material, node);
      register(node.material, "sprite");
      return;
    }
    if (!(node instanceof Mesh)) return;
    const mesh = node as Mesh<Material | readonly Material[]>;
    const slots = mesh.material;
    if (Array.isArray(slots)) {
      for (const material of slots as readonly Material[])
        register(material, mesh.geometry.mode);
    } else register(slots as Material, mesh.geometry.mode);
  });
  if (!mapped.size && [...modes.values()].every((mode) => mode === "triangles"))
    return writeThreeObject(scene, { nodeAnimations });
  return writeThreeObject(scene, {
    nodeAnimations,
    images: Object.values(meta.images),
    textures: Object.values(meta.textures),
    material(material, fields) {
      const sprite = sprites.get(material);
      if (sprite) return { ...sprite.record(), ...mapped.get(material) };
      if (!(
        material instanceof StandardMaterial ||
        material instanceof UnlitMaterial
      ))
        throw new Error("Expected standard or unlit scene materials.");
      const mode = modes.get(material);
      // One line or texture switches the writer to custom records for the
      // entire scene. Keep native PBR, alpha and depth state on every mesh.
      if (mode === "triangles") {
        const record = fields();
        const maps = mapped.get(material);
        if (
          maps &&
          record.type === "MeshStandardMaterial" &&
          Object.keys(maps).some((key) =>
            /^(specularColor|clearcoat|sheen|iridescence|transmission|thickness)/.test(
              key,
            ),
          )
        )
          record.type = "MeshPhysicalMaterial";
        return { ...record, ...maps };
      }
      const pattern = draws.get(material);
      const rgba =
        material instanceof StandardMaterial
          ? material.baseColor
          : material.color;
      return {
        type:
          mode === "points"
            ? "PointsMaterial"
            : pattern
              ? "LineDashedMaterial"
              : "LineBasicMaterial",
        color: color(rgba),
        ...pattern,
        opacity: material.opacity * rgba[3],
        vertexColors: material.vertexColors,
        side: ["front", "back", "double"].indexOf(material.side),
        transparent: material.transparent,
        depthTest: material.depthTest,
        depthWrite: material.depthWrite,
        forceSinglePass: material.forceSinglePass,
        ...(material instanceof StandardMaterial &&
          material.alphaCutoff != null && { alphaTest: material.alphaCutoff }),
        ...mapped.get(material),
      };
    },
  });
}
