import { requireReadableFields } from "../../gl-buffer-attribute.js";
import { reportLoadFailure } from "../../console.js";
import {
  parseThreeAnimationClip,
  parseThreeTrackPath,
} from "@fourjs/animation";
import {
  BufferGeometry as NativeGeometry,
  MAX_MORPH_TARGETS,
  geometryPrimitiveRange,
} from "@fourjs/geometry";
import { drawGeometry } from "../../mesh-geometry.js";
import { Group, type Node } from "@fourjs/scene";
import {
  exportMeshSceneGlbAsync,
  exportMeshSceneGltfAsync,
  type MeshSceneGlbAsyncOptions,
} from "../../../export-mesh-scene.js";
import type { DecompressTexture } from "../../../export-texture-pixels.js";
import {
  type AnimationClip,
  KeyframeTrack,
  InterpolateLinear,
  InterpolateDiscrete,
} from "../../animation.js";
import { PropertyBinding } from "../../property-binding.js";
import { DirectionalLight, SpotLight } from "../../lights.js";
import { Quaternion, Vector3 } from "../../math.js";
import type { BufferGeometry } from "../../geometry.js";
import { BatchedMesh } from "../../batched-mesh.js";
import { InstancedMesh } from "../../instanced-mesh.js";
import { SkinnedMesh } from "../../skinning.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import { Line, LineLoop, LineSegments, Points } from "../../primitives.js";
import { type Object3D, Scene } from "../../object3d.js";

type Input = Object3D | readonly Object3D[];
type Definition = Record<string, unknown>;
type Document = Definition & {
  nodes?: Definition[];
  meshes?: Definition[];
  materials?: Definition[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
};
type Result = Document | ArrayBuffer;
type ExportMesh =
  | Line
  | Points
  | Mesh<
      BufferGeometry,
      MeshSurface & { name?: string; userData?: Definition }
    >;
function isMesh(object?: Object3D): object is ExportMesh {
  return (
    object instanceof Mesh || object instanceof Line || object instanceof Points
  );
}
function lineMode(line: Line) {
  return line instanceof LineSegments ? 1 : line instanceof LineLoop ? 2 : 3;
}

// glTF has connected line modes, whereas native GPU draws expand them
// into independent pairs. Encode the original stream with element stride
// one, then set the glTF mode before plugins see the mesh definition.
class PrimitiveViews {
  readonly #views = new Map<NativeGeometry, Map<number, NativeGeometry>>();
  get(object: Line | Points) {
    const source = object.geometry.native;
    const mode = object instanceof Line ? lineMode(object) : 0;
    let modes = this.#views.get(source);
    if (!modes) {
      modes = new Map<number, NativeGeometry>();
      this.#views.set(source, modes);
    }
    const existing = modes.get(mode);
    if (existing) return existing;
    const { positions, normals, uvs, uvs1, tangents, colors, indices } = source;
    const view = new NativeGeometry({
      mode: "points",
      positions,
      normals,
      uvs,
      uvs1,
      tangents,
      colors,
      indices,
    });
    modes.set(mode, view);
    for (const [name, attribute] of source.attributes?.entries() ?? [])
      view.setAttribute(name, attribute);
    view.setDrawRange(source.drawRange.start, source.drawRange.count);
    const { start, count } = geometryPrimitiveRange(view);
    if (count < (mode === 0 ? 1 : 2))
      throw new RangeError(
        "glTF needs at least one point or two line vertices.",
      );
    if (mode === 1 && count % 2) view.setDrawRange(start, count - 1);
    return view;
  }
  dispose() {
    for (const modes of this.#views.values())
      for (const view of modes.values()) view.dispose();
  }
}

type MaybeAsync = void | PromiseLike<void>;

/** glTF output format and scene selection. Animations always use local TRS. */
export interface GLTFExporterOptions {
  binary?: boolean;
  trs?: boolean;
  onlyVisible?: boolean;
  maxTextureSize?: number;
  animations?: readonly AnimationClip[];
  includeCustomExtensions?: boolean;
}

/** One export's mutable glTF definitions and extension lists. */
export interface GLTFWriter {
  json: Document;
  options: GLTFExporterOptions;
  extensionsUsed: Record<string, boolean>;
  extensionsRequired: Record<string, boolean>;
}

/** Application hooks for the glTF document and its authored nodes. */
export interface GLTFExporterPlugin {
  beforeParse?(input: readonly Object3D[]): MaybeAsync;
  writeNode?(node: Object3D, definition: Definition): MaybeAsync;
  writeMesh?(mesh: ExportMesh, definition: Definition): MaybeAsync;
  writeMaterial?(material: MeshSurface, definition: Definition): MaybeAsync;
  afterParse?(input: readonly Object3D[]): MaybeAsync;
}
type PluginFactory = (writer: GLTFWriter) => GLTFExporterPlugin;

// Serialize loose roots in one additional scene without reparenting them or
// changing their world transforms in the application's live graph.
class LooseRoots extends Group {
  constructor(readonly roots: Node[]) {
    super();
  }
  override get children() {
    return this.roots;
  }
}

function animation(clip: AnimationClip, roots: readonly Object3D[]) {
  const nodes: Node[] = [];
  // Expand packed weights into the same scalar layout as the native writer.
  // Only generated numeric paths enter the native clip.
  const tracks: ReturnType<typeof KeyframeTrack.toJSON>[] = [];
  let morphValues = 0;
  for (const track of clip.tracks) {
    const name = track.name;
    if (name.length > 1024)
      throw new RangeError("Animation track name too long.");
    const path = parseThreeTrackPath(name);
    const key = path.propertyName;
    const morph = key === "morphTargetInfluences";
    if (
      path.objectName ||
      (!morph &&
        (path.propertyIndex !== undefined ||
          !(key === "position" || key === "quaternion" || key === "scale")))
    )
      throw new RangeError("glTF requires complete transform tracks: " + name);
    const target = path.nodeName;
    let found: Object3D | undefined;
    for (const root of roots) {
      found =
        target && target !== "."
          ? (root.getObjectByProperty("uuid", target) ??
            root.getObjectByName(target))
          : root;
      if (found) break;
    }
    if (!found) throw new RangeError("Unknown animation target: " + name);
    const index = nodes.push(found.native) - 1;
    if (morph) {
      const interpolation = track.getInterpolation();
      const selector = path.propertyIndex;
      const binding = new PropertyBinding(
        found,
        ".morphTargetInfluences" +
          (selector === undefined ? "" : "[" + selector + "]"),
      );
      const lanes = binding.lanes;
      morphValues += track.values.length;
      if (
        morphValues > 4194304 ||
        lanes.length > MAX_MORPH_TARGETS ||
        track.ValueTypeName !== "number" ||
        lanes.length !== track.getValueSize() ||
        (interpolation !== InterpolateLinear &&
          interpolation !== InterpolateDiscrete)
      )
        throw new RangeError(
          "glTF requires linear or stepped morph weights with a matching palette of at most four targets.",
        );
      lanes.forEach((lane, slot) => {
        tracks.push({
          name: "morphWeights." + index + "." + lane.key,
          type: "number",
          times: Array.from(track.times),
          values: Array.from(
            track.times,
            (_, i) => track.values[i * lanes.length + slot],
          ),
          interpolation,
        });
      });
    } else
      tracks.push({
        ...KeyframeTrack.toJSON(track),
        name:
          "nodes." +
          index +
          ".transform." +
          (key === "quaternion" ? "rotation" : key),
      });
  }
  const native = parseThreeAnimationClip(
    {
      name: clip.name || clip.uuid,
      tracks: tracks.map((track, i) => ({ ...track, name: String(i) })),
    },
    { mapPath: (name) => tracks[Number(name)].name },
  );
  return { clip: native, nodes };
}

// A glTF light points down local -Z. Place just the emitter on a child
// node, so aiming does not rotate any of the user's other descendants.
function aimEmitter(
  json: Document,
  node: Definition,
  object: DirectionalLight | SpotLight,
) {
  const target = object.target.getWorldPosition(new Vector3());
  const direction = object.worldToLocal(target);
  const forward = new Vector3(0, 0, -1);
  if (
    direction.lengthSq() === 0 ||
    direction.normalize().dot(forward) >= 1 - 1e-12
  )
    return;
  const rotation = new Quaternion().setFromUnitVectors(forward, direction);
  const extensions = node.extensions as Definition;
  const light = extensions.KHR_lights_punctual;
  delete extensions.KHR_lights_punctual;
  if (!Object.keys(extensions).length) delete node.extensions;
  const children = (node.children ??= []) as number[];
  children.push(json.nodes!.length);
  json.nodes!.push({
    rotation: [rotation.x, rotation.y, rotation.z, rotation.w],
    extensions: { KHR_lights_punctual: light },
  });
}

type Binding = { object: Object3D; content: number };
async function writeDefinitions(
  writer: GLTFWriter,
  plugins: GLTFExporterPlugin[],
  nodes: Map<number, Binding>,
) {
  const seen = new Set<Definition>();
  const json = writer.json;
  for (const [index, { object, content }] of nodes) {
    const def = json.nodes![index];
    const payload = json.nodes![content];
    if (object instanceof DirectionalLight || object instanceof SpotLight)
      aimEmitter(json, payload, object);
    const meshIndex = payload.mesh;
    if (isMesh(object) && typeof meshIndex === "number") {
      const mesh = json.meshes![meshIndex];
      if (!seen.has(mesh)) {
        seen.add(mesh);
        for (const primitive of mesh.primitives as Definition[]) {
          if (object instanceof Line) primitive.mode = lineMode(object);
          if (typeof primitive.material !== "number") continue;
          const material = json.materials![primitive.material];
          if (seen.has(material)) continue;
          seen.add(material);
          const surface = object.material;
          if (surface.name) material.name = surface.name;
          if (surface.userData && Object.keys(surface.userData).length)
            material.extras = JSON.parse(JSON.stringify(surface.userData));
          for (const p of plugins)
            await p.writeMaterial?.(object.material, material);
        }
        for (const p of plugins) await p.writeMesh?.(object, mesh);
      }
    }
    for (const p of plugins) await p.writeNode?.(object, def);
  }
}

// Plugin edits change only the JSON chunk. Keep the aligned binary chunk
// (including its length and type) byte-for-byte, with its original offsets.
function replaceJson(binary: ArrayBuffer, previousEnd: number, json: Document) {
  const bytes = new TextEncoder().encode(JSON.stringify(json));
  const length = Math.ceil(bytes.length / 4) * 4;
  const output = new Uint8Array(20 + length + binary.byteLength - previousEnd);
  output.set(new Uint8Array(binary, 0, 20));
  const view = new DataView(output.buffer);
  view.setUint32(8, output.byteLength, true);
  view.setUint32(12, length, true);
  output.set(bytes, 20);
  output.fill(32, 20 + bytes.length, 20 + length);
  output.set(new Uint8Array(binary, previousEnd), 20 + length);
  return output.buffer;
}

/** Serializes compatibility scenes or loose object roots through the fourJS glTF writer. */
export class GLTFExporter {
  readonly #plugins = new Set<PluginFactory>();
  #decompress?: DecompressTexture;
  register(callback: PluginFactory) {
    this.#plugins.add(callback);
    return this;
  }
  unregister(callback: PluginFactory) {
    this.#plugins.delete(callback);
    return this;
  }
  /** Supply a decoder yielding bottom-up RGBA8 bytes for compressed native textures. */
  setTextureUtils(utils: { decompress: DecompressTexture } | null) {
    this.#decompress = utils?.decompress.bind(utils);
    return this;
  }
  parse(
    input: Input,
    done: (result: Result) => void,
    error?: (error: unknown) => void,
    options?: GLTFExporterOptions,
  ) {
    void this.parseAsync(input, options).then(done, error ?? reportLoadFailure);
  }
  async parseAsync(
    input: Input,
    options: GLTFExporterOptions = {},
  ): Promise<Result> {
    const roots: readonly Object3D[] = Array.isArray(input)
      ? input
      : [input as Object3D];
    const writer: GLTFWriter = {
      json: {},
      options: { onlyVisible: true, ...options },
      extensionsUsed: Object.create(null) as Record<string, boolean>,
      extensionsRequired: Object.create(null) as Record<string, boolean>,
    };
    const plugins = Array.from(this.#plugins, (create) => create(writer));
    for (const p of plugins) await p.beforeParse?.(roots);
    const scenes: Node[] = [];
    const loose: Node[] = [];
    const objects = new Map<Node, Object3D>();
    const nodes = new Map<number, Binding>();
    let editDocument = plugins.length > 0;
    for (const root of roots) {
      root.updateMatrixWorld();
      root.traverse((object) => {
        if ("isLineSegments2" in object)
          throw new TypeError(
            "Export centerlines as LineSegments before exporting a wide line.",
          );
        if (object instanceof BatchedMesh)
          throw new TypeError(
            "Expand BatchedMesh before exporting this format.",
          );
        if (object instanceof InstancedMesh)
          throw new TypeError(
            "Expand InstancedMesh before exporting this format.",
          );
        if (isMesh(object)) {
          requireReadableFields(object.geometry);
          if (
            object instanceof Mesh &&
            (object.morphTargetInfluences?.length ?? 0) > MAX_MORPH_TARGETS
          )
            throw new RangeError(
              "glTF supports at most four native morph targets.",
            );
        }
        // Publish edits to the bind mode or inverse matrices before export,
        // even when the application hasn't rendered a frame yet.
        if (object instanceof SkinnedMesh) object.syncResources();
        objects.set(object.native, object);
        if (
          object instanceof DirectionalLight ||
          object instanceof SpotLight ||
          object instanceof Line ||
          (isMesh(object) &&
            (object.material.name ||
              Object.keys(object.material.userData ?? {}).length))
        )
          editDocument = true;
      });
      (root instanceof Scene ? scenes : loose).push(root.native);
    }
    if (loose.length) scenes.push(new LooseRoots(loose));
    const opts = writer.options;
    const views = new PrimitiveViews();
    const config: MeshSceneGlbAsyncOptions = {
      cameras: true,
      lights: true,
      materials: true,
      onlyVisible: opts.onlyVisible,
      includeCustomExtensions: opts.includeCustomExtensions,
      trs: opts.trs || !!opts.animations?.length,
      maxTextureSize: Number.isFinite(opts.maxTextureSize)
        ? opts.maxTextureSize
        : undefined,
      decompressTexture: this.#decompress,
      animations: opts.animations?.map((clip) => animation(clip, roots)),
      meshResources(node) {
        const mesh = objects.get(node);
        if (isMesh(mesh))
          return {
            geometry:
              mesh instanceof Mesh
                ? drawGeometry(mesh.geometry)
                : views.get(mesh),
            material: mesh.material.native,
          };
      },
      nodeExtras(node, index, content) {
        const object = objects.get(node);
        if (!object) return;
        if (index !== undefined && content !== undefined)
          nodes.set(index, { object, content });
        const data = { ...object.userData };
        if (opts.includeCustomExtensions) delete data.gltfExtensions;
        return Object.keys(data).length ? data : undefined;
      },
    };
    let binary: ArrayBuffer | undefined;
    let end = 0;
    let source: string;
    try {
      if (opts.binary) {
        binary = await exportMeshSceneGlbAsync(scenes, config);
        if (!editDocument) return binary;
        const length = new DataView(binary).getUint32(12, true);
        end = 20 + length;
        source = new TextDecoder().decode(new Uint8Array(binary, 20, length));
      } else source = await exportMeshSceneGltfAsync(scenes, config);
    } finally {
      views.dispose();
    }
    const json = Object.assign(writer.json, JSON.parse(source) as Document);
    if (!editDocument) return json;
    await writeDefinitions(writer, plugins, nodes);
    for (const p of plugins) await p.afterParse?.(roots);
    for (const key of ["extensionsRequired", "extensionsUsed"] as const) {
      const names = new Set(json[key]);
      for (const [name, enabled] of Object.entries(writer[key]))
        if (enabled) names.add(name);
      if (key === "extensionsUsed")
        for (const name of json.extensionsRequired ?? []) names.add(name);
      if (names.size) json[key] = [...names];
    }
    return binary ? replaceJson(binary, end, json) : json;
  }
}
