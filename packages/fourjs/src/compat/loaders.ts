import { reportLoadFailure } from "./console.js";
import {
  jsonLoader,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { Loader } from "./file-loader.js";
import { Material } from "./material.js";
import { MeshMatcapMaterial } from "./matcap.js";
import {
  MeshNormalMaterial,
  MeshDepthMaterial,
  MeshDistanceMaterial,
} from "./surface-materials.js";
import {
  MeshLambertMaterial,
  MeshPhongMaterial,
  MeshToonMaterial,
} from "./classic-materials.js";
import {
  parseThreeBufferGeometry,
  type WebglBufferUsage,
} from "@fourjs/geometry";
import { requireHierarchyDepth } from "../hierarchy-limit.js";
import { parseThreeEuler } from "../three-euler.js";
import { PrimitiveBudget } from "../three-primitive-surface.js";
import {
  byId,
  doc,
  finite,
  id,
  records,
  unique,
  vector,
  type Doc,
} from "../three-object-data.js";
import {
  geometryWithRgb,
  type GeometryLoadingManager,
} from "./addons/loaders/geometry-loader.js";
import { AnimationClip } from "./animation.js";
import {
  CubeTexture,
  Texture,
  DataTexture,
  TextureSource,
  UVMapping,
} from "./texture.js";
import { CubeDepthTexture, DepthTexture } from "./depth-texture.js";
import { checkRaster } from "./image-utils.js";
import { Color, MeshBasicMaterial } from "./basic.js";
import { ShadowMaterial } from "./shadow-material.js";
import { PerspectiveCamera, OrthographicCamera } from "./cameras.js";
import * as G from "./geometry.js";
import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PointLight,
  RectAreaLight,
  SpotLight,
  Fog,
  FogExp2,
} from "./lights.js";
import { Bone, Skeleton, SkinnedMesh } from "./skinning.js";
import { Euler, Vector2, Vector3, Sphere, Matrix4 } from "./math.js";
import { BatchedMesh } from "./batched-mesh.js";
import { batchBudget, batchTables } from "./batch-json.js";
import { InstancedMesh, maxInstances } from "./instanced-mesh.js";
import { Mesh } from "./mesh.js";
import { Line, LineLoop, LineSegments, Points } from "./primitives.js";
import { Sprite, SpriteMaterial } from "./sprite.js";
import {
  LineBasicMaterial,
  LineDashedMaterial,
  PointsMaterial,
  type LineDashedMaterialParameters,
} from "./primitive-materials.js";
import { Shape, ShapeGeometry, ExtrudeGeometry } from "./shapes.js";
import { LOD, restoreLevels } from "./lod.js";
import { Group, Object3D, Scene } from "./object3d.js";
import {
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type MeshPhysicalMaterialParameters,
} from "./standard.js";

abstract class JsonLoader<T> extends Loader<T, GeometryLoadingManager> {
  abstract parse(input: unknown): T;
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return this.parse(await assets.load(url, jsonLoader, options));
  }
}

const packedAttributes = {
  Float32Array: G.Float32BufferAttribute,
  Int8Array: G.Int8BufferAttribute,
  Int16Array: G.Int16BufferAttribute,
  Int32Array: G.Int32BufferAttribute,
  Uint8Array: G.Uint8BufferAttribute,
  Uint8ClampedArray: G.Uint8ClampedBufferAttribute,
  Uint16Array: G.Uint16BufferAttribute,
  Uint32Array: G.Uint32BufferAttribute,
};

// The bounded native parser has already validated the layout and every
// component. Retain the original editing storage when it differs from the
// expanded float vertex data or the repeated instance stream.
function restorePacked(geometry: G.BufferGeometry, key: string, data: Doc) {
  const source = geometry.attributes[key] as G.GeometryAttribute;
  const type = data.type as keyof typeof packedAttributes;
  // The native parser validates each hint but combines uv and uv1 for GPU
  // upload. Keep their individual hints in the editable JSON attributes.
  const usage = data.usage as typeof source.webglUsage;
  if (
    type === "Float32Array" &&
    key !== "skinIndex" &&
    !data.normalized &&
    !data.isInstancedBufferAttribute
  ) {
    if (usage !== source.webglUsage)
      geometry.setAttribute(
        key,
        new G.BufferAttribute(
          source.native.array,
          source.itemSize,
          false,
          "vertex",
          usage,
        ),
      );
    return;
  }
  const Type =
    data.isFloat16BufferAttribute === true
      ? G.Float16BufferAttribute
      : packedAttributes[type];
  const packed = new Type(
    data.array as number[],
    source.itemSize,
    data.normalized === true,
    "vertex",
    usage,
  );
  if (packed instanceof G.Float16BufferAttribute) {
    for (const word of packed.array)
      if ((word & 0x7c00) === 0x7c00)
        throw new RangeError("Expected finite half-float geometry values.");
  }
  geometry.setAttribute(
    key,
    data.isInstancedBufferAttribute === true
      ? new G.InstancedBufferAttribute(
          packed.native.array,
          source.itemSize,
          packed.normalized,
          data.meshPerAttribute as number,
          usage,
        )
      : packed,
  );
}

// These records and their references have passed parseThreeBufferGeometry's
// layout, component, storage and byte-budget checks. Rebuild only referenced
// views, once per UUID, so live field edits retain sharing in the editor.
function restoreFields(data: Doc) {
  const buffers = new Map<string, ArrayBuffer>();
  const streams = new Map<string, G.InterleavedBuffer>();
  const storage = {
    Float32Array,
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
  };
  return (a: Doc) => {
    const key = a.data as string;
    let stream = streams.get(key);
    if (!stream) {
      const layout = doc(doc(data.interleavedBuffers)[key]);
      const id = layout.buffer as string;
      let bytes = buffers.get(id);
      if (!bytes) {
        bytes = Uint32Array.from(doc(data.arrayBuffers)[id] as number[]).buffer;
        buffers.set(id, bytes);
      }
      const Type = storage[layout.type as keyof typeof storage];
      const values = new Type(bytes),
        stride = layout.stride as number;
      stream =
        layout.isInstancedInterleavedBuffer === true
          ? new G.InstancedInterleavedBuffer(
              values,
              stride,
              layout.meshPerAttribute as number,
            )
          : new G.InterleavedBuffer(values, stride);
      if (layout.usage !== undefined)
        stream.setUsage(layout.usage as typeof stream.usage);
      streams.set(key, stream);
    }
    return new G.InterleavedBufferAttribute(
      stream,
      a.itemSize as G.GeometryAttribute["itemSize"],
      a.offset as number,
      a.normalized === true,
    );
  };
}

/** Explicit vertex data uses the native bounded decoder, with RGB exposed as a three-component attribute. */
export class BufferGeometryLoader extends JsonLoader<G.BufferGeometry> {
  parse(input: unknown) {
    const source = doc(input),
      data = doc(source.data),
      attrs = doc(data.attributes);
    const instanced =
      source.type === "InstancedBufferGeometry" ||
      source.isInstancedBufferGeometry === true;
    if (
      (source.isInstancedBufferGeometry !== undefined &&
        source.isInstancedBufferGeometry !== instanced) ||
      (data.morphAttributes !== undefined &&
        Object.keys(doc(data.morphAttributes)).length > 0) ||
      (attrs.skinIndex === undefined) !== (attrs.skinWeight === undefined)
    )
      throw new TypeError("Unsupported instanced, morph or skin geometry.");
    for (const [key, attribute] of Object.entries(attrs)) {
      const input = doc(attribute);
      if (
        (input.isInstancedBufferAttribute &&
          (input.isInstancedBufferAttribute !== true ||
            input.meshPerAttribute === undefined ||
            input.type === "Uint8ClampedArray" ||
            input.isInterleavedBufferAttribute)) ||
        (input.isFloat16BufferAttribute &&
          (input.isFloat16BufferAttribute !== true ||
            input.type !== "Uint16Array" ||
            input.isInstancedBufferAttribute ||
            input.isInterleavedBufferAttribute)) ||
        (![
          "position",
          "color",
          "normal",
          "uv",
          "uv1",
          "tangent",
          "skinIndex",
          "skinWeight",
        ].includes(key) &&
          !G.BufferAttribute.acceptsName(key))
      )
        throw new TypeError("Unsupported geometry attribute: " + key);
    }
    const rgb = attrs.color !== undefined && doc(attrs.color).itemSize === 3;
    // Object JSON stores topology on the draw, not the vertex data. Decode
    // once without triangle alignment, including interleaved position data.
    const asset = parseThreeBufferGeometry(
      instanced ? { ...source, isInstancedBufferGeometry: true } : source,
      { mode: "points" },
    );
    try {
      const count =
        asset.geometry.indices?.length ?? asset.geometry.vertexCount;
      if (count % 3 === 0) asset.geometry.mode = "triangles";
      const geometry = instanced
        ? new G.InstancedBufferGeometry(asset.geometry)
        : new G.BufferGeometry(asset.geometry);
      if (rgb) geometryWithRgb(asset.geometry, geometry);
      if (data.index && doc(data.index).type === "Uint8Array") {
        geometry.setIndex(
          new G.Uint8BufferAttribute(doc(data.index).array as number[], 1),
        );
      }
      // Native vertex streams carry the usage hint, but neither of these fields.
      const field = restoreFields(data);
      for (const [key, value] of Object.entries(attrs)) {
        const info = doc(value);
        if (info.isInterleavedBufferAttribute === true)
          geometry.setAttribute(key, field(info));
        else restorePacked(geometry, key, info);
        const { name, gpuType } = info;
        if (name !== undefined) {
          if (typeof name !== "string")
            throw new TypeError("Expected a geometry attribute name.");
          geometry.attributes[key].name = name;
        }
        if (gpuType !== undefined)
          (geometry.attributes[key] as G.GeometryAttribute).gpuType =
            finite(gpuType);
      }
      geometry.name = asset.name;
      geometry.userData = { ...asset.userData };
      const b = asset.boundingSphere;
      const boundingSphere = b
        ? new Sphere(new Vector3().fromArray(b.center), b.radius)
        : null;
      return Object.assign(geometry, { boundingSphere });
    } catch (error) {
      asset.geometry.dispose();
      throw error;
    }
  }
}

const primitives = {
  BoxGeometry: G.BoxGeometry,
  PlaneGeometry: G.PlaneGeometry,
  SphereGeometry: G.SphereGeometry,
  CylinderGeometry: G.CylinderGeometry,
  ConeGeometry: G.ConeGeometry,
  CircleGeometry: G.CircleGeometry,
  RingGeometry: G.RingGeometry,
  TorusGeometry: G.TorusGeometry,
  TorusKnotGeometry: G.TorusKnotGeometry,
  TetrahedronGeometry: G.TetrahedronGeometry,
  OctahedronGeometry: G.OctahedronGeometry,
  DodecahedronGeometry: G.DodecahedronGeometry,
  IcosahedronGeometry: G.IcosahedronGeometry,
  PolyhedronGeometry: G.PolyhedronGeometry,
  CapsuleGeometry: G.CapsuleGeometry,
  LatheGeometry: G.LatheGeometry,
  TubeGeometry: G.TubeGeometry,
};
function geometryFrom(d: Doc, table: Record<string, Shape>) {
  const type = id(d.type);
  if (type === "BufferGeometry" || type === "InstancedBufferGeometry")
    return new BufferGeometryLoader().parse(d);
  const userData = doc(d.userData ?? {});
  let geometry: G.BufferGeometry;
  if (type === "ShapeGeometry" || type === "ExtrudeGeometry") {
    if (!Array.isArray(d.shapes))
      throw new TypeError("Missing shape identifiers.");
    const shapes = records(d.shapes).map((value) => {
      const key = id(value);
      if (!Object.hasOwn(table, key))
        throw new RangeError("Missing shape: " + key);
      return table[key];
    });
    geometry =
      type === "ShapeGeometry"
        ? new ShapeGeometry(shapes, number(d, "curveSegments"))
        : new ExtrudeGeometry(shapes, structuredClone(doc(d.options ?? {})));
    // ObjectLoader exposes shared Shape instances, while JSON stores UUIDs.
    geometry.parameters.shapes = shapes;
  } else {
    if (!Object.hasOwn(primitives, type))
      throw new TypeError("Unsupported geometry: " + type);
    geometry = primitives[type as keyof typeof primitives].fromJSON(d);
  }
  geometry.name = typeof d.name === "string" ? d.name : "";
  geometry.userData = { ...userData };
  return geometry;
}
function bool(value: unknown) {
  if (typeof value !== "boolean")
    throw new TypeError("Expected a boolean JSON value.");
  return value;
}
function number(d: Doc, key: string) {
  return d[key] === undefined ? undefined : finite(d[key]);
}

// Clip authoring accepts arbitrary packed components. File imports are limited
// to the property layouts supported by the compatibility mixer.
function transformClip(input: unknown) {
  const clip = AnimationClip.parse(input);
  const widths = {
    number: 1,
    vector: 3,
    quaternion: 4,
    color: 3,
    bool: 1,
    string: 1,
  };
  for (const track of clip.tracks)
    if (track.getValueSize() !== widths[track.ValueTypeName])
      throw new RangeError("Invalid transform key width.");
  return clip;
}

/** Reads the r187 AnimationLoader array format. */
export class AnimationLoader extends JsonLoader<AnimationClip[]> {
  parse(input: unknown) {
    if (!Array.isArray(input))
      throw new TypeError("Expected an array of animation clips.");
    return records(input).map(transformClip);
  }
}

function imageFrom(record: Doc) {
  // TextureSource.toJSON emits the empty string for a texture with no image.
  if (record.url === "") return new TextureSource();
  if (Array.isArray(record.url)) {
    const faces: unknown[] = record.url;
    if (faces.length !== 6)
      throw new RangeError("A cube texture requires six embedded faces.");
    return new TextureSource(
      Array.from(faces, (face) => readBytes(face, true)),
    );
  }
  return new TextureSource(readBytes(record.url));
}

function readBytes(input: unknown, cube = false) {
  if (typeof input === "string")
    throw new TypeError(
      "Expected an embedded unsigned-byte image, not an external URL.",
    );
  const image = doc(input);
  if (image.type !== "Uint8Array" && image.type !== "Uint8ClampedArray")
    throw new TypeError("Expected unsigned-byte image data.");
  const width = finite(image.width),
    height = finite(image.height);
  if (cube) {
    checkRaster(width, height, 6 * 4);
    if (width !== height) throw new RangeError("Cube faces must be square.");
  }
  const pixels = width * height,
    values = records(image.data);
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Number.isSafeInteger(pixels) ||
    values.length > 64 * 1024 * 1024 ||
    values.length < pixels ||
    values.length > 4 * pixels
  )
    throw new RangeError("Invalid image dimensions or byte count.");
  const data = Uint8Array.from(values, (v) => {
    const byte = finite(v);
    if (!Number.isInteger(byte) || byte < 0 || byte > 255)
      throw new RangeError("Invalid image byte.");
    return byte;
  });
  return { width, height, data };
}

function textureFrom(d: Doc, images: ReadonlyMap<string, TextureSource>) {
  if (
    d.internalFormat != null ||
    d.compareFunction != null ||
    d.normalized ||
    (d.channel !== undefined && d.channel !== 0)
  )
    throw new TypeError("Unsupported texture format or UV channel.");
  const source = byId(images, d.image);
  const depth = d.isDepthTexture === true;
  if (depth && source.data)
    throw new TypeError("A depth texture cannot contain pixel data.");
  if (d.isCubeDepthTexture === true && (!depth || d.width !== d.height))
    throw new RangeError("Expected a square depth cube.");
  const texture = depth
    ? d.isCubeDepthTexture === true
      ? new CubeDepthTexture(finite(d.width))
      : new DepthTexture(finite(d.width), finite(d.height))
    : Array.isArray(source.data)
      ? new CubeTexture()
      : source.data
        ? new DataTexture()
        : new Texture();
  // Match r187's initial upload flag without marking a shared source dirty.
  if (source.data) texture.needsUpdate = true;
  if (depth) texture.source.uuid = source.uuid;
  else texture.source = source;
  if (typeof d.name === "string") texture.name = d.name;
  if (d.userData !== undefined) texture.userData = { ...doc(d.userData) };
  if (d.colorSpace !== undefined) {
    if (typeof d.colorSpace !== "string")
      throw new TypeError("Invalid texture color space.");
    texture.colorSpace = d.colorSpace;
  }
  if (d.wrap !== undefined) [texture.wrapS, texture.wrapT] = vector(d.wrap, 2);
  for (const k of ["repeat", "offset", "center"] as const)
    if (d[k] !== undefined) texture[k].fromArray(vector(d[k], 2));
  for (const k of [
    "format",
    "type",
    "mapping",
    "minFilter",
    "magFilter",
    "anisotropy",
    "rotation",
    "unpackAlignment",
  ] as const)
    if (d[k] !== undefined) texture[k] = finite(d[k]);
  for (const k of [
    "flipY",
    "generateMipmaps",
    "premultiplyAlpha",
    "mipmapsAutoUpdate",
  ] as const)
    if (d[k] !== undefined) texture[k] = bool(d[k]);
  if (![1, 2, 4, 8].includes(texture.unpackAlignment))
    throw new RangeError("Invalid texture unpack alignment.");
  return texture;
}
function classicLighting(type: unknown) {
  return (
    type === "MeshLambertMaterial" ||
    type === "MeshPhongMaterial" ||
    type === "MeshToonMaterial"
  );
}
function textureSlots(type: unknown): readonly string[] {
  if (type === "ShadowMaterial") return [];
  if (type === "MeshStandardMaterial" || type === "MeshPhysicalMaterial")
    return ["map", "envMap"];
  if (type === "MeshNormalMaterial")
    return ["normalMap", "bumpMap", "displacementMap"];
  if (type === "MeshMatcapMaterial")
    return [
      "matcap",
      "map",
      "normalMap",
      "bumpMap",
      "alphaMap",
      "displacementMap",
    ];
  if (type === "MeshDepthMaterial" || type === "MeshDistanceMaterial")
    return ["map", "alphaMap", "displacementMap"];
  if (classicLighting(type))
    return [
      "map",
      "alphaMap",
      "normalMap",
      "bumpMap",
      "displacementMap",
      "aoMap",
      "lightMap",
      ...(type === "MeshToonMaterial"
        ? ["gradientMap"]
        : ["envMap", "specularMap"]),
      "emissiveMap",
    ];
  return ["map"];
}

function materialFrom(
  d: Doc,
  textures: ReadonlyMap<string, Texture>,
): Material {
  const type = id(d.type);
  const bare = type === "Material",
    shadow = type === "ShadowMaterial",
    basic = type === "MeshBasicMaterial",
    line = type === "LineBasicMaterial" || type === "LineDashedMaterial",
    points = type === "PointsMaterial",
    sprite = type === "SpriteMaterial",
    normal = type === "MeshNormalMaterial",
    distance = type === "MeshDistanceMaterial",
    matcap = type === "MeshMatcapMaterial",
    depth = type === "MeshDepthMaterial" || distance,
    classic = classicLighting(type),
    physical = type === "MeshPhysicalMaterial";
  if (
    !bare &&
    !shadow &&
    !basic &&
    !line &&
    !points &&
    !sprite &&
    !normal &&
    !depth &&
    !matcap &&
    !classic &&
    !physical &&
    type !== "MeshStandardMaterial"
  )
    throw new TypeError("Unsupported material: " + type);
  const supported = textureSlots(type);
  for (const key of Object.keys(d))
    if (
      (key === "map" || key === "matcap" || key.endsWith("Map")) &&
      d[key] != null &&
      !supported.includes(key)
    )
      throw new TypeError("Unsupported texture binding: " + key);
  if (
    (d.blending !== undefined && d.blending !== 1) ||
    d.vertexShader != null ||
    d.fragmentShader != null ||
    d.inputNodes != null ||
    d.uniforms != null ||
    (bare && (d.map != null || d.color !== undefined || d.vertexColors)) ||
    (shadow &&
      (d.vertexColors ||
        d.alphaTest ||
        d.flatShading ||
        (d.fog !== undefined && d.fog !== true))) ||
    d.stencilWrite ||
    (!sprite && !depth && !matcap && !classic && d.alphaHash) ||
    ((normal || depth) && (d.vertexColors || d.color !== undefined)) ||
    (depth && d.flatShading) ||
    d.premultipliedAlpha ||
    d.fog === false ||
    ((bare || basic || line || normal) && d.alphaTest)
  )
    throw new TypeError("Unsupported material render state.");
  const options: MeshPhysicalMaterialParameters = {};
  if (d.map != null) options.map = byId(textures, d.map);
  if (physical || type === "MeshStandardMaterial") {
    if (d.envMap != null) options.envMap = byId(textures, d.envMap);
    if (d.envMapIntensity !== undefined)
      options.envMapIntensity = finite(d.envMapIntensity);
    if (d.envMapRotation !== undefined)
      options.envMapRotation = new Euler().copy(
        parseThreeEuler(d.envMapRotation),
      );
  }
  if (d.name !== undefined) {
    if (typeof d.name !== "string")
      throw new TypeError("Invalid material name.");
    options.name = d.name;
  }
  if (d.shadowSide !== undefined) {
    if (
      d.shadowSide !== null &&
      d.shadowSide !== 0 &&
      d.shadowSide !== 1 &&
      d.shadowSide !== 2
    )
      throw new RangeError("Invalid material shadow side.");
    options.shadowSide = d.shadowSide;
  }
  if (d.side !== undefined) {
    if (d.side !== 0 && d.side !== 1 && d.side !== 2)
      throw new RangeError("Invalid material side.");
    options.side = d.side;
  }
  for (const key of [
    "transparent",
    "depthTest",
    "depthWrite",
    "colorWrite",
    "visible",
    "vertexColors",
    "wireframe",
    "forceSinglePass",
    "allowOverride",
    "alphaToCoverage",
    "polygonOffset",
    "flatShading",
  ] as const)
    if (d[key] !== undefined) options[key] = bool(d[key]);
  for (const key of [
    "color",
    "depthFunc",
    "polygonOffsetFactor",
    "polygonOffsetUnits",
    "opacity",
    "roughness",
    "metalness",
    "emissive",
    "emissiveIntensity",
    "alphaTest",
    "clearcoat",
    "clearcoatRoughness",
    "transmission",
    "thickness",
    "ior",
    "specularIntensity",
    "specularColor",
    "attenuationColor",
    "anisotropy",
    "anisotropyRotation",
    "iridescence",
    "iridescenceIOR",
    "sheen",
    "sheenColor",
    "sheenRoughness",
    "dispersion",
    "retroreflectivity",
    "diffuseRoughness",
  ] as const)
    if (d[key] !== undefined) options[key] = finite(d[key]);
  if (physical) {
    if (d.reflectivity !== undefined)
      options.reflectivity = finite(d.reflectivity);
    if (d.attenuationDistance != null && d.attenuationDistance !== Infinity)
      options.attenuationDistance = finite(d.attenuationDistance);
  }
  const uuid = d.uuid === undefined ? undefined : id(d.uuid);
  if (d.userData !== undefined) options.userData = doc(d.userData);
  let material: Material;
  if (bare) material = new Material(options);
  else if (shadow) material = new ShadowMaterial(options);
  else if (normal || depth || matcap || classic) {
    const resolve = (key: string) =>
      d[key] == null ? undefined : byId(textures, d[key]);
    const surface = {
      ...options,
      displacementMap: resolve("displacementMap"),
      displacementScale: number(d, "displacementScale"),
      displacementBias: number(d, "displacementBias"),
      wireframeLinewidth: number(d, "wireframeLinewidth"),
    };
    const coverage = {
      ...surface,
      map: resolve("map"),
      alphaMap: resolve("alphaMap"),
      alphaHash: d.alphaHash === undefined ? undefined : bool(d.alphaHash),
    };
    if (depth) {
      material = distance
        ? new MeshDistanceMaterial({
            ...coverage,
            referencePosition:
              d.referencePosition === undefined
                ? undefined
                : new Vector3().fromArray(vector(d.referencePosition, 3)),
            nearDistance: number(d, "nearDistance"),
            farDistance: number(d, "farDistance"),
          })
        : new MeshDepthMaterial({
            ...coverage,
            depthPacking: number(d, "depthPacking"),
          });
    } else {
      const mapped = {
        ...surface,
        normalMap: resolve("normalMap"),
        normalMapType: number(d, "normalMapType"),
        normalScale:
          d.normalScale === undefined
            ? undefined
            : new Vector2().fromArray(vector(d.normalScale, 2)),
        bumpMap: resolve("bumpMap"),
        bumpScale: number(d, "bumpScale"),
      };
      if (normal) material = new MeshNormalMaterial(mapped);
      else if (matcap)
        material = new MeshMatcapMaterial({
          ...mapped,
          ...coverage,
          matcap: resolve("matcap"),
        });
      else {
        const lit = {
          ...mapped,
          ...coverage,
          aoMap: resolve("aoMap"),
          aoMapIntensity: number(d, "aoMapIntensity"),
          lightMap: resolve("lightMap"),
          lightMapIntensity: number(d, "lightMapIntensity"),
          emissiveMap: resolve("emissiveMap"),
        };
        if (type === "MeshToonMaterial")
          material = new MeshToonMaterial({
            ...lit,
            gradientMap: resolve("gradientMap"),
          });
        else {
          const reflected = {
            ...lit,
            envMap: resolve("envMap"),
            envMapRotation:
              d.envMapRotation === undefined
                ? undefined
                : new Euler().copy(parseThreeEuler(d.envMapRotation)),
            combine: number(d, "combine"),
            reflectivity: number(d, "reflectivity"),
            refractionRatio: number(d, "refractionRatio"),
            specularMap: resolve("specularMap"),
          };
          material =
            type === "MeshLambertMaterial"
              ? new MeshLambertMaterial(reflected)
              : new MeshPhongMaterial({
                  ...reflected,
                  specular: number(d, "specular"),
                  shininess: number(d, "shininess"),
                });
        }
      }
    }
  } else if (sprite)
    material = new SpriteMaterial({
      ...options,
      rotation: number(d, "rotation"),
      alphaHash: d.alphaHash === undefined ? undefined : bool(d.alphaHash),
      sizeAttenuation:
        d.sizeAttenuation === undefined ? undefined : bool(d.sizeAttenuation),
    });
  else if (points)
    material = new PointsMaterial({
      ...options,
      size: number(d, "size"),
      sizeAttenuation:
        d.sizeAttenuation === undefined ? undefined : bool(d.sizeAttenuation),
    });
  else if (line) {
    const stroke: LineDashedMaterialParameters = {
      ...options,
      linewidth: number(d, "linewidth"),
    };
    if (d.linecap !== undefined) {
      if (
        d.linecap !== "round" &&
        d.linecap !== "butt" &&
        d.linecap !== "square"
      )
        throw new TypeError("Invalid line cap.");
      stroke.linecap = d.linecap;
    }
    if (d.linejoin !== undefined) {
      if (
        d.linejoin !== "round" &&
        d.linejoin !== "bevel" &&
        d.linejoin !== "miter"
      )
        throw new TypeError("Invalid line join.");
      stroke.linejoin = d.linejoin;
    }
    material =
      type === "LineDashedMaterial"
        ? new LineDashedMaterial({
            ...stroke,
            dashSize: number(d, "dashSize"),
            gapSize: number(d, "gapSize"),
            scale: number(d, "scale"),
          })
        : new LineBasicMaterial(stroke);
  } else
    material = basic
      ? new MeshBasicMaterial(options)
      : physical
        ? new MeshPhysicalMaterial(options)
        : new MeshStandardMaterial(options);
  if (uuid !== undefined) material.uuid = uuid;
  return material;
}

function materialTable(input: unknown, textures: ReadonlyMap<string, Texture>) {
  const materials = new Map<string, Material>();
  try {
    for (const record of records(input)) {
      const d = doc(record),
        key = id(d.uuid);
      unique(materials, key);
      materials.set(key, materialFrom(d, textures));
    }
    return materials;
  } catch (error) {
    for (const material of materials.values()) material.dispose();
    throw error;
  }
}

function textureBindings(textures: Record<string, Texture>) {
  const result = new Map<string, Texture>();
  for (const [key, texture] of Object.entries(doc(textures))) {
    if (!(texture instanceof Texture))
      throw new TypeError("Expected a texture for " + key);
    result.set(id(key), texture);
  }
  return result;
}

// Index definitions once. Only images referenced by the material are decoded.
function embeddedRecords(input: unknown) {
  const table = new Map<string, Doc>();
  for (const entry of records(input)) {
    const record = doc(entry),
      uuid = id(record.uuid);
    unique(table, uuid);
    table.set(uuid, record);
  }
  return table;
}

/** Load declarative materials from the same closed set of native surfaces as ObjectLoader. */
export class MaterialLoader extends Loader<Material> {
  textures: Record<string, Texture> = {};

  /** Resolve map UUIDs from these caller-owned textures before consulting embedded images. */
  setTextures(textures: Record<string, Texture>): this {
    this.textures = textures;
    return this;
  }
  /** Create a built-in surface by its serialized type. */
  static createMaterialFromType(type: string): Material {
    return materialFrom({ type }, new Map());
  }
  /** Create a default instance without applying any JSON fields. */
  createMaterialFromType(type: string): Material {
    return MaterialLoader.createMaterialFromType(type);
  }
  /** Parse one material. The caller owns the returned surface and any new embedded texture. */
  parse(input: unknown): Material {
    return this.#read(input, this.textures).material;
  }

  /** Keep request-specific bindings and clean up late cancellation before delivery. */
  override load(
    url: string,
    onLoad?: (material: Material) => void,
    onProgress?: Parameters<Loader<Material>["load"]>[2],
    onError?: (error: unknown) => void,
  ): void {
    const bindings = this.textures;
    let embedded: Texture[] = [];
    void this.request(
      url,
      onLoad,
      onProgress,
      onError ?? reportLoadFailure,
      async (path, assets, options) => {
        const input = await assets.load(path, jsonLoader, options);
        const result = this.#read(input, bindings);
        embedded = result.embedded;
        return result.material;
      },
      (material) => {
        material.dispose();
        for (const texture of embedded) texture.dispose();
      },
    );
  }

  #read(
    input: unknown,
    bindings: Record<string, Texture>,
  ): { material: Material; embedded: Texture[] } {
    const d = doc(input),
      textures = textureBindings(bindings);
    const embedded: Texture[] = [];
    const images = new Map<string, TextureSource>();
    let definitions: Map<string, Doc> | undefined;
    let sources: Map<string, Doc> | undefined;
    try {
      for (const slot of textureSlots(d.type)) {
        if (d[slot] == null) continue;
        const key = id(d[slot]);
        if (textures.has(key)) continue;
        definitions ??= embeddedRecords(d.textures);
        const definition = byId(definitions, key);
        const imageKey = id(definition.image);
        if (!images.has(imageKey)) {
          sources ??= embeddedRecords(d.images);
          const image = imageFrom(byId(sources, imageKey));
          image.uuid = imageKey;
          images.set(imageKey, image);
        }
        const texture = textureFrom(definition, images);
        embedded.push(texture);
        texture.uuid = key;
        texture.validate();
        textures.set(key, texture);
      }
      return { material: materialFrom(d, textures), embedded };
    } catch (error) {
      for (const texture of embedded) texture.dispose();
      throw error;
    }
  }
}

function properties(node: Object3D, d: Doc) {
  if (d.uuid !== undefined) node.uuid = id(d.uuid);
  if (typeof d.name === "string") node.name = d.name;
  if (d.userData !== undefined) node.userData = { ...doc(d.userData) };
  for (const key of [
    "visible",
    "castShadow",
    "receiveShadow",
    "frustumCulled",
    "matrixAutoUpdate",
    "static",
  ] as const)
    if (d[key] !== undefined) node[key] = bool(d[key]);
  if (d.layers !== undefined) node.layers.mask = finite(d.layers);
  if (d.renderOrder !== undefined) node.renderOrder = finite(d.renderOrder);
  if (d.up !== undefined) node.up.fromArray(vector(d.up, 3));
  if (d.pivot !== undefined)
    node.pivot = new Vector3().fromArray(vector(d.pivot, 3));
  if (d.matrix !== undefined) {
    node.matrix.fromArray(vector(d.matrix, 16));
    if (node.matrixAutoUpdate) {
      node.matrix.decompose(node.position, node.quaternion, node.scale, true);
      if (node.pivot)
        node.position
          .copy(node.pivot)
          .applyMatrix4(node.matrix)
          .sub(node.pivot);
    } else node.native.transform.setLocalMatrix(node.matrix);
  } else {
    if (d.position !== undefined)
      node.position.fromArray(vector(d.position, 3));
    if (d.rotation !== undefined)
      node.rotation.copy(parseThreeEuler(d.rotation));
    if (d.quaternion !== undefined)
      node.quaternion.fromArray(vector(d.quaternion, 4));
    if (d.scale !== undefined) node.scale.fromArray(vector(d.scale, 3));
  }
  node.matrixWorldNeedsUpdate = true;
}

function cameraSettings(
  camera: PerspectiveCamera | OrthographicCamera,
  d: Doc,
) {
  if (camera.type !== d.type) throw new TypeError("Invalid camera type.");
  if (camera instanceof PerspectiveCamera) {
    for (const key of [
      "fov",
      "aspect",
      "filmGauge",
      "filmOffset",
      "focus",
    ] as const)
      if (d[key] !== undefined) camera[key] = finite(d[key]);
  } else {
    for (const key of ["left", "right", "top", "bottom"] as const)
      if (d[key] !== undefined) camera[key] = finite(d[key]);
  }
  // A live shadow camera validates near < far on each write. Move the
  // far plane out first when the new interval is beyond the current one.
  if (d.zoom !== undefined) camera.zoom = finite(d.zoom);
  const near = d.near === undefined ? camera.near : finite(d.near);
  const far = d.far === undefined ? camera.far : finite(d.far);
  if (far > camera.far) camera.far = far;
  camera.near = near;
  camera.far = far;
  if (d.view != null) {
    const v = doc(d.view);
    camera.view = {
      enabled: bool(v.enabled),
      fullWidth: finite(v.fullWidth),
      fullHeight: finite(v.fullHeight),
      offsetX: finite(v.offsetX),
      offsetY: finite(v.offsetY),
      width: finite(v.width),
      height: finite(v.height),
    };
  }
  camera.updateProjectionMatrix();
}
function sceneFrom(d: Doc, textures: ReadonlyMap<string, Texture>) {
  const scene = new Scene();
  if (d.environment != null) {
    scene.environment = byId(textures, d.environment);
    if (scene.environment.mapping === UVMapping)
      throw new TypeError("Expected a cube or equirectangular environment.");
  }
  if (d.background != null)
    scene.background =
      typeof d.background === "string"
        ? byId(textures, d.background)
        : new Color(finite(d.background));
  for (const key of [
    "backgroundBlurriness",
    "backgroundIntensity",
    "environmentIntensity",
  ] as const)
    if (d[key] !== undefined) scene[key] = finite(d[key]);
  if (
    scene.backgroundBlurriness < 0 ||
    scene.backgroundBlurriness > 1 ||
    scene.backgroundIntensity < 0 ||
    scene.environmentIntensity < 0
  )
    throw new RangeError("Invalid scene background blur or intensity.");
  for (const key of ["backgroundRotation", "environmentRotation"] as const)
    if (d[key] !== undefined) scene[key].copy(parseThreeEuler(d[key]));
  if (d.fog != null) {
    const f = doc(d.fog);
    if (f.type !== "Fog" && f.type !== "FogExp2")
      throw new TypeError("Unsupported fog.");
    const fog =
      f.type === "Fog"
        ? new Fog(finite(f.color), finite(f.near), finite(f.far))
        : new FogExp2(finite(f.color), finite(f.density));
    if (typeof f.name === "string") fog.name = f.name;
    scene.fog = fog;
  }
  return scene;
}

function instanceArray(input: unknown, size: number) {
  const d = doc(input);
  const values = records(d.array);
  if (
    d.type !== "Float32Array" ||
    d.itemSize !== size ||
    d.normalized ||
    (d.meshPerAttribute !== undefined && d.meshPerAttribute !== 1) ||
    !Array.isArray(d.array) ||
    values.length % size ||
    values.length > maxInstances * size
  )
    throw new RangeError("Invalid instance attribute layout.");
  for (const v of values)
    if (!Number.isFinite(Math.fround(finite(v))))
      throw new RangeError("Invalid instance component.");
  const usage = new G.InstancedBufferAttribute(
    new Float32Array(),
    4,
    false,
    1,
    d.usage as WebglBufferUsage | undefined,
  ).usage;
  return {
    values: values as number[],
    name: typeof d.name === "string" ? d.name : "",
    usage,
  };
}

/** Object JSON trees with one live material per mesh and shared resources by UUID. */
export class ObjectLoader extends JsonLoader<Object3D> {
  /** Decode a UUID-indexed material table with externally supplied textures. */
  parseMaterials(input?: unknown, textures: Record<string, Texture> = {}) {
    return Object.fromEntries(materialTable(input, textureBindings(textures)));
  }
  parseShapes(input?: unknown) {
    const table = Object.create(null) as Record<string, Shape>;
    for (const record of records(input)) {
      const d = doc(record),
        key = id(d.uuid);
      if (Object.hasOwn(table, key))
        throw new RangeError("Duplicate shape UUID: " + key);
      table[key] = new Shape().fromJSON(d);
    }
    return table;
  }
  parseGeometries(input?: unknown, shapes: Record<string, Shape> = {}) {
    const geometries = new Map<string, G.BufferGeometry>();
    const budget = new PrimitiveBudget();
    const geometryRecords = records(input);
    PrimitiveBudget.checkSphereGrids(geometryRecords);
    try {
      for (const record of geometryRecords) {
        const d = doc(record),
          key = id(d.uuid);
        unique(geometries, key);
        const geometry = geometryFrom(d, shapes);
        geometry.uuid = key;
        geometries.set(key, geometry);
        // Explicit vertex data is as large as its file. Generated data is not.
        if (d.type !== "BufferGeometry")
          budget.take(geometry.attributes.position?.count ?? 0);
      }
      return Object.fromEntries(geometries);
    } catch (error) {
      for (const geometry of geometries.values()) geometry.dispose();
      throw error;
    }
  }
  parseAsync(input: unknown) {
    return Promise.resolve().then(() => this.parse(input));
  }
  parse(input: unknown, onLoad?: (result: Object3D) => void) {
    const source = doc(input);
    const skins = new Map<SkinnedMesh<G.BufferGeometry, Material>, Doc>();
    const batches = batchTables(source.object),
      budget = batchBudget();
    const shapes = this.parseShapes(source.shapes);
    // Uninitialized batches own an empty BufferGeometry with no position stream.
    const geometryRecords = batches.empty.size
      ? records(source.geometries).map((entry) => {
          const g = doc(entry);
          if (!batches.empty.has(g.uuid)) return entry;
          const data = doc(g.data);
          if (
            Object.keys(doc(data.attributes)).length ||
            data.index !== undefined
          )
            return entry;
          return {
            ...g,
            data: {
              ...data,
              attributes: {
                position: { array: [], itemSize: 3, type: "Float32Array" },
              },
            },
          };
        })
      : source.geometries;
    const geometries = new Map(
        Object.entries(this.parseGeometries(geometryRecords, shapes)),
      ),
      images = new Map<string, TextureSource>(),
      textures = new Map<string, Texture>(),
      clips = new Map<string, AnimationClip>(),
      nodes = new Map<string, Object3D>();
    let materials = new Map<string, Material>();
    const targets = new Map<DirectionalLight | SpotLight, string>();
    let instanceBudget = maxInstances;
    function create(d: Doc): Object3D {
      const color = number(d, "color"),
        intensity = number(d, "intensity");
      switch (d.type) {
        case "Scene":
          return sceneFrom(d, textures);
        case "Group":
          return new Group();
        case "Bone":
          return new Bone();
        case "LOD":
          return new LOD();
        case "Object3D":
          return new Object3D();
        case "Sprite": {
          const material = byId(materials, d.material);
          if (!(material instanceof SpriteMaterial))
            throw new TypeError("Sprite requires a SpriteMaterial.");
          const center = vector(d.center ?? [0.5, 0.5], 2);
          const sprite = new Sprite(material);
          sprite.center.fromArray(center);
          return sprite;
        }
        case "BatchedMesh": {
          const material = byId(materials, d.material);
          if (!(
            material instanceof MeshBasicMaterial ||
            material instanceof MeshStandardMaterial
          ))
            throw new TypeError("Invalid batch material.");
          instanceBudget -= finite(d.maxInstanceCount);
          if (instanceBudget < 0)
            throw new RangeError("Batch instance budget exceeded.");
          return BatchedMesh.fromBatch(
            {
              object: d,
              source: byId(geometries, d.geometry).native,
              images: batches.images,
              budget,
            },
            material,
          );
        }
        case "Points":
        case "Line":
        case "LineLoop":
        case "LineSegments":
        case "SkinnedMesh":
        case "InstancedMesh":
        case "Mesh": {
          if (Array.isArray(d.material))
            throw new TypeError(
              "Multiple materials on a mesh are unsupported.",
            );
          const geometry = byId(geometries, d.geometry);
          const material = byId(materials, d.material);
          if (d.type === "Points" && material instanceof PointsMaterial)
            return new Points(geometry, material);
          if (material instanceof LineBasicMaterial) {
            if (d.type === "Line") return new Line(geometry, material);
            if (d.type === "LineLoop") return new LineLoop(geometry, material);
            if (d.type === "LineSegments")
              return new LineSegments(geometry, material);
          }
          const instanceSurface =
            material instanceof MeshBasicMaterial ||
            material instanceof MeshStandardMaterial;
          if (
            (d.type === "Mesh" ||
              d.type === "SkinnedMesh" ||
              d.type === "InstancedMesh") &&
            (instanceSurface ||
              material.type === "Material" ||
              material instanceof ShadowMaterial ||
              material instanceof MeshDepthMaterial ||
              material instanceof MeshDistanceMaterial ||
              material instanceof MeshMatcapMaterial ||
              material instanceof MeshLambertMaterial ||
              material instanceof MeshPhongMaterial ||
              material instanceof MeshToonMaterial ||
              material instanceof MeshNormalMaterial)
          ) {
            // A JSON Mesh always names a surface. Only explicit native
            // geometry supplied by a caller can opt into a point mesh.
            if (geometry.native.mode !== "triangles")
              throw new RangeError("Mesh needs complete triangles.");
            if (d.type === "SkinnedMesh") {
              const mesh = new SkinnedMesh(geometry, material);
              skins.set(mesh, d);
              return mesh;
            }
            if (d.type === "InstancedMesh") {
              if (!instanceSurface)
                throw new TypeError(
                  "InstancedMesh requires a basic or standard mesh material.",
                );
              const matrix = instanceArray(d.instanceMatrix, 16);
              const array = matrix.values;
              const capacity = array.length / 16;
              const count = finite(d.count);
              const colors =
                d.instanceColor === undefined
                  ? undefined
                  : instanceArray(d.instanceColor, 3);
              if (
                !Number.isSafeInteger(count) ||
                count < 0 ||
                count > capacity ||
                capacity > instanceBudget ||
                (colors && colors.values.length !== capacity * 3)
              )
                throw new RangeError(
                  "Invalid instance count or color dimensions.",
                );
              instanceBudget -= capacity;
              for (let i = 0; i < count * 16; i += 16)
                if (
                  array[i + 3] !== 0 ||
                  array[i + 7] !== 0 ||
                  array[i + 11] !== 0 ||
                  array[i + 15] !== 1
                )
                  throw new RangeError("Expected affine instance matrices.");
              const mesh = new InstancedMesh(geometry, material, capacity);
              mesh.instanceMatrix.set(array);
              mesh.instanceMatrix.usage = matrix.usage;
              mesh.instanceMatrix.name = matrix.name;
              mesh.count = count;
              if (colors) {
                mesh.instanceColor = new G.InstancedBufferAttribute(
                  Float32Array.from(colors.values),
                  3,
                  false,
                  1,
                  colors.usage,
                );
                mesh.instanceColor.name = colors.name;
              }
              return mesh;
            }
            return new Mesh(geometry, material);
          }
          throw new TypeError("Material does not match object type: " + d.type);
        }
        case "PerspectiveCamera":
          return new PerspectiveCamera();
        case "OrthographicCamera":
          return new OrthographicCamera();
        case "AmbientLight":
          return new AmbientLight(color, intensity);
        case "HemisphereLight":
          return new HemisphereLight(
            color,
            number(d, "groundColor"),
            intensity,
          );
        case "DirectionalLight":
          return new DirectionalLight(color, intensity);
        case "PointLight":
          return new PointLight(
            color,
            intensity,
            number(d, "distance"),
            number(d, "decay"),
          );
        case "SpotLight":
          return new SpotLight(
            color,
            intensity,
            number(d, "distance"),
            number(d, "angle"),
            number(d, "penumbra"),
            number(d, "decay"),
          );
        case "RectAreaLight":
          return new RectAreaLight(
            color,
            intensity,
            number(d, "width"),
            number(d, "height"),
          );
        default:
          throw new TypeError("Unsupported object: " + String(d.type));
      }
    }
    function read(d: Doc, depth = 1) {
      requireHierarchyDepth(depth, "Object JSON");
      const uuid = d.uuid === undefined ? undefined : id(d.uuid);
      if (uuid) unique(nodes, uuid);
      const node = create(d);
      nodes.set(uuid ?? node.uuid, node);
      properties(node, d);
      if (node instanceof Sprite) node.syncResources();
      node.animations = records(d.animations).map((key) => byId(clips, key));
      if (
        node instanceof PerspectiveCamera ||
        node instanceof OrthographicCamera
      )
        cameraSettings(node, d);
      if (node instanceof DirectionalLight || node instanceof SpotLight) {
        if (d.target) targets.set(node, id(d.target));
      }
      if (d.shadow !== undefined) {
        if (!(
          node instanceof DirectionalLight ||
          node instanceof SpotLight ||
          node instanceof PointLight
        ))
          throw new TypeError("Unsupported shadow owner.");
        const shadow = node.shadow,
          s = doc(d.shadow);
        for (const k of [
          "intensity",
          "bias",
          "normalBias",
          "radius",
          "blurSamples",
          "focus",
          "aspect",
          "mapType",
        ] as const)
          if (s[k] !== undefined) shadow[k] = finite(s[k]);
        if (s.mapSize !== undefined)
          shadow.mapSize.fromArray(vector(s.mapSize, 2));
        if (s.camera !== undefined) {
          const camera = doc(s.camera);
          properties(shadow.camera, camera);
          cameraSettings(shadow.camera, camera);
        }
      }
      for (const child of records(d.children))
        node.add(read(doc(child), depth + 1));
      if (node instanceof LOD) {
        if (d.autoUpdate !== undefined) node.autoUpdate = bool(d.autoUpdate);
        restoreLevels(
          node,
          records(d.levels).map((record) => {
            const level = doc(record);
            return {
              object: byId(nodes, level.object),
              distance: finite(level.distance),
              hysteresis: number(level, "hysteresis") ?? 0,
            };
          }),
        );
      }
      return node;
    }
    let root: Object3D;
    try {
      for (const record of records(source.animations)) {
        const d = doc(record),
          key = id(d.uuid);
        unique(clips, key);
        clips.set(key, transformClip(d));
      }
      for (const record of records(source.images)) {
        const d = doc(record),
          key = id(d.uuid);
        if (batches.images.has(key)) {
          if (batches.images.get(key)?.uuid)
            throw new RangeError("Duplicate batch image UUID.");
          batches.images.set(key, d);
          continue;
        }
        unique(images, key);
        const image = imageFrom(d);
        image.uuid = key;
        images.set(key, image);
      }
      for (const record of records(source.textures)) {
        const d = doc(record),
          key = id(d.uuid);
        if (batches.textures.has(key)) {
          if (batches.textures.get(key) !== d.image)
            throw new RangeError("Inconsistent batch texture image.");
          batches.textures.delete(key);
          continue;
        }
        unique(textures, key);
        const texture = textureFrom(d, images);
        texture.uuid = key;
        textures.set(key, texture);
        // Validate storage and sampling even if this texture is currently unused.
        texture.validate();
      }
      materials = materialTable(source.materials, textures);
      root = read(doc(source.object));
      const rigs = new Map<string, Skeleton>();
      for (const record of records(source.skeletons)) {
        const d = doc(record);
        const key = id(d.uuid);
        unique(rigs, key);
        rigs.set(key, new Skeleton().fromJSON(d, nodes));
      }
      for (const [mesh, d] of skins) {
        const mode = d.bindMode ?? "attached";
        if (mode !== "attached" && mode !== "detached")
          throw new RangeError("Unknown skin bind mode.");
        mesh.bindMode = mode;
        const frame = new Matrix4();
        if (d.bindMatrix !== undefined)
          frame.fromArray(vector(d.bindMatrix, 16));
        mesh.bind(byId(rigs, d.skeleton), frame);
      }
      for (const [light, key] of targets) {
        const target = nodes.get(key);
        if (target) light.target = target;
      }
    } catch (error) {
      for (const node of nodes.values())
        if (
          node instanceof InstancedMesh ||
          node instanceof BatchedMesh ||
          node instanceof SkinnedMesh
        )
          node.dispose();
        else if (node instanceof Mesh) node.native.dispose();
        else if (
          node instanceof Line ||
          node instanceof Points ||
          node instanceof Sprite
        )
          node.dispose();
      for (const g of geometries.values()) g.dispose();
      for (const m of materials.values()) m.dispose();
      for (const texture of textures.values()) texture.dispose();
      throw error;
    }
    // A batch owns its independent editable copy of each shape.
    for (const key of batches.standalone) geometries.get(key)?.dispose();
    onLoad?.(root);
    return root;
  }
}
