import { gltfExtensions } from "./gltf-extension.js";
import {
  createKmzSceneLoader,
  createNativeColladaLoader,
  createUsdSceneLoader,
  instantiateAmf,
  instantiateFbx,
  instantiateGltf,
  instantiateLdraw,
  instantiateObj,
  instantiateRhino,
  instantiateTds,
  instantiateTexturedThreeMf,
  instantiateVox,
  instantiateVrml,
  parseThreeObject,
} from "fourJS";
import {
  createAmfLoader,
  createDracoLoader,
  createDracoPrimitiveDecoder,
  createFbxLoader,
  createGltfLoader,
  createLdrawLoader,
  createMd2Loader,
  createMtlLoader,
  createObjLoader,
  createPcdLoader,
  createPlyLoader,
  createRhinoLoader,
  createStlLoader,
  createTdsLoader,
  createThreeMfLoader,
  createVoxLoader,
  createVrmlLoader,
  createXyzLoader,
  readModelArchive,
  type AssetLoader,
  type DecodedTexels,
  type MtlMaterial,
} from "fourJS/assets";
import {
  BufferGeometry,
  expandStroke,
  extractPathShapes,
  parseSvgDocument,
  parseThreeBufferGeometry,
  shapeGeometry,
  type BufferGeometryOptions,
} from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { parseColor, srgbToLinearRGBA } from "fourJS/math";
import { Mesh, Texture } from "fourJS/render";
import { Group, type Node } from "fourJS/scene";
import { probeMaterialImage } from "./model-images.js";
import { readWorld } from "./model-world.js";
import { located, visiblePath } from "./model-folders.js";
import { ModelFiles } from "./model-files.js";
import {
  fbxAnimation,
  importedAnimation,
  threeAnimation,
} from "./model-animation.js";
import { buildMd2Import } from "./md2-import.js";
import { ModelSnapshot } from "./model-snapshot.js";
import {
  checkCapacity,
  readItem,
  load,
  save,
  type Project,
} from "./project.js";
import type { ClipRange, Item, Keyframe } from "./types.js";

const limits = {
  maximumBytes: 64 * 1024 * 1024,
  maximumDecodedBytes: 64 * 1024 * 1024,
};
const extension = (file: File) =>
  file.name.split(".").at(-1)?.toLowerCase() ?? "";

function surface(
  data: BufferGeometryOptions | BufferGeometry,
  fill = "#ffffff",
) {
  const geometry =
    data instanceof BufferGeometry ? data : new BufferGeometry(data);
  const material = new StandardMaterial({
    baseColor: srgbToLinearRGBA(parseColor(fill), [0, 0, 0, 1]),
    vertexColors: !!geometry.colors,
    metalness: 0,
    roughness: 0.6,
    side: "double",
  });
  const scene = new Mesh(geometry, material);
  return {
    scene,
    dispose() {
      scene.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

function svg(text: string) {
  const scene = new Group();
  const parts: ReturnType<typeof surface>[] = [];
  function dispose() {
    for (const part of parts) part.dispose();
  }
  function add(geometry: BufferGeometry, color: string, opacity: number) {
    const part = surface(
      geometry,
      color.startsWith("url(") ? "#888888" : color,
    );
    part.scene.material.baseColor[3] *= opacity;
    part.scene.position.z = parts.length * 0.001;
    parts.push(part);
    scene.add(part.scene);
  }
  const flip = ({ x, y }: { x: number; y: number }) => ({ x, y: -y });
  try {
    for (const {
      path,
      fill,
      opacity = 1,
      fillOpacity = 1,
      stroke,
      strokeStyle,
      strokeOpacity = 1,
    } of parseSvgDocument(text, { maximumTextLength: 1024 * 1024 }).paths) {
      if (parts.length >= 255) throw new Error("Too many SVG shapes.");
      if (fill !== "none") {
        const shapes = extractPathShapes(path);
        if (shapes.length)
          add(
            shapeGeometry(
              shapes.map(({ outline, holes }) => ({
                outline: outline.map(flip),
                holes: holes.map((hole) => hole.map(flip)),
                planarSurface: true,
              })),
            ),
            fill ?? "#000000",
            opacity * fillOpacity,
          );
      }
      if (stroke && stroke !== "none" && strokeStyle.width > 0) {
        const lines = path.flatten().map((polyline) => {
          const points = polyline.map(flip),
            first = points[0],
            last = points.at(-1);
          const closed = !!last && first.x === last.x && first.y === last.y;
          if (closed) points.pop();
          return { points, closed };
        });
        const band = expandStroke(lines, { ...strokeStyle, tolerance: 0.25 });
        if (band.indices.length)
          add(
            new BufferGeometry({
              positions: new Float32Array(
                band.positions.flatMap((point) => [point.x, point.y, 0]),
              ),
              indices: band.indices,
            }),
            stroke,
            opacity * strokeOpacity,
          );
      }
    }
    return { scene, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

interface Opening {
  data: unknown;
  project: Project;
}
async function threeJson(
  file: File,
  local: ModelFiles,
  ranges: ClipRange[],
  opening?: Opening,
) {
  let data: unknown;
  try {
    data = opening ? opening.data : JSON.parse(await file.text());
  } catch {
    throw new Error("Choose a JSON model. JavaScript code is never run.");
  }
  const doc = record(data) && record(data.scene) ? data.scene : data;
  if (!record(doc)) throw new Error("Expected Three object or geometry JSON.");
  if (opening && (!record(doc.object) || doc.object.type !== "Scene"))
    throw new Error(
      "Open a fourJS project or a complete Object Scene. Use Import model to add an asset.",
    );
  if (!opening && record(doc.data) && doc.data.attributes) {
    return surface(parseThreeBufferGeometry(doc, limits).geometry);
  }
  // Only accept serialized scene data. Editor scripts are never interpreted.
  const images = new Map<string, DecodedTexels>();
  if (Array.isArray(doc.images)) {
    for (const image of doc.images) {
      if (!record(image)) continue;
      if (typeof image.url === "string")
        images.set(image.url, await local.image(image.url, file));
      if (
        opening &&
        record(image.url) &&
        typeof image.url.width === "number" &&
        typeof image.url.height === "number"
      )
        local.reservePixels(image.url.width, image.url.height);
    }
  }
  // The native reader otherwise subdivides LineDashedMaterial into fixed
  // segments. Recompute cumulative distances from editable line pairs instead.
  if (Array.isArray(doc.geometries))
    for (const geometry of doc.geometries)
      if (
        record(geometry) &&
        record(geometry.data) &&
        record(geometry.data.attributes)
      )
        delete geometry.data.attributes.lineDistance;
  const asset = parseThreeObject(doc, {
    resolveImage: (url) => images.get(url),
  });
  let camera: ReturnType<typeof parseThreeObject> | undefined;
  function dispose() {
    camera?.dispose();
    asset.dispose();
  }
  try {
    if (opening && record(doc.object)) {
      opening.project.settings = readWorld(
        asset,
        doc.object,
        images,
        local.original,
      );
      opening.project.name =
        asset.root.name.trim().slice(0, 64) || opening.project.name;
    }
    if (
      record(data) &&
      doc !== data &&
      record(data.camera) &&
      record(data.camera.object)
    ) {
      const type = data.camera.object.type;
      if (type === "PerspectiveCamera" || type === "OrthographicCamera") {
        camera = parseThreeObject(data.camera);
        camera.root.name ||= "Editor camera";
        asset.root.add(camera.root);
      }
    }
    return {
      scene: asset.root,
      frames: threeAnimation(asset, ranges),
      lineMaterials: asset.materials,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

// Native OBJ and FBX instances borrow caller-supplied textures. Clean up the
// whole batch even if a later companion is missing or fails to decode.
async function withTextures<T extends { scene: Node; dispose(): void }>(
  build: (textures: Map<string, Texture>) => Promise<T>,
  animate?: (instance: T) => Map<Node, Keyframe[]>,
) {
  const textures = new Map<string, Texture>();
  let instance: T | undefined;
  function dispose() {
    try {
      instance?.dispose();
    } finally {
      for (const texture of textures.values()) texture.dispose();
    }
  }
  try {
    instance = await build(textures);
    return { scene: instance.scene, frames: animate?.(instance), dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

async function readModel(
  file: File,
  files: File[],
  local: ModelFiles,
  ranges: ClipRange[],
): Promise<{
  scene: Node;
  frames?: Map<Node, Keyframe[]>;
  lineMaterials?: ReturnType<typeof parseThreeObject>["materials"];
  dispose(): void;
}> {
  const read = <T>(loader: AssetLoader<T>) =>
    loader.load(new Response(file), local.url(file));
  const images = {
    decode: local.decode,
    probe: probeMaterialImage,
    maximumDecodedBytes: limits.maximumDecodedBytes,
  };
  switch (extension(file)) {
    case "drc": {
      const { decoder } = await import("./draco-codec.js");
      return surface(await read(createDracoLoader(await decoder(), limits)));
    }
    case "gltf":
    case "glb": {
      const extensions = await gltfExtensions(file);
      const [dracoDecoder, meshoptDecoder, basisTranscoder] = await Promise.all(
        [
          extensions.draco
            ? import("./draco-codec.js").then(async ({ decoder }) =>
                createDracoPrimitiveDecoder(await decoder(), limits),
              )
            : undefined,
          extensions.meshopt
            ? import("./meshopt-decoder.js").then((m) => m.meshoptDecoder)
            : undefined,
          extensions.basis
            ? import("./model-basis.js").then((m) =>
                m.basisDecoder(local.reservePixels),
              )
            : undefined,
        ],
      );
      const asset = await read(
        createGltfLoader({
          preserveUvSets: true,
          dracoDecoder,
          meshoptDecoder,
          basisTranscoder,
          // The adapter validates orientation and explicitly flips top-down RGBA rows.
          basisOrientation: "trust",
          ...limits,
          maximumAccessorBytes: limits.maximumDecodedBytes,
          maximumTextureBytes: limits.maximumDecodedBytes,
          fetch: async (url) => new Response(await local.read(url)),
          decodeTexture: local.decode,
          decodeWebp: local.decode,
          probeTexture: probeMaterialImage,
        }),
      );
      let instance: ReturnType<typeof instantiateGltf> | undefined;
      const dispose = () => {
        try {
          instance?.dispose();
        } finally {
          asset.dispose();
        }
      };
      try {
        instance = instantiateGltf(asset, { maximumSceneCopies: 256 });
        const scene = instance.scene ?? instance.scenes[0];
        if (!scene) throw new Error("The glTF contains no scene.");
        return {
          scene,
          frames: importedAnimation(instance, ranges),
          dispose,
        };
      } catch (error) {
        dispose();
        throw error;
      }
    }
    case "obj": {
      const asset = await read(createObjLoader(limits));
      const libraries = new Set<File>();
      if (asset.materialLibraries.length) {
        for (const path of new Set(asset.materialLibraries)) {
          const library = local.find(path, file);
          if (library) libraries.add(library);
        }
      } else {
        for (const candidate of files)
          if (extension(candidate) === "mtl" && local.adjacent(file, candidate))
            libraries.add(candidate);
      }
      const materials = new Map<string, MtlMaterial>();
      const sources = new Map<string, File>();
      for (const library of libraries) {
        const response = new Response(await local.bytes(library));
        for (const [name, material] of await createMtlLoader(limits).load(
          response,
          local.url(library),
        )) {
          sources.set(name, library);
          materials.set(name, material);
        }
      }
      return withTextures(async (textures) => {
        // Scope map names to their MTL, even when one OBJ names several libraries.
        for (const [name, { maps }] of materials) {
          const map = maps.diffuse;
          if (!map) continue;
          if (!map.uri.startsWith("data:"))
            map.uri = local.url(local.require(map.uri, sources.get(name)));
          if (!textures.has(map.uri))
            textures.set(map.uri, new Texture(await local.image(map.uri)));
        }
        return instantiateObj(asset, materials, (map) => textures.get(map.uri));
      });
    }
    case "ply":
      return surface(await read(createPlyLoader(limits)));
    case "stl":
      return surface(await read(createStlLoader(limits)));
    case "md2": {
      const asset = await read(createMd2Loader(limits));
      let skin: Texture | null = null;
      for (const candidate of asset.skins) {
        if (!candidate.trim()) continue;
        let skinFile: File | undefined;
        try {
          skinFile = local.find(candidate, file);
        } catch {
          // Game files often name an absolute path. It selects no local skin.
        }
        if (!skinFile) continue;
        try {
          skin = new Texture(await local.image(local.url(skinFile)));
        } catch {
          // A skin in a format with no decoder leaves the mesh untextured.
          continue;
        }
        break;
      }
      return buildMd2Import(asset, ranges, skin);
    }
    case "xyz":
      return surface(await read(createXyzLoader(limits)));
    case "pcd":
      return surface(await read(createPcdLoader(limits)));
    case "js":
    case "json":
      return threeJson(file, local, ranges);
    case "svg":
      return svg(await file.text());
    case "dae":
      return read(
        createNativeColladaLoader({
          model: limits,
          images: { ...images, readImage: local.read },
        }),
      );
    case "kmz":
      return read(createKmzSceneLoader({ model: limits, images }));
    case "fbx": {
      const asset = await read(createFbxLoader(limits));
      return withTextures(
        async (textures) => {
          for (const bindings of asset.textureBindings.values()) {
            const map = bindings.get("map");
            if (!map || textures.has(map.id)) continue;
            const image =
              map.content instanceof Uint8Array
                ? await local.decode(map.content.slice().buffer)
                : await local.image(
                    map.content
                      ? "data:image/png;base64," + map.content
                      : map.filename,
                    file,
                  );
            textures.set(map.id, new Texture(image));
          }
          return instantiateFbx(asset, (map) => textures.get(map.id) ?? null);
        },
        (instance) => fbxAnimation(asset, instance, ranges),
      );
    }
    case "3dm":
      return instantiateRhino(await read(createRhinoLoader(limits)), {
        maximumBlockObjects: 256,
      });
    case "3ds":
      return instantiateTds(await read(createTdsLoader(limits)));
    case "3mf":
      return instantiateTexturedThreeMf(
        await read(createThreeMfLoader(limits)),
        images,
      );
    case "amf":
      return instantiateAmf(await read(createAmfLoader(limits)));
    case "vox":
      return instantiateVox(await read(createVoxLoader(limits)));
    case "wrl":
      return instantiateVrml(await read(createVrmlLoader(limits)));
    case "ldr":
    case "mpd":
      return instantiateLdraw(
        await read(
          createLdrawLoader({
            ...limits,
            readPart: async (path) => {
              const part = local.find(path, file);
              return part ? local.bytes(part) : undefined;
            },
          }),
        ),
      );
    case "usd":
    case "usda":
    case "usdc":
    case "usdz":
      return read(
        createUsdSceneLoader({
          ...limits,
          readExternalLayer: local.read,
          images: { ...images, readExternalImage: local.read },
        }),
      );
    default:
      throw new Error("Unsupported model extension.");
  }
}

/** Commit nothing until every primary model has been read and converted within the shared limits. */
export async function readModels(
  files: File[],
  extensions: string[],
  ranges?: ClipRange[],
  opening?: Opening,
): Promise<Item[]> {
  const snapshot = new ModelSnapshot();
  const pending = ranges?.slice() ?? [];
  if (files.some((file) => extension(file) === "zip")) {
    const loose = files.filter((file) => extension(file) !== "zip");
    const archiveFile = files.find((file) => extension(file) === "zip");
    if (
      !archiveFile ||
      files.length !== 1 ||
      archiveFile.size > limits.maximumBytes
    )
      throw new Error("Open one ZIP archive at a time (up to 64 MiB).");
    const archive = readModelArchive(
      new Uint8Array(await archiveFile.arrayBuffer()),
      limits,
    );
    const paths = archive.names.filter(visiblePath);
    if (paths.length > 256)
      throw new Error("A model archive may contain up to 256 files.");
    for (const path of paths) {
      if (/\.zip$/i.test(path))
        throw new Error("Nested ZIP archives cannot be imported.");
      loose.push(
        located(
          new File([await archive.read(path)], path.split("/").at(-1) ?? path),
          path,
        ),
      );
    }
    files = loose;
  }
  const local = new ModelFiles(files, snapshot);
  const models = files.filter((f) => extensions.includes(extension(f)));
  if (!models.length)
    throw new Error("Select a supported model file and its local companions.");
  for (const file of models) {
    const model: Awaited<ReturnType<typeof readModel>> = opening
      ? await threeJson(file, local, pending, opening)
      : await readModel(file, files, local, pending);
    const start = snapshot.items.length;
    try {
      if (model.lineMaterials)
        for (const { material, lineDash } of model.lineMaterials.values())
          if (lineDash) snapshot.lines.set(material, lineDash);
      snapshot.append(
        model.scene,
        file.name,
        model.frames,
        ["glb", "gltf", "json", "js"].includes(extension(file)),
      );
      if (
        !opening &&
        !snapshot.items.slice(start).some((item) => item.kind !== "Group")
      )
        throw new Error(
          "The model has no editable geometry, cameras or lights.",
        );
    } finally {
      model.dispose();
    }
  }
  checkCapacity(snapshot.items);
  const items = snapshot.items.map(readItem);
  if (ranges) ranges.push(...pending.slice(ranges.length));
  return items;
}

/** Open a complete Object Scene or editor app as a standalone, validated project. */
export async function readObjectProject(
  files: File[],
  file: File,
  data: unknown,
): Promise<Project> {
  const project: Project = {
    name:
      file.name
        .replace(/\.json$/i, "")
        .trim()
        .slice(0, 64) || "Untitled",
    items: [],
  };
  const clips: ClipRange[] = [];
  const items = await readModels(files, ["json"], clips, { data, project });
  const world = project.settings;
  if (!world) throw new Error("Expected a complete Object Scene.");
  const root = items[0];
  // The editor supplies its own scene root. Keep non-trivial roots as
  // groups, while avoiding one extra wrapper per save/open cycle.
  if (
    root?.kind === "Group" &&
    !root.keyframes?.length &&
    root.visible &&
    root.position.every((n) => n === 0) &&
    root.rotation.every((n) => n === 0) &&
    root.scale.every((n) => n === 1)
  ) {
    items.shift();
    for (const child of items)
      if (child.parentId === root.id) delete child.parentId;
  }
  project.items = items;
  world.duration = Math.max(
    world.duration,
    ...items.map((i) => i.keyframes?.at(-1)?.time ?? 0),
    ...clips.map((c) => c.end),
  );
  if (clips.length) world.clips = clips;
  // Reuse every project bound (including fog, active assets and aggregate size)
  // before allowing the UI to replace the document.
  return load(save(project));
}
