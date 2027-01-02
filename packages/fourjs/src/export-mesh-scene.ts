import { encodeBase64 } from "@fourjs/diagnostics";
import {
  prepareMeshHierarchyGlb,
  geometryPrimitiveRange,
  type BufferGeometry,
  type GlbPunctualLight,
  type GlbCamera,
  type GlbMeshNode,
  type GlbSurface,
  type GlbSkin,
} from "@fourjs/geometry";
import {
  StandardMaterial,
  UnlitMaterial,
  type MaterialTexture,
  type Material,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh, PointCloud } from "@fourjs/render";
import {
  Camera,
  MorphWeights,
  DirectionalLight,
  PointLight,
  SpotLight,
  OrthographicCamera,
  PerspectiveCamera,
  Node,
  type Skeleton,
} from "@fourjs/scene";

import {
  exportTransformClips,
  type MeshSceneClip,
} from "./export-transform-clips.js";
import { materialTextureWriter } from "./glb-material-textures.js";
import { threeSkinBinding } from "./three-object-rigs.js";
import {
  textureConversions,
  type DecompressTexture,
  type DeferTexturePixels,
} from "./export-texture-pixels.js";

type ExtensionWriters<T> = ReadonlyMap<
  string,
  (source: T) => Readonly<Record<string, unknown>> | undefined
>;

function writeExtensions<T>(
  source: T,
  writers?: ExtensionWriters<T>,
): Record<string, unknown> | undefined {
  let result: Record<string, unknown> | undefined;
  if (writers)
    for (const [name, write] of writers) {
      const payload = write(source);
      if (payload === undefined) continue;
      result ??= Object.create(null) as Record<string, unknown>;
      result[name] = payload;
    }
  return result;
}

/** Controls whether the geometry export also writes native standard surfaces. */
export interface MeshSceneGlbOptions {
  /** Index of the opening scene. Pass null to leave the default scene unspecified. */
  readonly defaultScene?: number | null;
  /** Include optional extension objects from each node’s gltfExtensions metadata. */
  readonly includeCustomExtensions?: boolean;
  /** Return extras for a scene container (no indices) or a node. A pivot can place the node's mesh at a separate content index. */
  readonly nodeExtras?: (
    source: Node,
    index?: number,
    contentIndex?: number,
  ) => unknown;
  /** Supply authored geometry and material without changing a live mesh or point cloud. */
  readonly meshResources?: (
    source: Node,
  ) => { geometry: BufferGeometry; material: Material } | undefined;
  /** Named optional extension writers. Return undefined to omit an extension on a node. */
  readonly nodeExtensionWriters?: ExtensionWriters<Node>;
  /** Run once per emitted mesh definition, receiving its first scene mesh. */
  readonly meshExtensionWriters?: ExtensionWriters<
    Mesh<Material | readonly Material[]>
  >;
  /** Run once per emitted glTF texture definition after image and sampler reuse. */
  readonly textureExtensionWriters?: ExtensionWriters<MaterialTexture>;
  /** Run once per distinct exported material. Requires material export to be enabled. */
  readonly materialExtensionWriters?: ExtensionWriters<
    StandardMaterial | UnlitMaterial
  >;
  /** Omit invisible nodes and their descendants. Explicit skin, animation and instance targets must be exported. */
  readonly onlyVisible?: boolean;
  /** Emit authored translation, rotation and scale for all nodes, including static nodes. */
  readonly trs?: boolean;
  /** Copyright notice written to the glTF asset metadata. */
  readonly copyright?: string;
  readonly materials?: boolean;
  /** Maximum width and height of embedded texture images. Defaults to unbounded. */
  readonly maxTextureSize?: number;
  /** Instance attribute streams for each source mesh, expressed in its local frame. */
  readonly instances?: ReadonlyMap<Node, NonNullable<GlbMeshNode["instances"]>>;
  readonly animations?: readonly MeshSceneClip[];
  /** Runs before subtree traversal, so changes to the source are included in this export. */
  readonly beforeExport?: (root: Node) => void;
  /** Runs after successful serialization. Source changes here affect subsequent exports. */
  readonly afterExport?: (root: Node) => void;
  /** Include perspective and centered orthographic lenses. Core glTF has no off-axis or tiled camera lens. */
  readonly cameras?: boolean;
  /** Include native directional, point and spot lights using KHR_lights_punctual. */
  readonly lights?: boolean;
}

type ResourcePayload = Readonly<Record<string, unknown>> | undefined;
type AsyncWriters<T> = ReadonlyMap<
  string,
  (source: T) => ResourcePayload | PromiseLike<ResourcePayload>
>;

/** Resource conversion and lifecycle callbacks may await application-owned data. */
export interface MeshSceneGlbAsyncOptions extends Omit<
  MeshSceneGlbOptions,
  | "materialExtensionWriters"
  | "textureExtensionWriters"
  | "beforeExport"
  | "afterExport"
> {
  /** Converts a live 2D block-compressed texture to bottom-up RGBA8 in the source color space. Called once per texture in this export. */
  readonly decompressTexture?: DecompressTexture;
  readonly materialExtensionWriters?: AsyncWriters<
    StandardMaterial | UnlitMaterial
  >;
  readonly textureExtensionWriters?: AsyncWriters<MaterialTexture>;
  readonly beforeExport?: (root: Node) => void | PromiseLike<void>;
  readonly afterExport?: (root: Node) => void | PromiseLike<void>;
}

type ApplyExtensions = Parameters<
  NonNullable<GlbSurface["deferExtensions"]>
>[0];
type DeferredWriter<T> = (source: T, apply: ApplyExtensions) => void;

function deferredWriters<T>(
  writers: AsyncWriters<T> | undefined,
  tasks: (() => Promise<void>)[],
): DeferredWriter<T> | undefined {
  if (!writers?.size) return undefined;
  return (source, apply) =>
    tasks.push(async () => {
      for (const [name, write] of writers) {
        const payload = await write(source);
        if (payload !== undefined) apply({ [name]: payload });
      }
    });
}

/** Reads the native local-light axis, intensity and range conventions used by the glTF importer. */
function readLight(node: Node): GlbPunctualLight | undefined {
  if (!(
    node instanceof DirectionalLight ||
    node instanceof PointLight ||
    node instanceof SpotLight
  ))
    return undefined;
  const common = {
    name: node.name || undefined,
    color: node.color,
    intensity: node.intensity,
  };
  if (node instanceof DirectionalLight)
    return { ...common, type: "directional" };
  const range = node.range === 0 ? undefined : node.range;
  if (node instanceof PointLight) return { ...common, type: "point", range };
  return {
    ...common,
    type: "spot",
    range,
    spot: {
      // glTF requires a strictly smaller inner cone, including for a
      // hard-edged spot. Keep the separation through Float32 conversion.
      innerConeAngle:
        node.innerConeAngle === node.outerConeAngle
          ? node.outerConeAngle * (1 - 1e-7)
          : node.innerConeAngle,
      outerConeAngle: node.outerConeAngle,
    },
  };
}

/** Translates the authored lens into its core glTF camera representation. */
function readCamera(camera: Camera, root: Node): GlbCamera {
  if (!(
    camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera
  )) {
    throw new RangeError(
      "glTF camera export requires a perspective or orthographic lens.",
    );
  }
  // Core glTF ignores scale for camera views. Compose only the exported
  // hierarchy, since ancestors outside the exported root are not serialized.
  if (!camera.ignoreViewScale) {
    const pose = camera.transform.localMatrix.clone();
    let node: Node = camera;
    while (node !== root && node.parent) {
      node = node.parent;
      pose.premultiply(node.transform.localMatrix);
    }
    // A proper rigid basis has unit-length axes and unit oriented volume.
    if (
      Math.abs(pose.getMaxScaleOnAxis() - 1) > 1e-6 ||
      Math.abs(pose.determinant() - 1) > 1e-6
    ) {
      throw new RangeError("glTF cannot preserve scale in a camera view.");
    }
  }
  if (camera.view?.enabled) {
    throw new RangeError("glTF cannot represent an active camera view offset.");
  }
  if (camera instanceof PerspectiveCamera) {
    if (camera.filmOffset !== 0)
      throw new RangeError(
        "glTF perspective cameras cannot encode a shifted film plane.",
      );
    return {
      type: "perspective",
      perspective: {
        yfov: camera.getEffectiveFOV(),
        aspectRatio: camera.autoAspect ? undefined : camera.aspect,
        znear: camera.near,
        zfar: camera.far === Infinity ? undefined : camera.far,
      },
    };
  }
  if (camera.left !== -camera.right || camera.bottom !== -camera.top) {
    throw new RangeError(
      "glTF orthographic cameras require centered bounds. Center the frustum or export Object JSON to keep off-center camera bounds.",
    );
  }
  return {
    type: "orthographic",
    orthographic: {
      xmag: camera.right / camera.zoom,
      ymag: camera.top / camera.zoom,
      znear: camera.near,
      zfar: camera.far,
    },
  };
}

/** Captures uniform standard material state, including authored HDR emission and opacity. */
function readSurface(
  material: StandardMaterial | UnlitMaterial,
  textures: GlbSurface["textures"],
): GlbSurface {
  // Both modes use straight-alpha RGB. glTF BLEND leaves the destination
  // alpha convention to the viewer.
  if (
    material.transparent &&
    material.blendMode !== "normal" &&
    material.blendMode !== "source-over"
  )
    throw new RangeError("glTF requires normal alpha blending.");
  if (material.side === "back")
    throw new RangeError(
      "glTF has no back-face-only material. Reverse the source triangles or select front or double sides before export.",
    );
  const standard = material.kind === "standard" ? material : undefined;
  const [r, g, b, a] =
    material.kind === "unlit" ? material.color : material.baseColor;
  return {
    textures,
    doubleSided: material.side === "double",
    color: [r, g, b, a * material.opacity],
    metalness: standard?.metalness ?? 0,
    roughness: standard?.roughness ?? 1,
    emissive: standard?.emissive ?? [0, 0, 0],
    ior: standard?.ior ?? 1.5,
    anisotropy: standard?.anisotropy,
    anisotropyRotation: -(standard?.anisotropyRotation ?? 0),
    iridescence: standard?.iridescence,
    iridescenceIOR: standard?.iridescenceIOR,
    iridescenceThicknessRange: standard?.iridescenceThicknessRange,
    sheenColor: standard?.sheenColor,
    sheenRoughness: standard?.sheenRoughness,
    diffuseTransmission: standard?.diffuseTransmission,
    diffuseTransmissionColor: standard?.diffuseTransmissionColor,
    diffuseRoughness: standard?.diffuseRoughness,
    dispersion: standard?.dispersion,
    thickness: standard?.thickness,
    attenuationColor: standard?.attenuationColor,
    attenuationDistance: standard?.attenuationDistance,
    transmission: standard?.transmission,
    clearcoat: standard?.clearcoat,
    clearcoatRoughness: standard?.clearcoatRoughness,
    specularIntensity: standard?.specularIntensity,
    specularColor: standard?.specularColor,
    transparent: material.transparent,
    alphaCutoff: standard?.alphaCutoff,
    vertexColors: material.vertexColors,
    unlit: standard?.unlit ?? true,
  };
}

/** Exports the mesh geometry, morph weights, names and local transforms of a native subtree.
 * Options select native materials, camera lenses, punctual lights and animation clips.
 * Non-mesh nodes preserve their transform and children. Pass an array of scene containers
 * to export their children as named glTF scenes sharing one resource table.
 */
export function exportMeshSceneGlb(
  root: Node | readonly Node[],
  options: MeshSceneGlbOptions = {},
): ArrayBuffer {
  const sources = root instanceof Node ? [root] : root;
  if (!sources.length) throw new RangeError("Provide at least one glTF scene.");
  for (const source of sources) options.beforeExport?.(source);
  const encode = prepareScene(root, sources, options)();
  const bytes = encode();
  for (const source of sources) options.afterExport?.(source);
  return bytes;
}

/** Waits for resource writers and lifecycle callbacks before returning a complete binary GLB. */
export async function exportMeshSceneGlbAsync(
  root: Node | readonly Node[],
  options: MeshSceneGlbAsyncOptions = {},
): Promise<ArrayBuffer> {
  const sources = root instanceof Node ? [root] : root;
  if (!sources.length) throw new RangeError("Provide at least one glTF scene.");
  const {
    materialExtensionWriters,
    textureExtensionWriters,
    decompressTexture,
    beforeExport,
    afterExport,
    ...sync
  } = options;
  for (const source of sources) await beforeExport?.(source);
  const tasks: (() => Promise<void>)[] = [];
  const conversions = textureConversions(
    decompressTexture,
    options.maxTextureSize ?? Infinity,
    "glTF",
  );
  const prepare = prepareScene(
    root,
    sources,
    sync,
    deferredWriters(materialExtensionWriters, tasks),
    deferredWriters(textureExtensionWriters, tasks),
    conversions?.defer,
  );
  if (conversions) await conversions.resolve();
  const encode = prepare();
  for (const task of tasks) await task();
  const bytes = encode();
  for (const source of sources) await afterExport?.(source);
  return bytes;
}

function prepareScene(
  root: Node | readonly Node[],
  sources: readonly Node[],
  options: MeshSceneGlbOptions,
  deferMaterial?: DeferredWriter<StandardMaterial | UnlitMaterial>,
  deferTexture?: DeferredWriter<MaterialTexture>,
  deferPixels?: DeferTexturePixels,
) {
  const writeTextures = materialTextureWriter(
    options.textureExtensionWriters &&
      ((texture) => writeExtensions(texture, options.textureExtensionWriters)),
    deferTexture,
    options.maxTextureSize,
    deferPixels,
  );
  const surfaces = new Map<StandardMaterial | UnlitMaterial, GlbSurface>();
  function surfaceFor(material: unknown): GlbSurface | undefined {
    if (!options.materials) return undefined;
    if (!(
      material instanceof StandardMaterial || material instanceof UnlitMaterial
    ))
      throw new RangeError(
        "Material export requires a StandardMaterial or UnlitMaterial.",
      );
    let surface = surfaces.get(material);
    if (!surface) {
      surface = {
        ...readSurface(material, writeTextures(material)),
        deferExtensions:
          deferMaterial && ((apply) => deferMaterial(material, apply)),
        customExtensions: writeExtensions(
          material,
          options.materialExtensionWriters,
        ),
      };
      surfaces.set(material, surface);
    }
    return surface;
  }
  const ordered: Node[] = [],
    owners: Node[] = [];
  const indices = new Map<Node, number>();
  function append(node: Node, owner: Node) {
    const existing = indices.get(node);
    if (existing !== undefined) return existing;
    const index = ordered.length;
    indices.set(node, index);
    ordered.push(node);
    owners.push(owner);
    return index;
  }
  const scenes = sources.map((source) => ({
    name: root instanceof Node ? undefined : source.name,
    extras:
      root instanceof Node
        ? undefined
        : options.nodeExtras
          ? options.nodeExtras(source)
          : source.metadata["gltfExtras"],
    extensions:
      !(root instanceof Node) && options.includeCustomExtensions
        ? source.metadata["gltfExtensions"]
        : undefined,
    nodes: (root instanceof Node ? [root] : source.children)
      .filter((n) => !options.onlyVisible || n.visible)
      .map((n) => append(n, source)),
  }));
  const skins = new Map<Skeleton | Node, GlbSkin>();
  const nodes: GlbMeshNode[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const node = ordered[i];
    for (const child of node.children) {
      if (options.onlyVisible && !child.visible) continue;
      append(child, owners[i]);
    }
  }
  // Keep authored indices stable. Payload nodes for pivoted objects follow the authored nodes.
  const pivotContents = new Map<number, number>();
  for (const [index, node] of ordered.entries()) {
    const { pivot, matrixAutoUpdate } = node.transform;
    if (matrixAutoUpdate && (pivot.x || pivot.y || pivot.z))
      pivotContents.set(index, ordered.length + pivotContents.size);
  }
  if (options.instances)
    for (const node of options.instances.keys()) {
      if (!(node instanceof Mesh) || !indices.has(node))
        throw new RangeError(
          "glTF instances must refer to a mesh in the exported subtree.",
        );
    }
  const animations = exportTransformClips(
    options.animations ?? [],
    sources[0],
    indices,
  );
  const animatedNodes = new Set(
    animations.flatMap((clip) => clip.channels.map((channel) => channel.node)),
  );
  // Isolate animated translations so generic glTF players and loaders that restore
  // editable pivots agree on the position track without modifying Hermite tangents.
  const rotatingPivots = new Map<number, number>();
  for (const clip of animations)
    for (const channel of clip.channels) {
      if (
        channel.path === "translation" &&
        pivotContents.has(channel.node) &&
        !rotatingPivots.has(channel.node)
      )
        rotatingPivots.set(
          channel.node,
          ordered.length + pivotContents.size + rotatingPivots.size,
        );
    }
  for (const [index, node] of ordered.entries()) {
    const contentIndex = pivotContents.get(index);
    const children = node.children
      .filter((child) => indices.has(child))
      .map((child) => indices.get(child)!);
    node.transform.updateLocalMatrix();
    let skin: GlbSkin | undefined;
    if (node instanceof Mesh && node.skeleton) {
      const rig = node.skeleton;
      // A single joint hierarchy may drive multiple mesh-local bind frames.
      // glTF has no equivalent of a detached mesh's independently animated
      // transform outside the bone palette.
      const binding = threeSkinBinding(rig, node);
      if (binding?.detached)
        throw new RangeError(
          "glTF requires an attached skin. Rebind the detached mesh before exporting.",
        );
      const key = binding ? node : rig;
      skin = skins.get(key);
      if (!skin) {
        const joints = rig.bones.map((bone) => {
          const index = indices.get(bone);
          if (index === undefined)
            throw new RangeError(
              "A skeleton bone lies outside the exported subtree.",
            );
          return pivotContents.get(index) ?? index;
        });
        let inverseBindMatrices = rig.inverseBindMatrices;
        if (binding) {
          // glTF applies inverse binds directly to mesh-local positions.
          // Fold in the Three bind frame without modifying a live skeleton.
          inverseBindMatrices = inverseBindMatrices.slice();
          const joint = new Matrix4();
          for (let i = 0; i < inverseBindMatrices.length; i += 16) {
            joint.fromArray(inverseBindMatrices, i).multiply(binding.matrix);
            inverseBindMatrices.set(joint.elements, i);
          }
        }
        skin = { joints, inverseBindMatrices };
        skins.set(key, skin);
      }
    }
    let surface: GlbSurface | undefined;
    let draws: GlbMeshNode["draws"];
    const resources =
      node instanceof Mesh || node instanceof PointCloud
        ? options.meshResources?.(node)
        : undefined;
    if (resources) surface = surfaceFor(resources.material);
    else if (node instanceof Mesh) {
      if (Array.isArray(node.material)) {
        const slots: readonly unknown[] = node.material;
        draws = node.bindGeometry.groups.flatMap((group) => {
          const material = slots[group.materialIndex];
          if (
            !material ||
            !geometryPrimitiveRange(node.bindGeometry, group).count
          )
            return [];
          return [
            {
              start: group.start,
              count: group.count,
              surface: surfaceFor(material),
            },
          ];
        });
      } else surface = surfaceFor(node.material);
    }
    let trs: GlbMeshNode["trs"];
    if (options.trs || contentIndex !== undefined || animatedNodes.has(index)) {
      const { matrixAutoUpdate, pivot, position, rotation, scale } =
        node.transform;
      if (!matrixAutoUpdate)
        throw new RangeError("glTF TRS export requires authored TRS.");
      trs = {
        translation: [
          position.x + pivot.x,
          position.y + pivot.y,
          position.z + pivot.z,
        ],
        rotation: [rotation.x, rotation.y, rotation.z, rotation.w],
        scale: [scale.x, scale.y, scale.z],
      };
    }
    const content: GlbMeshNode = {
      light: options.lights ? readLight(node) : undefined,
      camera:
        options.cameras && node instanceof Camera
          ? readCamera(node, owners[index])
          : undefined,
      surface,
      draws,
      instances: options.instances?.get(node),
      skin,
      writeMeshExtensions:
        node instanceof Mesh && options.meshExtensionWriters
          ? () => writeExtensions(node, options.meshExtensionWriters)
          : undefined,
      geometry:
        resources?.geometry ??
        (node instanceof Mesh ? node.bindGeometry : undefined),
      targetNames:
        node instanceof Mesh
          ? node.getComponent(MorphWeights)?.targetNames
          : undefined,
      weights:
        node instanceof Mesh && node.morphTargetWeights
          ? Array.from(node.morphTargetWeights)
          : undefined,
      children,
    };
    const authored = {
      name: node.name || undefined,
      extras: options.nodeExtras
        ? options.nodeExtras(
            node,
            rotatingPivots.get(index) ?? index,
            contentIndex ?? index,
          )
        : node.metadata["gltfExtras"],
      generatedExtensions: writeExtensions(node, options.nodeExtensionWriters),
      customExtensions: options.includeCustomExtensions
        ? node.metadata["gltfExtensions"]
        : undefined,
      trs,
      matrix: trs ? undefined : Array.from(node.transform.localMatrix.elements),
    };
    if (contentIndex === undefined) nodes[index] = { ...authored, ...content };
    else {
      const { x, y, z } = node.transform.pivot;
      const extras = authored.extras;
      const objectExtras =
        extras && typeof extras === "object" && !Array.isArray(extras)
          ? extras
          : undefined;
      const rotating = rotatingPivots.get(index);
      if (rotating !== undefined) {
        const { position } = node.transform;
        nodes[index] = {
          trs: {
            translation: [position.x, position.y, position.z],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
          children: [rotating],
        };
      }
      nodes[rotating ?? index] = {
        ...authored,
        trs: rotating === undefined ? trs : { ...trs!, translation: [x, y, z] },
        extras: { ...objectExtras, pivot: [x, y, z] },
        children: [contentIndex],
      };
      nodes[contentIndex] = {
        ...content,
        extras: objectExtras === undefined ? extras : undefined,
        trs: {
          translation: [-x, -y, -z],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      };
    }
  }
  return () =>
    prepareMeshHierarchyGlb(
      nodes,
      scenes,
      animations.map((clip) => ({
        ...clip,
        channels: clip.channels.map((channel) => {
          const index =
            channel.path === "weights"
              ? pivotContents.get(channel.node)
              : channel.path === "translation"
                ? undefined
                : rotatingPivots.get(channel.node);
          return index === undefined ? channel : { ...channel, node: index };
        }),
      })),
      options.copyright,
      options.defaultScene,
    );
}

/** Writes a self-contained glTF 2.0 JSON file with binary data embedded in a base64 buffer URI. */
export function exportMeshSceneGltf(
  root: Node | readonly Node[],
  options: MeshSceneGlbOptions = {},
): string {
  return embeddedGltf(exportMeshSceneGlb(root, options));
}

/** Asynchronously writes a standalone JSON glTF with an embedded binary buffer. */
export async function exportMeshSceneGltfAsync(
  root: Node | readonly Node[],
  options: MeshSceneGlbAsyncOptions = {},
): Promise<string> {
  return embeddedGltf(await exportMeshSceneGlbAsync(root, options));
}

function embeddedGltf(glb: ArrayBuffer): string {
  const jsonLength = new DataView(glb).getUint32(12, true);
  const json = new TextDecoder()
    .decode(new Uint8Array(glb, 20, jsonLength))
    .trimEnd();
  const binaryHeader = 20 + jsonLength;
  if (binaryHeader === glb.byteLength) return json;
  const document = JSON.parse(json) as { buffers: [{ uri?: string }] };
  document.buffers[0].uri =
    "data:application/octet-stream;base64," +
    encodeBase64(glb.slice(binaryHeader + 8));
  return JSON.stringify(document);
}
