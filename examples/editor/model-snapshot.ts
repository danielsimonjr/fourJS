import {
  geometryPrimitiveRange,
  type BufferGeometry,
  type GeometryGroup,
} from "fourJS/geometry";
import {
  PointMaterial,
  StandardMaterial,
  UnlitMaterial,
  type Material,
} from "fourJS/materials";
import { Euler, linearToSrgb, Matrix3 } from "fourJS/math";
import { nativeSampling, type UvSlot } from "./texture-uv.js";
import { CameraFacingSprite, Mesh, PointCloud, Texture } from "fourJS/render";
import {
  Bone,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
  type Node,
  type Skeleton,
} from "fourJS/scene";
import { factorMaps, type SurfaceOptions } from "./material-options.js";
import {
  assertEditorSpriteMaterial,
  spriteBlending,
} from "./sprite-display.js";
import { rememberMorphs } from "./morph-targets.js";
import { textureImage } from "./model-json.js";
import { object } from "./project.js";
import type { Item, MeshData, Keyframe } from "./types.js";

const degrees = 180 / Math.PI;

function swatch(linear: readonly number[]) {
  return (
    "#" +
    linear
      .slice(0, 3)
      .map((channel) =>
        Math.round(255 * linearToSrgb(Math.max(0, Math.min(1, channel))))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function describe(node: Node) {
  const item = object("Group", [
    node.position.x,
    node.position.y,
    node.position.z,
  ]);
  const rotation = new Euler().setFromQuaternion(node.rotation, "XYZ");
  item.rotation = [
    rotation.x * degrees,
    rotation.y * degrees,
    rotation.z * degrees,
  ];
  item.scale = [node.scale.x, node.scale.y, node.scale.z];
  item.visible = node.visible;
  if (node instanceof PerspectiveCamera || node instanceof OrthographicCamera) {
    item.kind =
      node instanceof PerspectiveCamera
        ? "Perspective Camera"
        : "Orthographic Camera";
    item.camera = {
      near: node.near,
      far: node.far,
      zoom: node.zoom,
      ...(node instanceof PerspectiveCamera
        ? { fov: node.fieldOfView * degrees }
        : {
            size: Math.min(10000, Math.max(0.01, node.top - node.bottom)),
            customFrustum: true,
            left: node.left,
            right: node.right,
            top: node.top,
            bottom: node.bottom,
          }),
    };
  } else if (
    node instanceof DirectionalLight ||
    node instanceof HemisphereLight ||
    node instanceof PointLight ||
    node instanceof SpotLight
  ) {
    item.kind =
      node instanceof SpotLight
        ? "Spot Light"
        : node instanceof PointLight
          ? "Point Light"
          : node instanceof HemisphereLight
            ? "Hemisphere Light"
            : "Directional Light";
    item.light = { intensity: node.intensity };
    item.color = swatch(node.color);
    if (node instanceof HemisphereLight)
      item.light.groundColor = swatch(node.groundColor);
    if (node instanceof PointLight || node instanceof SpotLight) {
      item.light.distance = node.range;
      item.light.decay = node.decay;
      if (node instanceof SpotLight) {
        item.light.angle = node.outerConeAngle * degrees;
        item.light.penumbra =
          node.outerConeAngle > 0
            ? 1 - node.innerConeAngle / node.outerConeAngle
            : 0;
      }
    }
  }
  return item;
}

/** Convert a temporary native scene into plain project data, sharing limits across all source files. */
export class ModelSnapshot {
  readonly items: Item[] = [];
  readonly textures = new Map<Uint8Array, string>();
  readonly lines = new WeakMap<object, readonly [number, number, number]>();
  readonly #resolved = new WeakMap<Texture, string>();
  #vertices = 0;
  #indices = 0;
  #textureChars = 0;
  #keys = 0;

  #append(item: Item, name: string, parentId?: string) {
    if (this.items.length >= 256)
      throw new Error("The imported scene exceeds 256 objects.");
    // Include extra material-group draws and all models in a multi-file import.
    this.#keys += item.keyframes?.length ?? 0;
    if (this.#keys > 20000)
      throw new Error("The imported scene exceeds 20,000 project keys.");
    item.name = name.trim().slice(0, 64) || item.kind;
    if (parentId) item.parentId = parentId;
    this.items.push(item);
  }

  // Native loaders may copy and vertically flip RGBA rows. Match the
  // exact pixels to keep the original image encoding in the portable project.
  #texture(texture: Texture) {
    const pixels = texture.data;
    if (!pixels) return;
    const direct = this.#resolved.get(texture) ?? this.textures.get(pixels);
    if (direct) return direct;
    const stride = texture.width * 4;
    for (const [source, url] of this.textures) {
      if (pixels.length !== source.length) continue;
      let topDown = true,
        bottomUp = true;
      for (let i = 0; i < pixels.length && (topDown || bottomUp); i++) {
        topDown &&= source[i] === pixels[i];
        bottomUp &&=
          source[
            source.length - (Math.floor(i / stride) + 1) * stride + (i % stride)
          ] === pixels[i];
      }
      if (topDown || bottomUp) {
        this.#resolved.set(texture, url);
        return url;
      }
    }
  }

  #image(map: unknown) {
    if (!(map instanceof Texture) || !map.data) return;
    const image = this.#texture(map) ?? textureImage(map);
    if (!image) return;
    this.#resolved.set(map, image);
    this.#textureChars += image.length;
    if (image.length > 4 * 1024 * 1024 || this.#textureChars > 64 * 1024 * 1024)
      throw new Error("Embedded textures exceed the editor's image budget.");
    return image;
  }

  #sprite(item: Item, node: CameraFacingSprite) {
    const material = node.material;
    if (node.uvMatrix && !node.uvMatrix.equals(new Matrix3()))
      throw new Error(
        "Bake sprite UV transforms into the color map before importing.",
      );
    item.kind = "Sprite";
    item.geometry = { centerX: node.anchor.x, centerY: node.anchor.y };
    item.color = swatch(material.tint);
    item.side = material.side;
    item.opacity = material.opacity * material.tint[3];
    item.renderOrder = node.renderOrder;
    item.castShadow = node.castShadow;
    item.receiveShadow = node.receiveShadow;
    item.surface = {
      spriteRotation: node.screenRotation * degrees,
      sizeAttenuation: node.sizeAttenuation,
      blending: spriteBlending(material),
      alphaHash: material.alphaHash,
      alphaTest: material.alphaCutoff ?? 0,
      depthWrite: material.depthWrite,
      depthTest: material.depthTest,
      transparent: material.transparent,
      forceSinglePass: material.forceSinglePass,
    };
    if ("generatedTexture" in material && material.generatedTexture) return;
    const image = this.#image(material.texture);
    if (!image) throw new Error("Expected a local sprite color map.");
    item.texture = image;
  }

  #finish(
    item: Item,
    material: StandardMaterial | UnlitMaterial,
    explicitState: boolean,
  ) {
    const rgba =
      material instanceof StandardMaterial
        ? material.baseColor
        : material.color;
    item.color = swatch(rgba);
    const opacity = rgba[3] * material.opacity;
    if (opacity !== 1) item.opacity = opacity;
    item.side = material.side;
    const image = this.#image(material.map);
    if (image) item.texture = image;
    const surface: SurfaceOptions = {};
    const pattern = item.mesh?.mode === "lines" && this.lines.get(material);
    if (pattern) {
      surface.lineStyle = "dashed";
      [surface.dashSize, surface.gapSize, surface.dashScale] = pattern;
    }
    // The editor normally enables blending for textures and low opacity.
    // glTF and Object JSON can explicitly keep an opaque or cutout surface.
    if (
      material.transparent ||
      (explicitState &&
        (opacity < 1 ||
          image ||
          (material instanceof StandardMaterial && material.transmission > 0)))
    )
      surface.transparent = material.transparent;
    if (!material.depthTest) surface.depthTest = false;
    if (!material.depthWrite || (explicitState && opacity < 1))
      surface.depthWrite = material.depthWrite;
    if (material.forceSinglePass) surface.forceSinglePass = true;
    if (item.mesh?.colors && !material.vertexColors)
      surface.vertexColors = false;

    if (!(material instanceof StandardMaterial)) {
      item.material = "basic";
      if (Object.keys(surface).length) item.surface = surface;
      return;
    }
    const remember = (slot: UvSlot, map: unknown) => {
      if (
        !(map instanceof Texture) ||
        (item.mesh?.mode && item.mesh.mode !== "triangles")
      )
        return;
      const binding = nativeSampling(material, slot, map);
      if (binding) (surface.sampling ??= {})[slot] = binding;
    };
    if (image) remember("texture", material.map);
    item.metalness = material.metalness;
    item.roughness = material.roughness;
    if (material instanceof PointMaterial) {
      surface.pointSize = material.size;
      surface.sizeAttenuation = material.sizeAttenuation;
    }
    if (material.flatShading) item.flatShading = true;
    if (material.alphaCutoff) surface.alphaTest = material.alphaCutoff;
    const strength = Math.max(...material.emissive, 1);
    item.emissive = swatch(material.emissive.map((c) => c / strength));
    if (strength > 1) surface.emissiveIntensity = Math.min(20, strength);
    if (material.specularIntensity !== 1)
      surface.specularIntensity = material.specularIntensity;
    if (material.specularColor.some((c) => c !== 1))
      surface.specularColor = swatch(material.specularColor);
    const sheen = Math.max(...material.sheenColor);
    if (material.unlit) item.material = "basic";
    else if (
      material.clearcoat ||
      material.iridescence ||
      material.transmission ||
      sheen ||
      material.ior !== 1.5
    ) {
      item.material = "physical";
      surface.clearcoat = material.clearcoat;
      surface.clearcoatRoughness = material.clearcoatRoughness;
      surface.ior = Math.min(2.333, Math.max(1, material.ior));
      surface.iridescence = material.iridescence;
      surface.iridescenceIOR = Math.min(
        2.333,
        Math.max(1, material.iridescenceIOR),
      );
      surface.iridescenceThickness = Math.min(
        2000,
        material.iridescenceThicknessRange[1],
      );
      surface.transmission = material.transmission;
      surface.thickness = Math.min(100, material.thickness);
      surface.attenuationColor = swatch(material.attenuationColor);
      surface.attenuationDistance = Math.max(
        0.001,
        Math.min(1000, material.attenuationDistance),
      );
      if (sheen) {
        surface.sheen = sheen;
        surface.sheenRoughness = material.sheenRoughness;
        surface.sheenColor = swatch(material.sheenColor.map((c) => c / sheen));
      }
    }
    const factors = factorMaps(material);
    const slots: [Exclude<UvSlot, "texture">, unknown][] = [
      [material.heightMapped ? "bump" : "normal", material.normalMap],
      ["roughness", factors.roughness],
      ["metalness", factors.metalness],
      ["emissive", material.emissiveMap],
      ["ao", material.occlusionMap],
      ["light", material.lightMap],
      ["specular", material.specularColorMap],
      ["clearcoat", material.clearcoatMap],
      ["clearcoatNormal", material.clearcoatNormalMap],
      ["clearcoatRoughness", material.clearcoatRoughnessMap],
      ["sheenColor", material.sheenColorMap],
      ["sheenRoughness", material.sheenRoughnessMap],
      ["iridescence", material.iridescenceMap],
      ["iridescenceThickness", material.iridescenceThicknessMap],
      ["transmission", material.transmissionMap],
      ["thickness", material.thicknessMap],
    ];
    for (const [key, tex] of slots) {
      const uri = this.#image(tex);
      if (!uri) continue;
      surface.maps ??= {};
      if (Object.keys(surface.maps).length + Number(!!image) >= 8)
        throw new Error("A material can use up to eight texture maps.");
      surface.maps[key] = uri;
      remember(key, tex);
    }
    const normal = Math.max(-10, Math.min(10, material.normalScale));
    if (surface.maps?.normal) {
      surface.normalScale = normal;
      const y = material.normalScaleY * (material.normalMapFlipY ? -1 : 1);
      if (y !== normal) surface.normalScaleY = Math.max(-10, Math.min(10, y));
    }
    if (surface.maps?.bump) surface.bumpScale = normal;
    if (surface.maps?.ao) surface.aoIntensity = material.occlusionStrength;
    if (surface.maps?.light)
      surface.lightIntensity = Math.min(20, material.lightMapIntensity);
    if (Object.keys(surface).length) item.surface = surface;
  }

  #mesh(
    item: Item,
    geometry: BufferGeometry,
    explicitState: boolean,
    material?: Material,
    group?: GeometryGroup,
  ) {
    const { positions, uvs, colors, normals, tangents, indices, mode } =
      geometry;
    const { start, count } = geometryPrimitiveRange(geometry, group);
    if (!count) throw new Error("The model contains an empty draw range.");
    const targets =
      geometry.positions1 ||
      geometry.normals1 ||
      geometry.tangents1 ||
      geometry.extraMorphTargets?.length
        ? 1 + (geometry.extraMorphTargets?.length ?? 0)
        : 0;
    if (targets > 4)
      throw new Error("A mesh may have up to four morph targets.");
    this.#vertices += geometry.vertexCount * (1 + targets);
    this.#indices +=
      indices || start || count !== geometry.vertexCount ? count : 0;
    if (this.#vertices > 1_000_000 || this.#indices > 3_000_000)
      throw new Error(
        "Imported geometry exceeds the editor's vertex or index limit.",
      );
    const mesh: MeshData = { positions: Array.from(positions) };
    if (mode !== "triangles") mesh.mode = mode;
    if (indices)
      mesh.indices = Array.from(indices.subarray(start, start + count));
    else if (start || count !== geometry.vertexCount)
      mesh.indices = Array.from({ length: count }, (_, i) => i + start);
    if (normals) mesh.normals = Array.from(normals);
    if (tangents) mesh.tangents = Array.from(tangents);
    if (uvs) mesh.uvs = Array.from(uvs);
    if (geometry.uvs1) mesh.uvs1 = Array.from(geometry.uvs1);
    if (colors) mesh.colors = Array.from(colors);
    item.kind = "Mesh";
    item.mesh = mesh;
    item.color = "#ffffff";
    if (
      material instanceof StandardMaterial ||
      material instanceof UnlitMaterial
    )
      this.#finish(item, material, explicitState);
  }

  /** Retain local transforms and turn multi-material draws into separately editable children. */
  append(
    root: Node,
    filename: string,
    frames?: ReadonlyMap<Node, Keyframe[]>,
    explicitState = false,
  ): void {
    const joints = new Map<Bone, string>();
    const pending: {
      mesh: MeshData;
      rig: Skeleton;
      geometry: BufferGeometry;
    }[] = [];
    const visit = (node: Node, parentId?: string, depth = 0) => {
      if (depth > 64) throw new Error("Model hierarchy is too deep.");
      const item = describe(node);
      if (node instanceof Bone) {
        item.bone = true;
        joints.set(node, item.id);
      }
      const keys = frames?.get(node);
      if (keys) item.keyframes = keys;
      const name = node.name || (node === root ? filename : "");
      if (node instanceof CameraFacingSprite) {
        assertEditorSpriteMaterial(node);
        this.#sprite(item, node);
        this.#append(item, name, parentId);
      } else if (node instanceof PointCloud) {
        // The render proxy expands points into quads for the active camera.
        // Keep the authored streams, indices and draw range instead.
        if (!(node.material instanceof PointMaterial))
          throw new Error("Expected a point material for the imported cloud.");
        this.#mesh(item, node.source, explicitState, node.material);
        this.#append(item, name, parentId);
      } else if (node instanceof Mesh) {
        const mesh = node as Mesh<Material | readonly Material[]>;
        const { material, skeleton } = mesh;
        const geometry = mesh.bindGeometry;
        const rememberDeformation = (draw: Item) => {
          if (draw.mesh) rememberMorphs(draw.mesh, mesh);
          if (skeleton && draw.mesh)
            pending.push({ mesh: draw.mesh, rig: skeleton, geometry });
        };
        if (Array.isArray(material) && geometry.groups.length > 1) {
          const weighted = keys?.some((key) => key.weights);
          if (keys && weighted) {
            // The common parent owns the transform. Each material draw needs
            // the same influence track, local to its own mesh.
            if (keys.length * (geometry.groups.length + 1) > 20000)
              throw new Error(
                "The animation exceeds the editor keyframe limit.",
              );
            item.keyframes = keys.map(
              ({
                time,
                position,
                rotation,
                scale,
                appearance,
                tangents,
                interpolation,
              }) => {
                const modes = { ...interpolation };
                delete modes.weights;
                return {
                  time,
                  position,
                  rotation,
                  scale,
                  ...(appearance && { appearance }),
                  ...(tangents && { tangents }),
                  ...(Object.keys(modes).length && { interpolation: modes }),
                };
              },
            );
          }
          this.#append(item, name, parentId);
          for (const group of geometry.groups) {
            const draw = object("Mesh", [0, 0, 0]);
            this.#mesh(
              draw,
              geometry,
              explicitState,
              material[group.materialIndex] as Material | undefined,
              group,
            );
            rememberDeformation(draw);
            if (keys && weighted)
              draw.keyframes = keys.map(({ time, weights, interpolation }) => ({
                time,
                weights,
                ...(interpolation?.weights && {
                  interpolation: { weights: interpolation.weights },
                }),
                position: draw.position,
                rotation: draw.rotation,
                scale: draw.scale,
              }));
            this.#append(draw, name, item.id);
          }
        } else {
          const surface: unknown = Array.isArray(material)
            ? material[geometry.groups[0]?.materialIndex ?? 0]
            : material;
          this.#mesh(
            item,
            geometry,
            explicitState,
            surface as Material | undefined,
          );
          rememberDeformation(item);
          this.#append(item, name, parentId);
        }
      } else {
        if (
          item.kind === "Group" &&
          !item.bone &&
          !keys &&
          !node.children.length
        )
          return;
        this.#append(item, name, parentId);
      }
      for (const child of node.children) visit(child, item.id, depth + 1);
    };
    visit(root);
    for (const { mesh, rig, geometry } of pending) {
      if (!geometry.joints || !geometry.weights)
        throw new Error("Missing skin weights or joint indices.");
      const bones = rig.bones.map((bone) => {
        const id = joints.get(bone);
        if (!id)
          throw new Error("A required bone is outside the selected scene.");
        return id;
      });
      mesh.skin = {
        bones,
        inverseBindMatrices: Array.from(rig.inverseBindMatrices),
        joints: Array.from(geometry.joints),
        weights: Array.from(geometry.weights),
      };
    }
  }
}
