import { AssetManager, jsonLoader } from "@fourjs/assets";
import { parseThreeBufferGeometry } from "@fourjs/geometry";
import { MAXIMUM_HIERARCHY_DEPTH } from "../hierarchy-limit.js";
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
import { Texture, DataTexture, TextureSource } from "./texture.js";
import { Color, MeshBasicMaterial } from "./basic.js";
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
import { Vector3, Sphere } from "./math.js";
import { Mesh } from "./mesh.js";
import { Path, Shape, ShapeGeometry, ExtrudeGeometry } from "./shapes.js";
import { Group, Object3D, Scene } from "./object3d.js";
import {
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type MeshPhysicalMaterialParameters,
} from "./standard.js";

type Progress = (event: {
  loaded: number;
  total: number;
  lengthComputable: boolean;
}) => void;
abstract class JsonLoader<T> {
  path = "";
  requestHeader: Record<string, string> = {};
  withCredentials = false;
  readonly #active = new Set<AssetManager<AbortSignal>>();
  constructor(public manager?: GeometryLoadingManager) {}
  abstract parse(input: unknown): T;
  setPath(path: string) {
    this.path = path;
    return this;
  }
  setRequestHeader(header: Record<string, string>) {
    this.requestHeader = header;
    return this;
  }
  setWithCredentials(value: boolean) {
    this.withCredentials = value;
    return this;
  }
  abort() {
    for (const assets of this.#active) assets.abort();
    return this;
  }
  load(
    url: string,
    onLoad: (value: T) => void,
    onProgress?: Progress,
    onError?: (error: unknown) => void,
  ) {
    void this.#request(url, onProgress, onLoad).catch((error) => {
      if (onError) onError(error);
      else console.error(error);
    });
  }
  loadAsync(url: string, onProgress?: Progress) {
    return this.#request(url, onProgress);
  }
  async #request(
    url: string,
    onProgress?: Progress,
    onLoad?: (value: T) => void,
  ) {
    const manager = this.manager,
      path = this.path + url,
      resolved = manager?.resolveURL(path) ?? path;
    const assets = new AssetManager<AbortSignal>({
      abortController: () => new AbortController(),
      requestOptions: () => ({
        headers: this.requestHeader,
        credentials: this.withCredentials ? "include" : "same-origin",
      }),
    });
    manager?.itemStart(resolved);
    this.#active.add(assets);
    try {
      const data = await assets.load(resolved, jsonLoader, {
        signal: manager?.abortController?.signal,
        onProgress: onProgress
          ? ({ loaded, total }) =>
              onProgress({
                loaded,
                total: total ?? 0,
                lengthComputable: total !== null,
              })
          : undefined,
      });
      const result = this.parse(data);
      onLoad?.(result);
      return result;
    } catch (error) {
      manager?.itemError(resolved);
      throw error;
    } finally {
      this.#active.delete(assets);
      assets.dispose();
      manager?.itemEnd(resolved);
    }
  }
}

/** Explicit vertex data uses the native bounded decoder, with RGB exposed as a three-component attribute. */
export class BufferGeometryLoader extends JsonLoader<G.BufferGeometry> {
  parse(input: unknown) {
    const source = doc(input),
      data = doc(source.data),
      attrs = doc(data.attributes);
    if (
      source.type === "InstancedBufferGeometry" ||
      (data.morphAttributes !== undefined &&
        Object.keys(doc(data.morphAttributes)).length > 0) ||
      attrs.skinIndex ||
      attrs.skinWeight ||
      attrs.uv1 ||
      attrs.tangent
    )
      throw new TypeError(
        "Unsupported instanced, morph, skin, secondary UV or tangent geometry.",
      );
    for (const [key, attribute] of Object.entries(attrs)) {
      if (
        doc(attribute).isInstancedBufferAttribute ||
        (!["position", "color", "normal", "uv"].includes(key) &&
          !G.BufferAttribute.acceptsName(key))
      )
        throw new TypeError("Unsupported geometry attribute: " + key);
    }
    const rgb = attrs.color !== undefined && doc(attrs.color).itemSize === 3;
    const asset = parseThreeBufferGeometry(source);
    const geometry = rgb
      ? geometryWithRgb(asset.geometry)
      : new G.BufferGeometry(asset.geometry);
    // Native vertex streams carry the usage hint, but neither of these fields.
    for (const [key, value] of Object.entries(attrs)) {
      const { name, gpuType } = doc(value);
      if (name !== undefined) {
        if (typeof name !== "string")
          throw new TypeError("Expected a geometry attribute name.");
        geometry.attributes[key].name = name;
      }
      if (gpuType !== undefined)
        geometry.attributes[key].gpuType = finite(gpuType);
    }
    geometry.name = asset.name;
    geometry.userData = { ...asset.userData };
    const b = asset.boundingSphere;
    const boundingSphere = b
      ? new Sphere(new Vector3().fromArray(b.center), b.radius)
      : null;
    return Object.assign(geometry, { boundingSphere });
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
// Path keeps the native curve records. Copy the controls once so an imported
// outline can be edited without changing the caller's JSON.
function restorePath<T extends Path>(path: T, data: Doc): T {
  path.autoClose = bool(data.autoClose ?? false);
  path.currentPoint.fromArray(vector(data.currentPoint, 2));
  for (const value of records(data.curves)) {
    const curve = doc(value);
    if (
      ![
        "LineCurve",
        "QuadraticBezierCurve",
        "CubicBezierCurve",
        "SplineCurve",
        "EllipseCurve",
        "ArcCurve",
      ].includes(id(curve.type))
    )
      throw new TypeError("Unsupported shape curve: " + String(curve.type));
    path.curves.push(structuredClone(curve));
  }
  return path;
}
function geometryFrom(d: Doc, table: Record<string, Shape>) {
  const type = id(d.type);
  if (type === "BufferGeometry") return new BufferGeometryLoader().parse(d);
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

/** Reads the r187 AnimationLoader array format. */
export class AnimationLoader extends JsonLoader<AnimationClip[]> {
  parse(input: unknown) {
    if (!Array.isArray(input))
      throw new TypeError("Expected an array of animation clips.");
    return records(input).map((item) => AnimationClip.parse(item));
  }
}

function imageFrom(record: Doc) {
  // TextureSource.toJSON emits the empty string for a texture with no image.
  if (record.url === "") return new TextureSource();
  if (typeof record.url === "string" || Array.isArray(record.url))
    throw new TypeError(
      "Expected an embedded unsigned-byte image, not an external URL or cube texture.",
    );
  const image = doc(record.url);
  if (image.type !== "Uint8Array" && image.type !== "Uint8ClampedArray")
    throw new TypeError("Expected unsigned-byte image data.");
  const width = finite(image.width),
    height = finite(image.height);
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
  return new TextureSource({ width, height, data });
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
  const texture = source.data ? new DataTexture() : new Texture();
  // Match r187's initial upload flag without marking a shared source dirty.
  if (source.data) texture.needsUpdate = true;
  texture.source = source;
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
type Surface = MeshBasicMaterial | MeshStandardMaterial;
function materialFrom(d: Doc, textures: ReadonlyMap<string, Texture>): Surface {
  const type = id(d.type);
  const basic = type === "MeshBasicMaterial",
    physical = type === "MeshPhysicalMaterial";
  if (!basic && !physical && type !== "MeshStandardMaterial")
    throw new TypeError("Unsupported material: " + type);
  for (const key of Object.keys(d))
    if (key.endsWith("Map") && d[key] != null)
      throw new TypeError("Unsupported texture binding: " + key);
  if (
    (d.blending !== undefined && d.blending !== 1) ||
    (d.depthFunc !== undefined && d.depthFunc !== 3) ||
    d.stencilWrite ||
    d.polygonOffset ||
    d.alphaHash ||
    d.alphaToCoverage ||
    d.premultipliedAlpha ||
    d.fog === false ||
    (basic && d.alphaTest)
  )
    throw new TypeError("Unsupported material render state.");
  const options: MeshPhysicalMaterialParameters = {};
  if (d.map != null) options.map = byId(textures, d.map);
  if (typeof d.name === "string") options.name = d.name;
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
    "flatShading",
  ] as const)
    if (d[key] !== undefined) options[key] = bool(d[key]);
  for (const key of [
    "color",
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
  const userData = doc(d.userData ?? {});
  const material = basic
    ? new MeshBasicMaterial(options)
    : physical
      ? new MeshPhysicalMaterial(options)
      : new MeshStandardMaterial(options);
  material.userData = { ...userData };
  return material;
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
  for (const key of ["zoom", "near", "far"] as const)
    if (d[key] !== undefined) camera[key] = finite(d[key]);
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
function sceneFrom(d: Doc) {
  const scene = new Scene();
  if (d.environment != null)
    throw new TypeError("Environment textures are unsupported.");
  if (d.background != null) scene.background = new Color(finite(d.background));
  for (const key of [
    "backgroundBlurriness",
    "backgroundIntensity",
    "environmentIntensity",
  ] as const)
    if (d[key] !== undefined) scene[key] = finite(d[key]);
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

/** Object JSON trees with one live material per mesh and shared resources by UUID. */
export class ObjectLoader extends JsonLoader<Object3D> {
  parseShapes(input?: unknown) {
    const table = Object.create(null) as Record<string, Shape>;
    for (const record of records(input)) {
      const d = doc(record),
        key = id(d.uuid);
      if (Object.hasOwn(table, key))
        throw new RangeError("Duplicate shape UUID: " + key);
      const shape = restorePath(new Shape(), d);
      shape.uuid = key;
      shape.holes = records(d.holes).map((hole) =>
        restorePath(new Path(), doc(hole)),
      );
      table[key] = shape;
    }
    return table;
  }
  parseGeometries(input?: unknown, shapes: Record<string, Shape> = {}) {
    const geometries = new Map<string, G.BufferGeometry>();
    const budget = new PrimitiveBudget();
    try {
      for (const record of records(input)) {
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
    if (records(source.skeletons).length)
      throw new TypeError("Unsupported Object JSON table: skeletons");
    const shapes = this.parseShapes(source.shapes);
    const geometries = new Map(
        Object.entries(this.parseGeometries(source.geometries, shapes)),
      ),
      images = new Map<string, TextureSource>(),
      textures = new Map<string, Texture>(),
      clips = new Map<string, AnimationClip>(),
      materials = new Map<string, Surface>(),
      nodes = new Map<string, Object3D>();
    const targets = new Map<DirectionalLight | SpotLight, string>();
    function create(d: Doc): Object3D {
      const color = number(d, "color"),
        intensity = number(d, "intensity");
      switch (d.type) {
        case "Scene":
          return sceneFrom(d);
        case "Group":
          return new Group();
        case "Object3D":
          return new Object3D();
        case "Mesh":
          if (Array.isArray(d.material))
            throw new TypeError(
              "Multiple materials on a mesh are unsupported.",
            );
          return new Mesh(
            byId(geometries, d.geometry),
            byId(materials, d.material),
          );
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
      if (depth > MAXIMUM_HIERARCHY_DEPTH)
        throw new RangeError(
          "Object JSON hierarchy is deeper than " +
            MAXIMUM_HIERARCHY_DEPTH +
            " levels.",
        );
      const uuid = d.uuid === undefined ? undefined : id(d.uuid);
      if (uuid) unique(nodes, uuid);
      const node = create(d);
      nodes.set(uuid ?? node.uuid, node);
      properties(node, d);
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
      return node;
    }
    let root: Object3D;
    try {
      for (const record of records(source.animations)) {
        const d = doc(record),
          key = id(d.uuid);
        unique(clips, key);
        clips.set(key, AnimationClip.parse(d));
      }
      for (const record of records(source.images)) {
        const d = doc(record),
          key = id(d.uuid);
        unique(images, key);
        const image = imageFrom(d);
        image.uuid = key;
        images.set(key, image);
      }
      for (const record of records(source.textures)) {
        const d = doc(record),
          key = id(d.uuid);
        unique(textures, key);
        const texture = textureFrom(d, images);
        texture.uuid = key;
        textures.set(key, texture);
        // Validate storage and sampling even if this texture is currently unused.
        texture.validate();
      }
      for (const record of records(source.materials)) {
        const d = doc(record),
          key = id(d.uuid);
        unique(materials, key);
        const m = materialFrom(d, textures);
        m.uuid = key;
        materials.set(key, m);
      }
      root = read(doc(source.object));
      for (const [light, key] of targets) {
        const target = nodes.get(key);
        if (target) light.target = target;
      }
    } catch (error) {
      for (const node of nodes.values())
        if (node instanceof Mesh) node.native.dispose();
      for (const g of geometries.values()) g.dispose();
      for (const m of materials.values()) m.dispose();
      for (const texture of textures.values()) texture.dispose();
      throw error;
    }
    onLoad?.(root);
    return root;
  }
}
