import {
  exportMeshSceneGlb,
  exportMeshSceneGltf,
  exportMeshSceneObj,
  exportMeshScenePly,
  exportMeshSceneStl,
  exportMeshSceneUsdz,
} from "fourJS";
import { writeWorld } from "./model-world-write.js";
import { load, maxBytes, type Project } from "./project.js";
import { StandardMaterial } from "fourJS/materials";
import { Mesh, type Texture } from "fourJS/render";
import { requirePackedFactors } from "./material-options.js";
import { requireMeshExport } from "./sprite-display.js";
import { sceneJson } from "./model-json.js";
import type { Group, Node } from "fourJS/scene";
import { sceneAnimations } from "./model-animation.js";
import { exportObjMtlArchive } from "./obj-mtl.js";
import type { ClipRange, Item, ViewSettings } from "./types.js";

/** Primary model files. Supply their local buffers, images and material libraries alongside them. */
export const modelExtensions: string[] = [
  "drc",
  "js",
  "glb",
  "gltf",
  "obj",
  "ply",
  "stl",
  "json",
  "dae",
  "fbx",
  "usd",
  "usda",
  "usdc",
  "usdz",
  "3dm",
  "3ds",
  "3mf",
  "amf",
  "kmz",
  "ldr",
  "mpd",
  "md2",
  "pcd",
  "svg",
  "vox",
  "wrl",
  "xyz",
  "zip",
];

/** Scene export choices. A binary suffix selects the alternate encoding of that format. */
export const exportExtensions: string[] = [
  "glb",
  "gltf",
  "obj",
  "obj-mtl",
  "ply",
  "ply-binary",
  "stl",
  "stl-binary",
  "usdz",
  "json",
];

/** Replace a document only with a complete project or Object Scene and its local companions. */
export async function openProject(files: File[]): Promise<Project> {
  const json = files.filter((file) => /\.json$/i.test(file.name));
  if (
    json.length !== 1 ||
    files.some(
      (file) => !/\.(json|png|jpe?g|bmp|gif|tga|webp)$/i.test(file.name),
    )
  )
    throw new Error("Select one scene or project JSON and its local images.");
  if (
    files.length > 256 ||
    files.reduce((size, file) => size + file.size, 0) > maxBytes
  )
    throw new Error("Select up to 256 files totalling at most 64 MiB.");
  const source = await json[0].text();
  const data: unknown = JSON.parse(source);
  if ((data as { format?: unknown } | null)?.format === "fourJS.scene-editor") {
    if (files.length !== 1)
      throw new Error("Select only the fourJS project JSON.");
    return load(source);
  }
  const { readObjectProject } = await import("./model-readers.js");
  return readObjectProject(files, json[0], data);
}

/** Load all selected models as editable snapshots with no remote resource access. */
export async function importModels(
  files: File[],
  ranges?: ClipRange[],
): Promise<Item[]> {
  const { readModels } = await import("./model-readers.js");
  return readModels(files, modelExtensions, ranges);
}

/** Serialize the native scene while the viewport exposes its original materials. */
export function exportModel(
  scene: Group,
  extension: string,
  items: readonly Item[] = [],
  selectedId?: string,
  clips?: readonly ClipRange[],
  settings?: ViewSettings & { sceneName?: string },
  worldTexture?: (uri: string) => Texture | null,
): Blob {
  const requested = extension.toLowerCase().replace(/^\./, "");
  const bake = requested === "glb-baked" || requested === "gltf-baked";
  const format = bake ? requested.split("-")[0] : requested;
  if (
    format !== "json" &&
    format !== "obj" &&
    format !== "obj-mtl" &&
    exportExtensions.includes(format)
  )
    requireMeshExport(scene);
  if (format === "glb" || format === "gltf") {
    const checkFactors = (node: Node) => {
      if (!node.visible) return;
      if (node instanceof Mesh && node.material instanceof StandardMaterial)
        requirePackedFactors(node.material);
      for (const child of node.children) checkFactors(child);
    };
    checkFactors(scene);
  }
  const options = {
    animations:
      format === "glb" || format === "gltf"
        ? sceneAnimations(scene, items, clips, false, bake)
        : undefined,
    materials: true,
    onlyVisible: true,
    trs: true,
    lights: true,
    cameras: true,
  };
  const binary = "application/octet-stream";
  switch (format) {
    case "glb":
      return new Blob([exportMeshSceneGlb(scene, options)], {
        type: "model/gltf-binary",
      });
    case "gltf":
      return new Blob([exportMeshSceneGltf(scene, options)], {
        type: "model/gltf+json",
      });
    case "obj":
    case "obj-mtl": {
      let selected: Node | undefined = selectedId ? undefined : scene;
      if (selectedId)
        scene.traverse((node) => {
          if (node.metadata.editorId === selectedId) selected = node;
        });
      if (!selected) throw new Error("Select an object to export.");
      requireMeshExport(selected);
      if (format === "obj-mtl")
        return exportObjMtlArchive(selected, settings?.sceneName);
      const obj = exportMeshSceneObj(selected);
      if (!/^(?:p|l|f) /m.test(obj))
        throw new Error("Choose an object with geometry to export.");
      return new Blob([obj], { type: "model/obj" });
    }
    case "ply":
      return new Blob([exportMeshScenePly(scene)], { type: "text/plain" });
    case "ply-binary":
      return new Blob([exportMeshScenePly(scene, "binary_little_endian")], {
        type: binary,
      });
    case "stl":
      return new Blob([exportMeshSceneStl(scene)], { type: "model/stl" });
    case "stl-binary":
      return new Blob([exportMeshSceneStl(scene, "binary")], {
        type: "model/stl",
      });
    case "usdz":
      return new Blob(
        [
          exportMeshSceneUsdz(scene, {
            onlyVisible: true,
            animation: sceneAnimations(scene, items)[0],
          }),
        ],
        {
          type: "model/vnd.usdz+zip",
        },
      );
    case "json": {
      const doc = sceneJson(
        scene,
        sceneAnimations(scene, items, clips, true).map(({ clip }) => clip),
        items,
      );
      const blob = new Blob(
        [
          JSON.stringify(
            settings ? writeWorld(doc, settings, worldTexture) : doc,
          ),
        ],
        { type: "application/json" },
      );
      if (blob.size > maxBytes)
        throw new Error(
          "Object JSON exceeds 64 MiB. Reduce image or mesh sizes.",
        );
      return blob;
    }
    default:
      throw new Error("Unsupported model export format.");
  }
}
